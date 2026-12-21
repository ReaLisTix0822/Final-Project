const test = require('node:test');
const assert = require('node:assert/strict');
const { startApi } = require('./helpers/api');

let api;
test.before(async () => { api = await startApi(); });
test.after(() => api.close());

test('a cart with two stores becomes one order per store, each with its own shipping and tip', async () => {
    const { db, call, buy, stock } = api;
    const res = await buy([[1, 2], [3, 1], [2, 1]], 4, { tip_amount: 101 });
    assert.equal(res.code, 201, res.message);
    assert.equal(res.order_ids.length, 2);
    assert.equal(res.order_id, res.order_ids[0]);

    const [first, second] = await Promise.all(res.order_ids.map(id => db.get('SELECT * FROM orders WHERE id = ?', [id])));
    assert.deepEqual([first.store_id, first.subtotal, first.tip_amount, first.shipping_cost, first.grand_total], [1, 450.5, 51, 50, 551.5]);
    assert.deepEqual([second.store_id, second.subtotal, second.tip_amount, second.shipping_cost, second.grand_total], [2, 400, 50, 50, 500]);
    assert.deepEqual([await stock(1), await stock(2), await stock(3)], [3, 4, 0]);

    // Each store sees only its own order, gets its own notification, payment row and goal money
    for (const [seller, order] of [[2, first], [3, second]]) {
        const list = await call('GET', '/orders/seller-orders', undefined, seller);
        assert.deepEqual(list.data.map(o => o.id), [order.id]);
        assert.equal((await db.all('SELECT id FROM notifications WHERE user_id = ?', [seller])).length, 1);
        assert.equal((await db.get('SELECT amount FROM payments WHERE order_id = ?', [order.id])).amount, order.grand_total);
        assert.equal((await db.get('SELECT support_goal_current AS n FROM stores WHERE user_id = ?', [seller])).n, order.tip_amount);
    }
});

test('wrong quantities, products, payment methods and text are refused and change nothing', async () => {
    const { buy, stock, count } = api;
    const before = [await count('orders'), await stock(1)];
    for (const quantity of [-1, 0, 1.5, null, 'abc', 1e20]) assert.equal((await buy([[1, quantity]])).code, 400, `quantity ${quantity}`);
    assert.equal((await buy([[4, 1]])).code, 400, 'store not approved');
    assert.equal((await buy([[999, 1]])).code, 400, 'unknown product');
    assert.equal((await buy([[1, 1]], 4, { payment_method: 'free' })).code, 400);
    assert.equal((await buy([[1, 1]], 4, { shipping_name: { a: 1 } })).code, 400);
    assert.equal((await buy([[1, 1]], null)).code, 401);
    assert.deepEqual([await count('orders'), await stock(1)], before);
});

test('when one product is sold out the whole cart is rolled back', async () => {
    const { buy, stock, count } = api;
    const before = [await count('orders'), await count('order_items'), await stock(1)];
    const res = await buy([[1, 1], [3, 1]]);        // product 3 has no stock left
    assert.equal(res.code, 400);
    assert.match(res.message, /คงเหลือ 0 ชิ้น/);
    assert.deepEqual([await count('orders'), await count('order_items'), await stock(1)], before);
});

test('two buyers cannot get the same last piece', async () => {
    const { db, buy, stock } = api;
    await db.run('UPDATE products SET stock = 1 WHERE id = 3');
    const codes = (await Promise.all([buy([[3, 1]], 4), buy([[3, 1]], 5)])).map(res => res.code).sort();
    assert.deepEqual(codes, [201, 400]);
    assert.equal(await stock(3), 0);
});

test('a buyer can cancel a new order once: the stock and the goal money go back', async () => {
    const { db, call, buy, stock } = api;
    const [before, goal] = [await stock(1), (await db.get('SELECT support_goal_current AS n FROM stores WHERE id = 1')).n];
    const { order_id } = await buy([[1, 2]], 4, { tip_amount: 20 });
    assert.equal(await stock(1), before - 2);
    assert.equal((await call('POST', `/orders/${order_id}/cancel`, {}, 5)).code, 404, 'another buyer');
    assert.equal((await call('POST', `/orders/${order_id}/cancel`, {}, 2)).code, 404, 'the store uses the status form');

    const codes = (await Promise.all([1, 2].map(() => call('POST', `/orders/${order_id}/cancel`, {}, 4)))).map(res => res.code).sort();
    assert.deepEqual(codes, [200, 409]);
    assert.equal(await stock(1), before);
    assert.equal((await db.get('SELECT support_goal_current AS n FROM stores WHERE id = 1')).n, goal);
    assert.equal((await db.get('SELECT status FROM payments WHERE order_id = ?', [order_id])).status, 'cancelled');
    assert.equal((await call('PUT', `/orders/${order_id}/status`, { status: 'paid' }, 2)).code, 409, 'a cancelled order stays cancelled');
});

test('the store moves an order forward only, then the buyer confirms it arrived', async () => {
    const { db, call, buy, stock } = api;
    const { order_id } = await buy([[1, 1]]);
    const left = await stock(1);
    const set = (body, user = 2) => call('PUT', `/orders/${order_id}/status`, body, user);
    assert.equal((await set({ status: 'hacked' })).code, 400);
    assert.equal((await set({ status: 'shipped' }, 3)).code, 403, 'another store');
    assert.equal((await call('POST', `/orders/${order_id}/received`, {}, 4)).code, 409, 'not shipped yet');

    const open = await call('GET', `/orders/${order_id}`, undefined, 2);
    assert.deepEqual(open.data.next_statuses, ['paid', 'processing', 'preparing', 'shipped', 'completed', 'delivered', 'cancelled']);
    assert.equal((await set({ status: 'preparing' })).code, 200);
    assert.equal((await call('POST', `/orders/${order_id}/cancel`, {}, 4)).code, 409, 'the store already started');
    assert.equal((await set({ status: 'shipped', tracking_number: 'TH1', courier_name: 'FLASH' })).code, 200);
    assert.equal((await set({ status: 'shipped', tracking_number: 'TH2' })).data.tracking_number, 'TH2', 'a typo can be corrected');
    assert.equal((await set({ status: 'paid' })).code, 409);
    assert.equal((await set({ status: 'cancelled' })).code, 409);

    const done = await call('POST', `/orders/${order_id}/received`, {}, 4);
    assert.equal(done.data.status, 'delivered');
    assert.equal((await set({ status: 'cancelled' })).code, 409);
    assert.equal(await stock(1), left);
    const history = await db.all('SELECT status, changed_by FROM order_status_history WHERE order_id = ? ORDER BY rowid', [order_id]);
    assert.deepEqual(history.map(h => `${h.status}:${h.changed_by}`), ['preparing:2', 'shipped:2', 'delivered:4']);
});
