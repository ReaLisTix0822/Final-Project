const test = require('node:test');
const assert = require('node:assert/strict');
const { startApi } = require('./helpers/api');

let api;
test.before(async () => { api = await startApi(); });
test.after(() => api.close());

test('only a buyer who received the product can review it, once', async () => {
    const { db, call, buy, count } = api;
    const review = (user, body = {}) => call('POST', '/reviews', { product_id: 1, rating: 4, comment: 'ดีมาก', ...body }, user);
    const state = async user => (await call('GET', '/products/1', undefined, user)).data.review_state;

    assert.equal((await review(null)).code, 401);
    assert.equal(await state(null), 'guest');
    assert.equal((await review(4)).code, 403);
    assert.equal(await state(4), 'not_received');
    assert.equal(await state(2), 'own');
    assert.equal((await review(2)).code, 403);

    const { order_id } = await buy([[1, 1]]);
    assert.equal((await review(4)).code, 403, 'bought but not received');
    await db.run("UPDATE orders SET status = 'shipped' WHERE id = ?", [order_id]);
    await call('POST', `/orders/${order_id}/received`, {}, 4);
    assert.equal(await state(4), 'ok');

    for (const rating of [0, 6, 4.5, 'x', null]) assert.equal((await review(4, { rating })).code, 400, `rating ${rating}`);
    assert.equal((await review(4, { comment: 'ก'.repeat(2001) })).code, 400);
    assert.equal(await count('reviews'), 0);

    const codes = (await Promise.all([review(4), review(4)])).map(res => res.code).sort();
    assert.deepEqual(codes, [201, 409]);
    assert.equal(await count('reviews'), 1);
    assert.equal(await state(4), 'reviewed');
    assert.equal((await review(5)).code, 403, 'another buyer');
});

test('the AI tools for sellers are closed to guests and buyers', async () => {
    for (const url of ['/ai/generate-story', '/ai/generate-3d', '/ai/autofill-product']) {
        assert.equal((await api.call('POST', url, {})).code, 401, url);
        assert.equal((await api.call('POST', url, {}, 4)).code, 403, url);
    }
});
