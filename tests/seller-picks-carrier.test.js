// The store picks the shipping company when it sends the parcel; the buyer no longer picks one at checkout
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { startApi } = require('./helpers/api');

const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
let api;
test.before(async () => { api = await startApi(); });
test.after(() => api.close());
const set = (id, body, user = 2) => api.call('PUT', `/orders/${id}/status`, body, user);
const order = async (id, user = 4) => (await api.call('GET', `/orders/${id}`, undefined, user)).data;

test('a new order has no shipping company, whatever an old page still sends', async () => {
    const { order_id } = await api.buy([[2, 1]], 4, { shipping_carrier: 'kerry' });
    const saved = await order(order_id);
    assert.equal(saved.courier_name, null);
    assert.equal(saved.shipping_tracking.carrier, null);
    assert.equal(Number(saved.shipping_cost), 50);
});

test('the parcel cannot be marked as sent without a shipping company', async () => {
    const { order_id } = await api.buy([[2, 1]]);
    assert.equal((await set(order_id, { status: 'preparing', courier_name: '' })).code, 200, 'not needed while preparing');
    for (const status of ['shipped', 'completed', 'delivered']) {
        for (const courier of [{}, { courier_name: '' }, { courier_name: '   ' }]) {
            const res = await set(order_id, { status, ...courier });
            assert.equal(res.code, 400, status);
            assert.match(res.message, /เลือกบริษัทขนส่ง/);
        }
    }
    assert.equal((await order(order_id)).status, 'preparing');
    assert.equal((await set(order_id, { status: 'shipped', courier_name: 'J&T' })).code, 200);
    const sent = await order(order_id);
    assert.equal(sent.courier_name, 'J&T');
    assert.equal(sent.shipping_tracking.carrier, 'J&T');
    assert.equal((await set(order_id, { status: 'shipped', courier_name: '' })).code, 400, 'it cannot be emptied afterwards');
    assert.equal((await set(order_id, { status: 'shipped', tracking_number: 'TH9' })).code, 200, 'the saved company is kept');
    assert.equal((await order(order_id)).courier_name, 'J&T');
});

test('an order can still be cancelled without a shipping company', async () => {
    const { order_id } = await api.buy([[2, 1]]);
    assert.equal((await set(order_id, { status: 'cancelled' })).code, 200);
});

test('the buyer is told the company even when there is no parcel number', async () => {
    const { order_id } = await api.buy([[2, 1]]);
    await set(order_id, { status: 'shipped', courier_name: 'BEST' });
    const note = await api.db.get("SELECT message FROM notifications WHERE user_id = 4 AND title LIKE ? ORDER BY id DESC", [`%#${order_id}:%`]);
    assert.equal(note.message, 'ส่งโดย BEST');
});

test('the store gets the company it used last, never one of another store, and the buyer does not see it', async () => {
    const used = await api.buy([[2, 1]]);
    await set(used.order_id, { status: 'shipped', courier_name: 'FLASH' });
    await api.db.run("UPDATE orders SET updated_at = '2099-01-01 00:00:00' WHERE id = ?", [used.order_id]);
    const next = await api.buy([[1, 1]]);
    assert.equal((await order(next.order_id, 2)).last_courier, 'FLASH');
    assert.equal((await order(next.order_id, 4)).last_courier, undefined);
    const other = await api.buy([[3, 1]]);
    assert.equal((await order(other.order_id, 3)).last_courier, null);
});

test('checkout pages do not ask for or name a shipping company', () => {
    const shipping = read('public/shipping.html');
    assert.doesNotMatch(shipping, /name="shipping_carrier"/);
    assert.ok(shipping.includes('ร้านค้าจะเลือกขนส่งที่สะดวก และแจ้งเลขพัสดุให้คุณ'));
    for (const f of ['public/shipping.html', 'public/payment.html', 'public/js/shipping.js', 'public/js/payment.js', 'public/js/profile.js', 'routes/chatbot.js']) {
        assert.doesNotMatch(read(f), /EMS|ไปรษณีย์ไทย|shipping_carrier/, f);
    }
    for (const f of ['public/js/profile.js', 'public/js/payment-success.js', 'routes/chatbot.js']) assert.ok(read(f).includes('รอร้านค้าเลือกขนส่ง'), f);
});

test('the order page of the store offers the five companies and "อื่นๆ" with a labelled field', () => {
    const html = read('public/seller-order.html');
    const select = html.slice(html.indexOf('<select id="ship-courier"'), html.indexOf('</select>', html.indexOf('<select id="ship-courier"')));
    for (const name of ['ไปรษณีย์ไทย (EMS)', 'KERRY', 'FLASH', 'J&amp;T', 'BEST', 'อื่นๆ']) assert.ok(select.includes(`>${name}<`), name);
    assert.match(html, /<label for="ship-courier-other">/);
});
