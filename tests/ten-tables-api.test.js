// Ten tables added on 2026-12-18 (40 -> 50): support_goal_updates, store_announcements, review_votes,
// product_tags, product_tag_map, accessibility_feedback, notification_preferences, push_subscriptions,
// faqs, site_announcements
const test = require('node:test');
const assert = require('node:assert/strict');
const { startApi } = require('./helpers/api');

const TEN = ['support_goal_updates', 'store_announcements', 'review_votes', 'product_tags', 'product_tag_map',
    'accessibility_feedback', 'notification_preferences', 'push_subscriptions', 'faqs', 'site_announcements'];

async function personalRows(db, userId) {
    const n = async sql => Number((await db.get(sql, [userId])).n);
    return {
        votes: await n('SELECT COUNT(*) AS n FROM review_votes WHERE user_id = ?'),
        prefs: await n('SELECT COUNT(*) AS n FROM notification_preferences WHERE user_id = ?'),
        push: await n('SELECT COUNT(*) AS n FROM push_subscriptions WHERE user_id = ?'),
        feedback: await n('SELECT COUNT(*) AS n FROM accessibility_feedback WHERE user_id = ?')
    };
}
async function addPersonalRows(db, userId) {
    await db.run("INSERT INTO reviews (id, product_id, buyer_id, rating, comment, status) VALUES (?, 1, 4, 5, 'ดีมาก', 'approved')", [900 + userId]);
    await db.run('INSERT INTO review_votes (review_id, user_id) VALUES (?, ?)', [900 + userId, userId]);
    await db.run("INSERT INTO notification_preferences (user_id, category, in_app, push) VALUES (?, 'orders', 0, 0)", [userId]);
    await db.run("INSERT INTO push_subscriptions (user_id, endpoint, p256dh, auth) VALUES (?, ?, 'k', 'a')", [userId, `https://push.example/${userId}`]);
    await db.run("INSERT INTO accessibility_feedback (user_id, category, page_url, description) VALUES (?, 'visual', '/', 'ตัวอักษรเล็กเกินไปในหน้าแรก')", [userId]);
}

test('ten new tables exist and personal rows go with the account', async t => {
    const api = await startApi();
    t.after(() => api.close());
    const { call, db, count } = api;
    const names = (await db.all("SELECT name FROM sqlite_master WHERE type = 'table'")).map(r => r.name);
    assert.deepEqual(TEN.filter(name => !names.includes(name)), [], 'every new table is created');

    // Member closes the account
    await db.run('UPDATE users SET password_hash = ? WHERE id = 5', [require('bcryptjs').hashSync('my-password', 4)]);
    await addPersonalRows(db, 5);
    assert.equal((await call('DELETE', '/auth/account', { password: 'my-password' }, 5)).code, 200);
    assert.deepEqual(await personalRows(db, 5), { votes: 0, prefs: 0, push: 0, feedback: 0 });
    assert.equal(await count('accessibility_feedback'), 1, 'the report on the website stays, without the name');

    // Admin deletes an account (user 4 has a review, so use a fresh member)
    await db.run("INSERT INTO users (id, email, password_hash, full_name, role) VALUES (7, 'u7@example.com', 'x', 'User 7', 'buyer')");
    await addPersonalRows(db, 7);
    assert.equal((await call('DELETE', '/admin/users/7', undefined, 1)).code, 200);
    assert.deepEqual(await personalRows(db, 7), { votes: 0, prefs: 0, push: 0, feedback: 0 });
    assert.equal(await count('accessibility_feedback'), 2);
});

