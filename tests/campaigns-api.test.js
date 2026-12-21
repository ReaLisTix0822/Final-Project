const test = require('node:test');
const assert = require('node:assert/strict');
const { startApi } = require('./helpers/api');

const day = offset => new Date(Date.now() + offset * 86400000).toISOString().slice(0, 10);
const CAMPAIGN = { title: 'งานทดสอบ', description: 'รายละเอียด', location: 'ขอนแก่น', start_date: day(-1), end_date: day(5), image_url: '/uploads/products/x.webp' };

test('campaigns: create, edit, close and reopen', async t => {
    const api = await startApi();
    t.after(() => api.close());
    const { call } = api;

    for (const user of [undefined, 2, 4]) {
        assert.ok([401, 403].includes((await call('POST', '/campaigns', CAMPAIGN, user)).code));
        assert.ok([401, 403].includes((await call('GET', '/campaigns/manage', undefined, user)).code));
    }
    for (const bad of [{ title: ' ' }, { title: { a: 1 } }, { start_date: '2026-02-31' }, { end_date: day(-3) }, { image_url: 'javascript:alert(1)' }, { image_url: '//evil.example/x.png' }]) {
        assert.equal((await call('POST', '/campaigns', { ...CAMPAIGN, ...bad }, 1)).code, 400, JSON.stringify(bad));
    }
    const { code, data: { id } } = await call('POST', '/campaigns', CAMPAIGN, 1);
    assert.equal(code, 201);

    assert.ok([401, 403].includes((await call('PUT', `/campaigns/${id}`, CAMPAIGN, 2)).code));
    assert.equal((await call('PUT', `/campaigns/${id}`, { ...CAMPAIGN, end_date: day(-9) }, 1)).code, 400);
    assert.equal((await call('PUT', '/campaigns/999', CAMPAIGN, 1)).code, 404);
    assert.equal((await call('PUT', `/campaigns/${id}`, { ...CAMPAIGN, title: 'ชื่อใหม่' }, 1)).code, 200);
    assert.equal((await call('POST', `/campaigns/${id}/join`, {}, 2)).code, 200);

    assert.equal((await call('PUT', `/campaigns/${id}/status`, { is_active: 'false' }, 1)).code, 400);
    assert.ok([401, 403].includes((await call('PUT', `/campaigns/${id}/status`, { is_active: false }, 2)).code));
    assert.equal((await call('PUT', `/campaigns/${id}/status`, { is_active: false }, 1)).code, 200);
    assert.equal((await call('GET', '/campaigns')).count, 0);
    assert.equal((await call('GET', `/campaigns/${id}`)).code, 404);
    assert.equal((await call('GET', `/campaigns/${id}`, undefined, 1)).code, 200);
    assert.equal((await call('POST', `/campaigns/${id}/join`, {}, 3)).code, 404);

    assert.equal((await call('PUT', `/campaigns/${id}/status`, { is_active: true }, 1)).code, 200);
    const [managed] = (await call('GET', '/campaigns/manage', undefined, 1)).data;
    assert.deepEqual([managed.title, managed.start_date, managed.is_active, managed.has_ended, managed.participating_stores_count], ['ชื่อใหม่', CAMPAIGN.start_date, 1, 0, 1]);

    await call('PUT', `/campaigns/${id}`, { ...CAMPAIGN, start_date: day(-9), end_date: day(-3) }, 1);
    assert.equal((await call('POST', `/campaigns/${id}/join`, {}, 3)).code, 409);
});

test('usage statistics are totals counted from the logs', async t => {
    const api = await startApi();
    t.after(() => api.close());
    const { call, db } = api;
    assert.ok([401, 403].includes((await call('GET', '/admin/usage', undefined, 2)).code));

    const empty = (await call('GET', '/admin/usage', undefined, 1)).data;
    assert.ok(Object.values(empty.totals).every(value => value === 0));
    assert.deepEqual([empty.top_searches, empty.empty_searches], [[], []]);

    for (const [user, status, when] of [[4, 'success', 'now'], [4, 'success', 'now'], [5, 'success', '-60 days'], [5, 'wrong_password', 'now']]) {
        await db.run("INSERT INTO login_history (user_id, status, created_at) VALUES (?, ?, datetime('now', ?))", [user, status, when === 'now' ? '0 days' : when]);
    }
    for (const [query, type, found] of [['กระเป๋า', 'text', 2], ['กระเป๋า', 'voice', 2], ['รถยนต์', 'text', 0]]) {
        await db.run("INSERT INTO search_history (query, source, input_type, results_count) VALUES (?, 'home', ?, ?)", [query, type, found]);
    }
    for (const source of ['gemini_flash', 'local_engine']) await db.run("INSERT INTO chatbot_logs (user_message, source) VALUES ('x', ?)", [source]);

    const { totals, top_searches, empty_searches } = (await call('GET', '/admin/usage', undefined, 1)).data;
    assert.deepEqual(totals, {
        logins_all: 3, logins_recent: 2, people_all: 2, people_recent: 1, typed_all: 2, typed_recent: 2,
        voice_all: 1, voice_recent: 1, questions_all: 2, questions_recent: 2, gemini_all: 1, gemini_recent: 1
    });
    assert.deepEqual(top_searches[0], { query: 'กระเป๋า', searches: 2 });
    assert.deepEqual(empty_searches, [{ query: 'รถยนต์', searches: 1 }]);
});
