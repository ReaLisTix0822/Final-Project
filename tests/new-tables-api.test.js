// password_resets, stock_movements, admin_actions, product_questions
const test = require('node:test');
const assert = require('node:assert/strict');
const jwt = require('jsonwebtoken');
const { startApi } = require('./helpers/api');
const { JWT_SECRET, authenticate } = require('../middleware/auth');

const NEW_PASSWORD = 'new-password-1';
const refused = res => assert.ok([401, 403].includes(res.code), `expected a refusal, got ${res.code}`);

test('password reset: one code, one use, same answer for unknown e-mails', async t => {
    const api = await startApi();
    t.after(() => api.close());
    const { call, db, count } = api;
    const forgot = email => call('POST', '/auth/forgot-password', { email });
    const reset = (code, password = NEW_PASSWORD, email = 'u4@example.com') => call('POST', '/auth/reset-password', { email, code, new_password: password });
    const requests = async () => (await call('GET', '/admin/password-resets', undefined, 1)).data;

    const known = await forgot('u4@example.com');
    const unknown = await forgot('nobody@example.com');
    const admin = await forgot('u1@example.com');
    assert.deepEqual([known, known], [unknown, admin], 'the answer must not show who has an account');
    await Promise.all([forgot('u4@example.com'), forgot('u4@example.com')]);
    assert.equal(await count('password_resets'), 1, 'one open request per member, none for admins');
    assert.equal((await db.get("SELECT COUNT(*) AS n FROM notifications WHERE user_id = 1 AND type = 'password_reset'")).n, 1);

    assert.equal((await requests())[0].contact_by, 'call');
    assert.equal((await call('POST', '/auth/forgot-password', { email: 'u4@example.com', contact_by: 'letter' })).code, 400);
    await call('POST', '/auth/forgot-password', { email: 'u4@example.com', contact_by: 'sms' });
    assert.equal((await requests())[0].contact_by, 'sms', 'asking again can change the way of contact');
    assert.equal(await count('password_resets'), 1);
    await call('POST', '/auth/forgot-password', { email: 'u4@example.com', contact_by: 'email' });
    assert.equal((await requests())[0].contact_by, 'email', 'e-mail is a way of contact for members without a phone');
    assert.equal(await count('password_resets'), 1);
    assert.deepEqual(await call('POST', '/auth/forgot-password', { email: 'nobody@example.com', contact_by: 'email' }), known, 'same answer for an unknown e-mail');

    const [{ reset_id }] = await requests();
    for (const user of [undefined, 2, 4]) {
        refused(await call('GET', '/admin/password-resets', undefined, user));
        refused(await call('POST', `/admin/password-resets/${reset_id}/issue`, {}, user));
        refused(await call('PUT', `/admin/password-resets/${reset_id}/cancel`, {}, user));
    }
    assert.equal((await reset('AAAAAAAA')).code, 400, 'no code was issued yet');

    const first = await issue(api, reset_id);
    const code = await issue(api, reset_id);
    assert.match(code, /^[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/);
    assert.ok(!JSON.stringify(await db.all('SELECT * FROM password_resets')).includes(code.replace('-', '')), 'only the hash is stored');
    assert.ok(!JSON.stringify(await requests()).includes('code'), 'the list never sends the code or its hash');
    assert.equal((await reset(first)).code, 400, 'a new code replaces the old one');

    assert.equal((await reset(code, 'short')).code, 400);
    assert.equal((await reset(code, NEW_PASSWORD, 'u5@example.com')).code, 400, 'the code belongs to one member');
    const oldToken = jwt.sign({ id: 4, iat: Math.floor(Date.now() / 1000) - 60 }, JWT_SECRET);
    assert.equal((await reset(` ${code.toLowerCase().replace('-', ' ')} `)).code, 200, 'spaces and small letters are fine');
    assert.equal((await reset(code)).code, 400, 'used only once');

    assert.equal((await call('POST', '/auth/login', { email: 'u4@example.com', password: NEW_PASSWORD })).code, 200);
    const check = token => new Promise(resolve => authenticate({ headers: { authorization: `Bearer ${token}` } },
        { status(status) { this.code = status; return this; }, json() { resolve(this.code); } }, () => resolve(200)));
    assert.equal(await check(oldToken), 401, 'sessions from before the reset end');
    assert.equal(await check(jwt.sign({ id: 4 }, JWT_SECRET)), 200);
    assert.equal(await check(jwt.sign({ id: 5, iat: Math.floor(Date.now() / 1000) - 60 }, JWT_SECRET)), 200, 'other members stay signed in');
});

// The answer has its own "code" field, which call() uses for the HTTP status
async function issue(api, id) {
    const token = jwt.sign({ id: 1 }, JWT_SECRET);
    const res = await fetch(`${api.base}/admin/password-resets/${id}/issue`, { method: 'POST', headers: { Authorization: `Bearer ${token}` } });
    assert.equal(res.status, 200);
    return (await res.json()).code;
}

test('password reset: five wrong tries or thirty minutes end the code', async t => {
    const api = await startApi();
    t.after(() => api.close());
    const { call, db } = api;
    const open = async () => {
        await call('POST', '/auth/forgot-password', { email: 'u4@example.com' });
        const [{ reset_id }] = (await call('GET', '/admin/password-resets', undefined, 1)).data;
        return { reset_id, code: await issue(api, reset_id) };
    };
    const reset = code => call('POST', '/auth/reset-password', { email: 'u4@example.com', code, new_password: NEW_PASSWORD });

    const one = await open();
    const wrong = await Promise.all(Array.from({ length: 8 }, () => reset('22222222')));      // at the same time
    assert.ok(wrong.every(res => res.code === 400));
    assert.equal((await reset(one.code)).code, 400, 'the right code is too late after five tries');
    assert.equal((await db.get('SELECT status, attempts FROM password_resets WHERE reset_id = ?', [one.reset_id])).attempts, 5);

    const two = await open();
    await db.run("UPDATE password_resets SET expires_at = datetime('now', '-1 minutes') WHERE reset_id = ?", [two.reset_id]);
    assert.equal((await reset(two.code)).code, 400);
    assert.equal((await call('POST', `/admin/password-resets/${two.reset_id}/issue`, {}, 1)).code, 404, 'an expired request cannot be revived');

    const three = await open();
    assert.equal((await call('PUT', `/admin/password-resets/${three.reset_id}/cancel`, {}, 1)).code, 200);
    assert.equal((await reset(three.code)).code, 400);
    assert.equal((await db.get('SELECT password_hash FROM users WHERE id = 4')).password_hash, 'x');
});

test('stock history: every change, and stock_after is the real stock', async t => {
    const api = await startApi();
    t.after(() => api.close());
    const { call, buy, stock, db } = api;
    const { data: { id } } = await call('POST', '/products', { name: 'ตะกร้า', price: 100, category_id: 1, image_url: '/images/x.webp', stock: 0 }, 2);
    assert.equal(await stock(id), 0, 'zero pieces stay zero');
    const put = (body, user = 2) => call('PUT', `/products/${id}`, body, user);
    const history = async user => call('GET', `/products/${id}/stock-history`, undefined, user);

    await put({ stock: 6 });
    await put({ stock: 6 });                      // same number: nothing changed
    await put({ name: 'ตะกร้าใหม่' });              // stock not sent
    for (const bad of [-1, 1.5, 'abc']) assert.equal((await put({ stock: bad })).code, 400);

    const bought = await Promise.all([buy([[id, 2]], 4), buy([[id, 2]], 5), buy([[id, 2]], 4), buy([[id, 2]], 5)]);
    const orders = bought.filter(res => res.code === 201);
    assert.equal(orders.length, 3, 'only three pairs can be sold');
    await call('POST', `/orders/${orders[0].order_id}/cancel`, {}, bought.indexOf(orders[0]) % 2 ? 5 : 4);

    const { data, product } = await history(2);
    assert.deepEqual(data.map(row => [row.reason, row.change_qty, row.stock_after]).reverse(),
        [['initial', 0, 0], ['adjust', 6, 6], ['sale', -2, 4], ['sale', -2, 2], ['sale', -2, 0], ['cancel', 2, 2]]);
    assert.equal(product.stock, await stock(id));
    assert.equal((await db.get('SELECT SUM(change_qty) AS n FROM stock_movements WHERE product_id = ?', [id])).n, await stock(id));
    assert.ok(!('changed_by' in data[0]), 'the buyer behind a sale is not sent');

    assert.equal((await history(1)).code, 200);
    for (const user of [undefined, 3, 4]) refused(await history(user));
});

test('admin actions are logged without personal data', async t => {
    const api = await startApi();
    t.after(() => api.close());
    const { call, db } = api;
    await call('PUT', '/admin/stores/3/verify', { status: 'approved' }, 1);
    await call('PUT', '/admin/users/4', { full_name: 'ชื่อ ใหม่', email: 'u4@example.com', phone: '0812345678' }, 1);
    await call('PUT', '/admin/users/4', { full_name: 'ชื่อ ใหม่', email: 'u4@example.com', phone: '0812345678' }, 1);      // nothing changed
    await call('DELETE', '/admin/users/5', undefined, 1);
    await call('PUT', '/admin/products/1/remove', { reason: 'ผิดกฎของเว็บ' }, 1);
    await call('PUT', '/admin/products/1/remove', { reason: 'x' }, 1);                                                  // refused: not logged
    await call('PUT', '/admin/products/1/restore', {}, 1);
    await call('PUT', '/products/2', { name: 'Seller edit' }, 2);                                                       // not an admin

    const { data, has_more } = await call('GET', '/admin/actions', undefined, 1);
    assert.deepEqual(data.map(row => row.action).reverse(), ['store_approve', 'user_edit', 'user_delete', 'product_remove', 'product_restore']);
    assert.equal(has_more, false);
    assert.equal(data.find(row => row.action === 'user_edit').detail, 'แก้: ชื่อ, เบอร์โทร');
    assert.ok(!/u4@|u5@|0812345678|User 5/.test(JSON.stringify(data)));
    assert.match(data.find(row => row.action === 'product_remove').detail, /ผิดกฎของเว็บ/);
    assert.equal(data[0].target_label, 'สินค้า #1');
    for (const user of [undefined, 2, 4]) refused(await call('GET', '/admin/actions', undefined, user));

    for (let i = 0; i < 8; i++) await db.run("INSERT INTO admin_actions (admin_id, action, target_type, target_id) VALUES (1, 'review_hide', 'review', ?)", [i + 1]);
    const page1 = await call('GET', '/admin/actions', undefined, 1);
    const page2 = await call('GET', `/admin/actions?before=${page1.data.at(-1).action_id}`, undefined, 1);
    assert.deepEqual([page1.data.length, page1.has_more, page2.data.length, page2.has_more], [10, true, 3, false]);
});

test('product questions: members ask, the store answers, admins hide', async t => {
    const api = await startApi();
    t.after(() => api.close());
    const { call, db, count } = api;
    await db.run("UPDATE users SET full_name = 'สมหญิง นามสกุลลับ' WHERE id = 4");
    const ask = (question, user = 4, product_id = 1) => call('POST', '/questions', { product_id, question }, user);
    const list = (user, product = 1) => call('GET', `/questions?product_id=${product}`, undefined, user);

    assert.equal((await ask('ซักน้ำได้ไหม')).code, 201);
    assert.equal((await ask('ถามเอง ตอบเอง', 2)).code, 403, 'not on the own product');
    refused(await ask('ผู้ดูแลถาม', 1));
    refused(await ask('ไม่ได้เข้าสู่ระบบ', null));
    assert.equal((await ask('?')).code, 400);
    assert.equal((await ask('ก'.repeat(501))).code, 400);
    assert.equal((await ask({ a: 1 })).code, 400);
    assert.equal((await ask('ร้านยังไม่อนุมัติ', 4, 4)).code, 404);
    const many = await Promise.all(['ข้อสอง', 'ข้อสาม', 'ข้อสี่', 'ข้อห้า'].map(text => ask(`${text} ครับ`)));
    assert.equal(many.filter(res => res.code === 201).length, 2, 'three waiting questions at most');
    assert.equal(await count('product_questions'), 3);

    const guest = await list();
    assert.deepEqual([guest.can_ask, guest.can_answer, guest.can_hide], [true, false, false]);
    assert.equal(guest.data[0].asker, 'สมหญิง');
    assert.ok(!/นามสกุลลับ|user_id|@/.test(JSON.stringify(guest)));
    assert.equal((await list(2)).can_answer, true);
    assert.equal((await list(undefined, 4)).code, 404);

    const id = guest.data.at(-1).question_id;
    const answer = (text, user) => call('PUT', `/questions/${id}/answer`, { answer: text }, user);
    refused(await answer('ได้ค่ะ', 4));
    refused(await answer('ร้านอื่นตอบ', 3));
    refused(await answer('ผู้ดูแลตอบ', 1));
    assert.equal((await answer('ซักมือได้ค่ะ', 2)).code, 200);
    assert.equal((await answer('ซักมือได้ค่ะ ห้ามปั่น', 2)).code, 200);
    assert.equal((await list()).data.at(-1).answer, 'ซักมือได้ค่ะ ห้ามปั่น');
    assert.equal((await db.get("SELECT COUNT(*) AS n FROM notifications WHERE user_id = 4 AND type = 'question'")).n, 1, 'told once, not for every edit');

    refused(await call('PUT', `/questions/${id}/hidden`, { hidden: true }, 2));
    assert.equal((await call('PUT', `/questions/${id}/hidden`, { hidden: 'yes' }, 1)).code, 400);
    assert.equal((await call('PUT', `/questions/${id}/hidden`, { hidden: true }, 1)).code, 200);
    assert.equal((await list()).data.length, 2);
    assert.equal((await list(1)).data.length, 3);
    assert.equal((await answer('แก้คำตอบที่ถูกซ่อน', 2)).code, 404);
});

test('closing an account removes its questions and reset requests', async t => {
    const api = await startApi();
    t.after(() => api.close());
    const { call, db, count } = api;
    await db.run('UPDATE users SET password_hash = ? WHERE id = 4', [require('bcryptjs').hashSync('my-password', 4)]);
    await call('POST', '/questions', { product_id: 1, question: 'คำถามของฉัน' }, 4);
    await call('POST', '/auth/forgot-password', { email: 'u4@example.com' });
    assert.equal((await call('DELETE', '/auth/account', { password: 'my-password' }, 4)).code, 200);
    assert.deepEqual([await count('product_questions'), await count('password_resets')], [0, 0]);
});