test('goal updates: only the owner of a store with a goal posts them', async t => {
    const api = await startApi();
    t.after(() => api.close());
    const { call, db } = api;
    const post = (message, user = 2) => call('POST', '/stores/my-store/goal-updates', { message }, user);

    const noGoal = await post('ซื้อจักรเย็บผ้าแล้ว');
    assert.equal(noGoal.code, 400);
    assert.match(noGoal.message, /ตั้งเป้าหมายก่อน/);
    await db.run("UPDATE stores SET support_goal_title = 'จักรเย็บผ้า', support_goal_target = 5000 WHERE id = 1");
    const saved = await post('ซื้อจักรเย็บผ้าแล้ว');
    assert.equal(saved.code, 201);
    assert.equal(saved.data.message, 'ซื้อจักรเย็บผ้าแล้ว');
    assert.equal((await post('   ')).code, 400);
    assert.equal((await post('ก'.repeat(301))).code, 400);
    assert.equal((await post('ผู้ซื้อโพสต์', 4)).code, 403);
    await db.run("UPDATE stores SET support_goal_title = 'x', support_goal_target = 100 WHERE id = 3");
    assert.equal((await post('ร้านยังไม่อนุมัติ', 6)).code, 403);

    const store = await call('GET', '/stores/1');
    assert.deepEqual(store.data.goal_updates.map(u => u.message), ['ซื้อจักรเย็บผ้าแล้ว']);
    const id = saved.data.update_id;
    assert.equal((await call('DELETE', `/stores/my-store/goal-updates/${id}`, undefined, 3)).code, 404, 'another store cannot delete it');
    assert.equal((await call('DELETE', `/stores/my-store/goal-updates/${id}`, undefined, 2)).code, 200);
    assert.deepEqual((await call('GET', '/stores/1')).data.goal_updates, []);
});

test('store announcements reach followers', async t => {
    const api = await startApi();
    t.after(() => api.close());
    const { call, db } = api;
    await db.run('INSERT INTO follows (buyer_id, store_id) VALUES (4, 1)');
    const post = (title, body, user = 2) => call('POST', '/stores/my-store/announcements', { title, body }, user);
    const notes = async user => Number((await db.get("SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND type = 'store_announcement'", [user])).n);

    const saved = await post('ลดราคาปีใหม่', 'ทุกชิ้นลด 10% ถึงสิ้นเดือน');
    assert.equal(saved.code, 201);
    assert.deepEqual([await notes(4), await notes(5)], [1, 0], 'only followers are told');
    assert.equal((await post('ลด', 'ข้อความยาวพอ')).code, 400);
    assert.equal((await post('หัวข้อ', 'สั้น')).code, 400);
    assert.equal((await post('ผู้ซื้อโพสต์', 'ไม่ควรได้', 4)).code, 403);
    for (const n of [2, 3, 4]) await post(`ประกาศที่ ${n}`, 'รายละเอียดประกาศ');

    const store = await call('GET', '/stores/1');
    assert.deepEqual(store.data.announcements.map(a => a.title), ['ประกาศที่ 4', 'ประกาศที่ 3', 'ประกาศที่ 2']);
    assert.equal((await call('GET', '/stores/my-store/announcements', undefined, 2)).data.length, 4);
    const id = saved.data.announcement_id;
    assert.equal((await call('DELETE', `/stores/my-store/announcements/${id}`, undefined, 3)).code, 404);
    assert.equal((await call('DELETE', `/stores/my-store/announcements/${id}`, undefined, 2)).code, 200);
});

test('review votes: one per member, not on your own review', async t => {
    const api = await startApi();
    t.after(() => api.close());
    const { call, db } = api;
    await db.run("INSERT INTO reviews (id, product_id, buyer_id, rating, comment, status) VALUES (50, 1, 4, 5, 'สวยมาก', 'approved')");
    await db.run("INSERT INTO reviews (id, product_id, buyer_id, rating, comment, status) VALUES (51, 1, 5, 4, 'รอตรวจ', 'pending')");
    const vote = (id, user) => call('POST', `/reviews/${id}/helpful`, undefined, user);

    assert.deepEqual((({ voted, helpful_count }) => ({ voted, helpful_count }))(await vote(50, 5)), { voted: true, helpful_count: 1 });
    const mine = (await call('GET', '/products/1', undefined, 5)).data.reviews.find(r => r.id === 50);
    assert.deepEqual([mine.helpful_count, mine.voted_by_me], [1, true]);
    assert.deepEqual((({ voted, helpful_count }) => ({ voted, helpful_count }))(await vote(50, 5)), { voted: false, helpful_count: 0 });
    await Promise.all([vote(50, 2), vote(50, 2)]);
    assert.ok([0, 1].includes(Number((await db.get('SELECT COUNT(*) AS n FROM review_votes WHERE review_id = 50')).n)), 'two clicks at once never count twice');

    assert.equal((await vote(50, 4)).code, 403, 'not on your own review');
    assert.equal((await vote(51, 2)).code, 404, 'only approved reviews');
    assert.equal((await call('POST', '/reviews/50/helpful')).code, 401);
    const guest = (await call('GET', '/products/1')).data.reviews.find(r => r.id === 50);
    assert.equal(guest.voted_by_me, false);
});

