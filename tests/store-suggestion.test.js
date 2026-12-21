// "แนะนำร้านค้าใหม่" (stores.html) is saved as a complaint of category store_suggestion
const test = require('node:test');
const assert = require('node:assert/strict');
const { startApi } = require('./helpers/api');

test('store suggestion: members can send it, the admin team is told, guests cannot', async t => {
    const api = await startApi();
    t.after(() => api.close());
    const { call, db, count } = api;
    const body = { category: 'store_suggestion', subject: 'แนะนำร้าน: กลุ่มจักสานบ้านดง', detail: 'จังหวัด / ภูมิภาค: ขอนแก่น\nประเภทงานฝีมือหรือเรื่องราว: -\nช่องทางติดต่อ: -' };

    const categories = (await call('GET', '/complaints/categories')).data.categories;
    assert.equal(categories.store_suggestion, 'แนะนำร้านค้า / ช่างฝีมือใหม่', 'the pages read the category name from here');

    assert.ok([401, 403].includes((await call('POST', '/complaints', body)).code), 'guests must sign in first');
    assert.equal(await count('complaints'), 0);

    const sent = await call('POST', '/complaints', body, 4);
    assert.equal(sent.code, 201);
    const row = await db.get('SELECT user_id, category, subject, status FROM complaints WHERE id = ?', [sent.data.id]);
    assert.deepEqual({ ...row }, { user_id: 4, category: 'store_suggestion', subject: body.subject, status: 'open' });

    const note = await db.get("SELECT title, link FROM notifications WHERE user_id = 1 AND type = 'complaint'");
    assert.equal(note.title, 'มีผู้แนะนำร้านค้าหรือช่างฝีมือใหม่');
    assert.equal(note.link, `/admin-complaints.html?id=${sent.data.id}`);

    const mine = (await call('GET', '/complaints/mine', undefined, 4)).data;
    assert.equal(mine.length, 1, 'the sender can follow it on complaints.html');
    assert.equal((await call('POST', '/complaints', { ...body, category: 'store_idea' }, 4)).code, 400, 'unknown categories stay refused');
});