test('product tags: cleaned, at most 5, filter by tag', async t => {
    const { cleanTags } = require('../services/productTags');
    assert.deepEqual(cleanTags(' ทำมือ , ทำมือ,ผ้าฝ้าย '), ['ทำมือ', 'ผ้าฝ้าย']);
    assert.deepEqual(cleanTags(['ผ้า  ทอ', 'ผ้า ทอ', '']), ['ผ้า ทอ'], 'spaces squeezed, case-insensitive duplicates and blanks dropped');
    assert.throws(() => cleanTags('a,b,c,d,e,f'), err => err.status === 400);
    assert.throws(() => cleanTags(['ก'.repeat(31)]), err => err.status === 400);

    const api = await startApi();
    t.after(() => api.close());
    const { call } = api;
    assert.equal((await call('PUT', '/products/1', { tags: ['ทำมือ', 'ของขวัญ'] }, 2)).code, 200);
    const tagged = await call('GET', `/products?tag=${encodeURIComponent('ทำมือ')}`);
    assert.deepEqual(tagged.data.map(p => p.id), [1]);
    assert.equal((await call('PUT', '/products/1', { name: 'ชื่อใหม่' }, 2)).code, 200);
    assert.deepEqual((await call('GET', '/products/1')).data.tags, ['ทำมือ', 'ของขวัญ'], 'a PUT without tags keeps them');
    assert.equal((await call('PUT', '/products/1', { tags: ['ของคนอื่น'] }, 3)).code, 403);
    assert.equal((await call('PUT', '/products/1', { tags: 'a,b,c,d,e,f' }, 2)).code, 400);
    assert.deepEqual((await call('GET', '/products/1')).data.tags, ['ทำมือ', 'ของขวัญ']);

    const created = await call('POST', '/products', { name: 'ผ้าพันคอ', price: 300, category_id: 1, image_url: '/images/x.webp', tags: 'ผ้าฝ้าย, ทำมือ' }, 2);
    assert.equal(created.code, 201);
    assert.deepEqual((await call('GET', `/products/${created.data.id}`)).data.tags.sort(), ['ทำมือ', 'ผ้าฝ้าย'].sort(), 'order follows when each tag was first made');
    assert.deepEqual((await call('GET', `/products?tag=${encodeURIComponent('ทำมือ')}`)).data.map(p => p.id).sort(), [1, created.data.id].sort());
    assert.equal((await call('PUT', '/products/1', { tags: [] }, 2)).code, 200);
    assert.deepEqual((await call('GET', '/products/1')).data.tags, [], 'an empty list clears the tags');
});

test('accessibility feedback: anyone reports, admins follow up', async t => {
    const api = await startApi();
    t.after(() => api.close());
    const { call, db } = api;
    require('../routes/accessibilityFeedback').resetLimits();
    const send = (body, user) => call('POST', '/accessibility-feedback', { category: 'visual', description: 'ปุ่มตะกร้าตัวเล็กมาก มองไม่เห็น', page_url: '/cart.html', ...body }, user);

    const guest = await send({});
    assert.equal(guest.code, 201);
    const row = await db.get('SELECT user_id, page_url, status FROM accessibility_feedback WHERE feedback_id = ?', [guest.data.feedback_id]);
    assert.deepEqual([row.user_id, row.page_url, row.status], [null, '/cart.html', 'new']);
    assert.equal((await send({ category: 'x' })).code, 400);
    assert.equal((await send({ description: 'สั้นไป' })).code, 400);
    const outside = await send({ page_url: 'https://evil.example/' }, 4);
    assert.equal(outside.code, 201);
    assert.equal((await db.get('SELECT page_url, user_id FROM accessibility_feedback WHERE feedback_id = ?', [outside.data.feedback_id])).page_url, '/', 'only paths on this site are kept');
    for (let i = 0; i < 3; i++) assert.equal((await send({})).code, 201);
    assert.equal((await send({})).code, 429, 'the sixth report in 10 minutes is refused');

    assert.equal((await call('GET', '/accessibility-feedback', undefined, 4)).code, 403);
    const list = await call('GET', '/accessibility-feedback', undefined, 1);
    assert.equal(list.data.length, 5);
    const before = Number((await db.get('SELECT COUNT(*) AS n FROM admin_actions')).n);
    assert.equal((await call('PUT', `/accessibility-feedback/${guest.data.feedback_id}`, { status: 'resolved' }, 1)).code, 200);
    assert.equal(Number((await db.get('SELECT COUNT(*) AS n FROM admin_actions')).n), before + 1);
    assert.equal((await db.get('SELECT status FROM accessibility_feedback WHERE feedback_id = ?', [guest.data.feedback_id])).status, 'resolved');
    assert.equal((await call('PUT', `/accessibility-feedback/${guest.data.feedback_id}`, { status: 'done' }, 1)).code, 400);
    assert.equal((await call('PUT', '/accessibility-feedback/9999', { status: 'resolved' }, 1)).code, 404);
});

test('notification preferences: categories switch off, account notices never do', async t => {
    const api = await startApi();
    t.after(() => api.close());
    const { call, db } = api;
    const { notify, notifyChat } = require('../services/notificationService');
    const count = async type => Number((await db.get('SELECT COUNT(*) AS n FROM notifications WHERE user_id = 4 AND type = ?', [type])).n);

    const prefs = await call('GET', '/notifications/preferences', undefined, 4);
    assert.deepEqual(Object.keys(prefs.data).sort(), ['messages', 'orders', 'reviews', 'stores']);
    assert.deepEqual(prefs.data.orders, { in_app: true, push: true }, 'no row yet = everything on');

    assert.equal((await call('PUT', '/notifications/preferences', { category: 'orders', in_app: false, push: true }, 4)).code, 200);
    assert.equal((await call('PUT', '/notifications/preferences', { category: 'orders', in_app: false, push: false }, 4)).code, 200, 'saving twice updates the same row');
    assert.equal(Number((await db.get("SELECT COUNT(*) AS n FROM notification_preferences WHERE user_id = 4 AND category = 'orders'")).n), 1);
    assert.deepEqual((await call('GET', '/notifications/preferences', undefined, 4)).data.orders, { in_app: false, push: false });
    assert.equal((await call('PUT', '/notifications/preferences', { category: 'x', in_app: false, push: false }, 4)).code, 400);
    assert.equal((await call('GET', '/notifications/preferences')).code, 401);

    await notify(4, { type: 'order_status', title: 'สถานะ' });
    assert.equal(await count('order_status'), 0, 'orders switched off');
    await notify(4, { type: 'store_approved', title: 'อนุมัติ' });
    await notify(4, { type: 'password_reset', title: 'รหัส' });
    assert.deepEqual([await count('store_approved'), await count('password_reset')], [1, 1], 'account and security notices are always sent');

    await call('PUT', '/notifications/preferences', { category: 'messages', in_app: false, push: false }, 4);
    await notifyChat(4, { title: 'แชต', message: 'สวัสดี', link: '/messages.html?c=1' });
    assert.equal(await count('chat'), 0);
    await notify(5, { type: 'order_status', title: 'คนอื่นยังได้' });
    assert.equal(Number((await db.get("SELECT COUNT(*) AS n FROM notifications WHERE user_id = 5 AND type = 'order_status'")).n), 1);
});

test('push: saved per device, gone when the browser says so, never breaks an order', async t => {
    const push = require('../services/pushService');
    const api = await startApi();
    const { notify } = require('../services/notificationService');
    const calls = [];
    t.after(() => { push.setSender(null); return api.close(); });
    const { call, db, buy } = api;
    const sub = { endpoint: 'https://push.example.invalid/abc', keys: { p256dh: 'BKey', auth: 'AuthKey' } };
    const rows = async () => Number((await db.get('SELECT COUNT(*) AS n FROM push_subscriptions')).n);

    assert.equal((await call('POST', '/notifications/push/subscribe', sub, 2)).code, 201);
    assert.equal((await call('POST', '/notifications/push/subscribe', sub, 2)).code, 201);
    assert.equal(await rows(), 1, 'one row per device');
    assert.equal((await call('POST', '/notifications/push/subscribe', { ...sub, endpoint: 'http://x' }, 2)).code, 400);
    assert.equal((await call('POST', '/notifications/push/subscribe', { ...sub, endpoint: 'https://' + 'a'.repeat(500) }, 2)).code, 400);
    assert.equal((await call('POST', '/notifications/push/subscribe', sub)).code, 401);

    push.setSender(async (subscription, payload) => { calls.push(JSON.parse(payload)); throw Object.assign(new Error('gone'), { statusCode: 410 }); });
    push.forceEnabled(true);
    await assert.doesNotReject(notify(2, { type: 'order_new', title: 'มีคำสั่งซื้อใหม่', link: '/seller-dashboard.html' }));
    await new Promise(resolve => setTimeout(resolve, 50));
    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, '/seller-dashboard.html');
    assert.equal(await rows(), 0, 'a 410 removes the subscription');

    await call('POST', '/notifications/push/subscribe', sub, 2);
    await call('PUT', '/notifications/preferences', { category: 'orders', in_app: true, push: false }, 2);
    await notify(2, { type: 'order_new', title: 'ไม่ควร push' });
    await new Promise(resolve => setTimeout(resolve, 50));
    assert.equal(calls.length, 1, 'push switched off for orders');

    await call('PUT', '/notifications/preferences', { category: 'orders', in_app: true, push: true }, 2);
    assert.equal((await buy([[1, 1]])).code, 201, 'the order still goes through while push fails');
    await new Promise(resolve => setTimeout(resolve, 50));
    assert.equal(calls.length, 2, 'the new order was pushed to the seller');

    await call('POST', '/notifications/push/subscribe', sub, 3);
    assert.equal(Number((await db.get('SELECT user_id FROM push_subscriptions WHERE endpoint = ?', [sub.endpoint])).user_id), 3, 'a device that signs in as someone else moves to them');
    assert.equal((await call('DELETE', '/notifications/push/subscribe', { endpoint: sub.endpoint }, 2)).code, 200);
    assert.equal(await rows(), 1, 'only the owner can remove it');
    assert.equal((await call('DELETE', '/notifications/push/subscribe', { endpoint: sub.endpoint }, 3)).code, 200);
    assert.equal(await rows(), 0);
});

test('faqs: admins write, everyone reads published ones', async t => {
    const api = await startApi();
    t.after(() => api.close());
    const { call, db } = api;
    const faq = { category: 'การสั่งซื้อ', question: 'ค่าส่งเท่าไร', answer: 'ร้านละ 50 บาท', sort_order: 1, is_published: true };

    const saved = await call('POST', '/content/faqs', faq, 1);
    assert.equal(saved.code, 201);
    assert.equal((await call('POST', '/content/faqs', faq, 4)).code, 403);
    assert.equal((await call('POST', '/content/faqs', faq)).code, 401);
    const draft = await call('POST', '/content/faqs', { ...faq, question: 'ยังไม่เผยแพร่', is_published: false }, 1);
    assert.equal(draft.code, 201);
    assert.equal((await call('POST', '/content/faqs', { ...faq, question: 'สั้นๆ'.slice(0, 4) }, 1)).code, 400);
    assert.equal((await call('POST', '/content/faqs', { ...faq, category: '' }, 1)).code, 400);

    const open = await call('GET', '/content/faqs');
    assert.deepEqual(open.data.map(f => f.question), ['ค่าส่งเท่าไร']);
    assert.equal((await call('GET', '/content/faqs?all=1')).data.length, 1, 'guests never see drafts');
    assert.equal((await call('GET', '/content/faqs?all=1', undefined, 1)).data.length, 2);

    const id = draft.data.faq_id;
    assert.equal((await call('PUT', `/content/faqs/${id}`, { ...faq, question: 'เผยแพร่แล้ว', is_published: true }, 1)).code, 200);
    assert.equal((await call('GET', '/content/faqs')).data.length, 2);
    assert.equal((await call('DELETE', `/content/faqs/${id}`, undefined, 4)).code, 403);
    assert.equal((await call('DELETE', `/content/faqs/${id}`, undefined, 1)).code, 200);
    assert.equal((await call('DELETE', `/content/faqs/${id}`, undefined, 1)).code, 404);
    assert.equal(Number((await db.get("SELECT COUNT(*) AS n FROM admin_actions WHERE action LIKE 'faq_%'")).n), 4);
});

test('site announcement: only safe links, only while it runs', async t => {
    const api = await startApi();
    t.after(() => api.close());
    const { call } = api;
    const day = offset => new Date(Date.now() + offset * 864e5).toLocaleDateString('en-CA', { timeZone: 'Asia/Bangkok' });
    const post = (body, user = 1) => call('POST', '/content/announcements', { message: 'ลดค่าส่งช่วงปีใหม่', starts_on: day(0), is_active: true, ...body }, user);

    assert.equal((await post({ link_url: 'javascript:alert(1)' })).code, 400);
    assert.equal((await post({ link_url: '//evil.example' })).code, 400);
    assert.equal((await post({ link_url: 'http://plain.example' })).code, 400);
    assert.equal((await post({ message: 'สั้น' })).code, 400);
    assert.equal((await post({ starts_on: day(3), ends_on: day(1) })).code, 400, 'ends before it starts');
    assert.equal((await post({}, 4)).code, 403);
    assert.equal((await call('GET', '/content/announcement')).data, null, 'nothing running yet');

    assert.equal((await post({ message: 'เริ่มพรุ่งนี้', starts_on: day(1) })).code, 201);
    assert.equal((await post({ message: 'ปิดไว้ก่อน', is_active: false })).code, 201);
    assert.equal((await post({ message: 'หมดเขตเมื่อวาน', starts_on: day(-3), ends_on: day(-1) })).code, 201);
    assert.equal((await call('GET', '/content/announcement')).data, null, 'future, switched off and ended ones stay hidden');

    const live = await post({ link_url: '/campaigns.html', ends_on: day(0) });
    assert.equal(live.code, 201);
    const shown = (await call('GET', '/content/announcement')).data;
    assert.deepEqual([shown.message, shown.link_url], ['ลดค่าส่งช่วงปีใหม่', '/campaigns.html']);
    assert.equal((await post({ message: 'ลิงก์ภายนอกแบบปลอดภัย', link_url: 'https://www.example.org/x' })).code, 201);
    assert.equal((await call('GET', '/content/announcement')).data.message, 'ลิงก์ภายนอกแบบปลอดภัย', 'the newest running one wins');

    assert.equal((await call('GET', '/content/announcements', undefined, 4)).code, 403);
    assert.equal((await call('GET', '/content/announcements', undefined, 1)).data.length, 5);
    const id = live.data.announcement_id;
    assert.equal((await call('PUT', `/content/announcements/${id}`, { message: 'แก้ข้อความแล้ว', starts_on: day(0), link_url: 'javascript:x' }, 1)).code, 400);
    assert.equal((await call('PUT', `/content/announcements/${id}`, { message: 'แก้ข้อความแล้ว', starts_on: day(0), is_active: false }, 1)).code, 200);
    assert.equal((await call('DELETE', `/content/announcements/${id}`, undefined, 1)).code, 200);
    assert.equal((await call('DELETE', `/content/announcements/${id}`, undefined, 1)).code, 404);
});
