// Sign-in with Google / Facebook / LINE (mock mode by default): schema, password-less accounts, sign-in flow, linking
const test = require('node:test');
const assert = require('node:assert/strict');
const { startApi } = require('./helpers/api');

// Helpers: a browser's cookies through the whole trip
const SOCIAL_KEYS = ['GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET', 'FACEBOOK_APP_ID', 'FACEBOOK_APP_SECRET', 'LINE_CHANNEL_ID', 'LINE_CHANNEL_SECRET', 'SOCIAL_LOGIN_MOCK'];
const jwtFor = id => require('jsonwebtoken').sign({ id }, require('../middleware/auth').JWT_SECRET);
const cookiesOf = res => (res.headers.getSetCookie ? res.headers.getSetCookie() : []).map(c => c.split(';')[0]).filter(c => !/=$/.test(c));

// The full trip with every cookie a real browser would carry (state, result binding, link binding)
async function browserFlow(api, provider, query, { linkFor, skipCookie } = {}) {
    let jar = [];
    const keep = res => { for (const c of cookiesOf(res)) { jar = jar.filter(j => j.split('=')[0] !== c.split('=')[0]); jar.push(c); } };
    const headers = () => ({ cookie: jar.filter(c => !skipCookie || !c.startsWith(skipCookie + '=')).join('; ') });
    let startUrl = `${api.base}/auth/social/${provider}/start`;
    if (linkFor) {
        const res = await fetch(`${api.base}/auth/social/${provider}/link`, { method: 'POST', headers: { Authorization: `Bearer ${jwtFor(linkFor)}` } });
        const body = await res.json();
        if (res.status !== 200) return { link: { code: res.status, ...body } };
        keep(res);
        startUrl = api.base.replace(/\/api$/, '') + body.url;
    }
    const start = await fetch(startUrl, { redirect: 'manual', headers: headers() });
    const refusedTo = start.headers.get('location') || '';
    if (start.status !== 302 || refusedTo.includes('#social-error=')) return { start: { code: start.status, location: refusedTo } };
    keep(start);
    const state = new URL(start.headers.get('location'), 'http://x').searchParams.get('state');
    const back = await fetch(`${api.base}/auth/social/${provider}/callback?${new URLSearchParams({ state, ...query })}`, { redirect: 'manual', headers: headers() });
    keep(back);
    const code = decodeURIComponent(back.headers.get('location').split('=').slice(1).join('='));
    const res = await fetch(`${api.base}/auth/social/exchange`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers() }, body: JSON.stringify({ code }) });
    return { location: back.headers.get('location'), exchange: { code: res.status, ...await res.json() } };
}


test('schema: social accounts table and password-less users', async t => {
    const api = await startApi(); t.after(api.close);
    await api.db.run("INSERT INTO users (id, email, password_hash, full_name, role) VALUES (50, NULL, NULL, 'ไม่มีอีเมล', 'buyer')");
    await api.db.run("INSERT INTO user_social_accounts (user_id, provider, provider_user_id, email_verified) VALUES (50, 'line', 'U1', 0)");
    await assert.rejects(api.db.run("INSERT INTO user_social_accounts (user_id, provider, provider_user_id, email_verified) VALUES (4, 'line', 'U1', 0)"));
});

test('password-less accounts: login, set password, close account, privacy', async t => {
    const api = await startApi(); t.after(api.close);
    const { db, call } = api;
    await db.run("INSERT INTO users (id, email, password_hash, full_name, role) VALUES (50, 'nopass@example.com', NULL, 'ไม่มีรหัส', 'buyer')");
    await db.run("INSERT INTO users (id, email, password_hash, full_name, role) VALUES (51, NULL, NULL, 'ไม่มีอีเมล', 'buyer')");
    await db.run("INSERT INTO user_social_accounts (user_id, provider, provider_user_id, email_verified) VALUES (51, 'line', 'mock:51', 0)");

    const login = await call('POST', '/auth/login', { email: 'nopass@example.com', password: 'anything' });
    assert.equal(login.code, 401, 'no password = same answer as a wrong password, not a crash');

    assert.equal((await call('GET', '/auth/me', undefined, 50)).user.has_password, false);
    assert.equal((await call('GET', '/auth/me', undefined, 4)).user.has_password, true);
    assert.equal((await call('GET', '/auth/me', undefined, 4)).user.password_hash, undefined, 'the hash never leaves the server');

    const setPw = await call('PUT', '/auth/password', { new_password: 'Secret123' }, 50);
    assert.equal(setPw.code, 200);
    assert.equal((await call('GET', '/auth/me', undefined, 50)).user.has_password, true);
    assert.equal((await call('POST', '/auth/login', { email: 'nopass@example.com', password: 'Secret123' })).code, 200);
    assert.equal((await call('PUT', '/auth/password', { new_password: 'Other1234' }, 50)).code, 400, 'once set, the current password is asked again');

    const before = await api.count('password_resets');
    assert.equal((await call('POST', '/auth/forgot-password/email', { email: '' })).code, 400);
    assert.equal(await api.count('password_resets'), before, 'an account without e-mail is never matched');

    const privacy = await call('GET', '/auth/privacy', undefined, 51);
    assert.ok(Array.isArray(privacy.data.social_accounts));
    assert.equal(privacy.data.social_accounts[0].provider, 'line');

    const wrong = await call('DELETE', '/auth/account', { confirm_text: 'ลบ' }, 51);
    assert.equal(wrong.code, 400);
    assert.match(wrong.message, /ลบบัญชี/);
    assert.equal((await call('DELETE', '/auth/account', { confirm_text: 'ลบบัญชี' }, 51)).code, 200);
    assert.equal(Number((await db.get('SELECT COUNT(*) AS n FROM user_social_accounts WHERE user_id = 51')).n), 0);
});

// Runs start -> (provider or mock page) -> callback -> exchange like a browser would, with its own cookie.
// Returns { exchange, location } where exchange is the /exchange answer.
async function socialFlow(api, provider, query = {}, { dropCookie } = {}) {
    const start = await fetch(`${api.base}/auth/social/${provider}/start`, { redirect: 'manual' });
    const refusedTo = start.headers.get('location') || '';
    if (start.status !== 302 || refusedTo.includes('#social-error=')) return { start: { code: start.status, location: refusedTo } };
    const cookie = (start.headers.get('set-cookie') || '').split(';')[0];
    const state = new URL(start.headers.get('location'), 'http://x').searchParams.get('state');
    const params = new URLSearchParams({ state, ...query });
    const back = await fetch(`${api.base}/auth/social/${provider}/callback?${params}`, { redirect: 'manual', headers: dropCookie ? {} : { cookie } });
    assert.equal(back.status, 302);
    const location = back.headers.get('location');
    assert.match(back.headers.get('set-cookie') || '', /tj_social_state=;/, 'the state cookie is cleared');
    const code = decodeURIComponent(location.split('=').slice(1).join('='));
    const done = cookiesOf(back).join('; ');                 // the result is tied to this browser
    const res = await fetch(`${api.base}/auth/social/exchange`, { method: 'POST', headers: { 'Content-Type': 'application/json', cookie: done }, body: JSON.stringify({ code }) });
    return { location, code, exchange: { code: res.status, ...await res.json() } };
}

test('social sign-in: new account, returning account, verified join, refusals', async t => {
    const social = require('../services/socialLogin');
    for (const k of ['GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET', 'FACEBOOK_APP_ID', 'FACEBOOK_APP_SECRET', 'LINE_CHANNEL_ID', 'LINE_CHANNEL_SECRET', 'SOCIAL_LOGIN_MOCK']) delete process.env[k];
    const api = await startApi(); t.after(api.close);
    const { db, call } = api;

    const providers = await call('GET', '/auth/social/providers');
    assert.deepEqual(providers.data.map(p => [p.provider, p.mode]), [['google', 'mock'], ['facebook', 'mock'], ['line', 'mock']]);

    // New member through mock LINE: ticket, then the confirm step
    const first = await socialFlow(api, 'line', { mock_name: 'คนใหม่', mock_email: 'new@example.com' });
    assert.match(first.location, /^\/login\.html#social=/);
    assert.equal(first.exchange.needs_signup, true);
    assert.equal(first.exchange.name, 'คนใหม่');
    assert.equal(first.exchange.provider_label, 'LINE');
    assert.equal(first.exchange.email, null, 'the confirm step shows only an e-mail the account will really get (mock: none)');
    assert.equal(first.exchange.mock, true);
    const noTerms = await call('POST', '/auth/social/complete', { ticket: first.exchange.ticket, full_name: 'คนใหม่', accept_terms: false });
    assert.equal(noTerms.code, 400);
    const done = await call('POST', '/auth/social/complete', { ticket: first.exchange.ticket, full_name: 'คนใหม่', accept_terms: true });
    assert.equal(done.code, 200);
    assert.ok(done.token);
    assert.equal(done.user.role, 'buyer');
    const created = await db.get('SELECT * FROM users WHERE id = ?', [done.user.id]);
    assert.equal(created.email, null, 'mock mode never claims an e-mail');
    assert.equal(created.password_hash, null);
    assert.equal((await call('POST', '/auth/social/complete', { ticket: first.exchange.ticket, full_name: 'x', accept_terms: true })).code, 400, 'ticket is used once');

    // Same mock account again = same member, straight in
    const again = await socialFlow(api, 'line', { mock_name: 'ชื่อเปลี่ยน', mock_email: 'new@example.com' });
    assert.equal(again.exchange.code, 200);
    assert.equal(again.exchange.user.id, done.user.id);
    assert.equal((await call('POST', '/auth/social/exchange', { code: again.code })).code, 400, 'result code is used once');

    // Mock with the e-mail of an existing member: refused, e-mail handed back to fill the form
    const taken = await socialFlow(api, 'google', { mock_name: 'ปลอม', mock_email: 'u4@example.com' });
    assert.equal(taken.exchange.code, 400);
    assert.match(taken.exchange.message, /มีบัญชีอยู่แล้ว/);
    assert.equal(taken.exchange.email, 'u4@example.com');

    // Live providers with a fake network
    Object.assign(process.env, { GOOGLE_CLIENT_ID: 'a', GOOGLE_CLIENT_SECRET: 'b', FACEBOOK_APP_ID: 'c', FACEBOOK_APP_SECRET: 'd' });
    let googleUser = { sub: 'g-4', email: 'u4@example.com', email_verified: true, name: 'ผู้ใช้สี่' };
    social.setFetch(async url => {
        const u = String(url).split('?')[0];
        const body = u.endsWith('/token') || u.endsWith('access_token') ? { access_token: 't' }
            : u.includes('googleapis') ? googleUser : { id: 'f-4', email: 'u4@example.com', name: 'เฟซ' };
        return { ok: true, status: 200, json: async () => body };
    });
    t.after(() => {
        social.setFetch(null);
        for (const k of ['GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET', 'FACEBOOK_APP_ID', 'FACEBOOK_APP_SECRET']) delete process.env[k];
    });

    const google = await socialFlow(api, 'google', { code: 'x' });
    assert.equal(google.exchange.code, 200, 'verified Google e-mail joins the existing member');
    assert.equal(google.exchange.user.id, 4);
    assert.ok(await db.get("SELECT id FROM notifications WHERE user_id = 4 AND type = 'account_security'"), 'the owner is told');
    assert.ok(await db.get("SELECT id FROM user_social_accounts WHERE user_id = 4 AND provider = 'google' AND last_used_at IS NOT NULL"));

    const facebook = await socialFlow(api, 'facebook', { code: 'x' });
    assert.equal(facebook.exchange.code, 400, 'Facebook e-mail is never treated as verified');
    assert.match(facebook.exchange.message, /มีบัญชีอยู่แล้ว/);

    googleUser = { sub: 'g-1', email: 'u1@example.com', email_verified: true, name: 'แอดมิน' };
    const admin = await socialFlow(api, 'google', { code: 'x' });
    assert.equal(admin.exchange.code, 400);
    assert.match(admin.exchange.message, /ผู้ดูแลระบบ/);

    // A seller whose store waits for approval gets the usual answer
    await db.run("INSERT INTO user_social_accounts (user_id, provider, provider_user_id, email_verified) VALUES (6, 'google', 'g-6', 1)");
    googleUser = { sub: 'g-6', email: 'u6@example.com', email_verified: true, name: 'ผู้ขายรอ' };
    const pending = await socialFlow(api, 'google', { code: 'x' });
    assert.equal(pending.exchange.code, 403);
    assert.equal(pending.exchange.token, undefined);

    // State without its cookie, cancel at the provider, unknown provider
    const noCookie = await socialFlow(api, 'google', { code: 'x' }, { dropCookie: true });
    assert.equal(noCookie.exchange.code, 400);
    const cancelled = await socialFlow(api, 'google', { error: 'access_denied' });
    assert.equal(cancelled.exchange.code, 400);
    assert.match(cancelled.exchange.message, /ยกเลิก/);
    assert.equal((await socialFlow(api, 'twitter')).start.location, '/login.html#social-error=provider');
    assert.equal((await call('POST', '/auth/social/exchange', { code: 'made-up' })).code, 400);
});

test('linked accounts: link from the profile, never steal, never lock yourself out', async t => {
    for (const k of ['GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET', 'FACEBOOK_APP_ID', 'FACEBOOK_APP_SECRET', 'LINE_CHANNEL_ID', 'LINE_CHANNEL_SECRET', 'SOCIAL_LOGIN_MOCK']) delete process.env[k];
    const api = await startApi(); t.after(api.close);
    const { db, call } = api;

    const before = await call('GET', '/auth/social/linked', undefined, 4);
    assert.equal(before.data.has_password, true);
    assert.deepEqual(before.data.providers.map(p => [p.provider, p.linked, p.can_link]), [['google', null, false], ['facebook', null, false], ['line', null, false]]);

    // A test account made with the mock LINE button links mock Google as well
    const signUp = async name => {
        const flow = await browserFlow(api, 'line', { mock_name: name });
        return (await call('POST', '/auth/social/complete', { ticket: flow.exchange.ticket, full_name: name, accept_terms: true })).user.id;
    };
    const m = await signUp('ทดลอง เอ็ม');
    const linked = await browserFlow(api, 'google', { mock_name: 'เอ็ม กูเกิล' }, { linkFor: m });
    assert.match(linked.location, /^\/profile\.html#social-link=/);
    assert.equal(linked.exchange.linked, true);
    assert.match(linked.exchange.message, /Google/);
    const after = await call('GET', '/auth/social/linked', undefined, m);
    assert.equal(after.data.providers[0].linked.display_name, 'เอ็ม กูเกิล');
    assert.ok(await db.get("SELECT id FROM notifications WHERE user_id = ? AND type = 'account_security'", [m]));
    assert.equal((await call('POST', '/auth/social/google/link', {}, m)).code, 409, 'one Google per member');

    // A link ticket is used once
    const n = await signUp('ทดลอง เอ็น');
    const linkRes = await fetch(`${api.base}/auth/social/facebook/link`, { method: 'POST', headers: { Authorization: `Bearer ${jwtFor(n)}` } });
    const linkUrl = api.base.replace(/\/api$/, '') + (await linkRes.json()).url;
    const jar = cookiesOf(linkRes).join('; ');
    assert.equal((await fetch(linkUrl, { redirect: 'manual', headers: { cookie: jar } })).status, 302);
    assert.equal((await fetch(linkUrl, { redirect: 'manual', headers: { cookie: jar } })).headers.get('location'), '/profile.html#social-error=link', 'a link ticket is used once');

    // Member n tries to link the Google account that member m already uses
    const stolen = await browserFlow(api, 'google', { mock_name: 'เอ็ม กูเกิล' }, { linkFor: n });
    assert.equal(stolen.exchange.code, 400);
    assert.match(stolen.exchange.message, /เชื่อมกับบัญชีตลาดใจอื่นอยู่แล้ว/);

    assert.equal((await call('POST', '/auth/social/google/link', {}, 1)).code, 403, 'admins sign in with a password only');
    assert.equal((await call('GET', '/auth/social/linked', undefined, 1)).code, 403);
    assert.equal((await call('POST', '/auth/social/twitter/link', {}, 4)).code, 404);

    // A member with no password and one linked account cannot remove it until a password is set
    await db.run("INSERT INTO users (id, email, password_hash, full_name, role) VALUES (60, 'sixty@example.com', NULL, 'ไลน์อย่างเดียว', 'buyer')");
    await db.run("INSERT INTO user_social_accounts (user_id, provider, provider_user_id, email_verified) VALUES (60, 'line', 'mock:60', 0)");
    const last = await call('DELETE', '/auth/social/linked/line', undefined, 60);
    assert.equal(last.code, 409);
    assert.match(last.message, /ตั้งรหัสผ่านก่อน/);
    const listed = (await call('GET', '/auth/social/linked', undefined, 60)).data.providers.find(p => p.provider === 'line').linked;
    assert.deepEqual([listed.can_unlink, /ตั้งรหัสผ่านก่อน/.test(listed.unlink_note)], [false, true]);
    assert.equal((await call('DELETE', '/auth/social/linked/google', undefined, 60)).code, 404);
    await call('PUT', '/auth/password', { new_password: 'Secret123' }, 60);
    assert.equal((await call('DELETE', '/auth/social/linked/line', undefined, 60)).code, 200);
    assert.equal(Number((await db.get('SELECT COUNT(*) AS n FROM user_social_accounts WHERE user_id = 60')).n), 0);
});

test('admin can edit a member who has no e-mail without inventing one', async t => {
    const api = await startApi(); t.after(api.close);
    const { db, call } = api;
    await db.run("INSERT INTO users (id, email, password_hash, full_name, role) VALUES (70, NULL, NULL, 'ไลน์ ไม่มีอีเมล', 'buyer')");
    const edit = await call('PUT', '/admin/users/70', { full_name: 'ชื่อใหม่', email: '', phone: '' }, 1);
    assert.equal(edit.code, 200);
    const row = await db.get('SELECT full_name, email FROM users WHERE id = 70');
    assert.deepEqual([row.full_name, row.email], ['ชื่อใหม่', null]);
    assert.equal((await call('PUT', '/admin/users/4', { full_name: 'User 4', email: '', phone: '' }, 1)).code, 400, 'an e-mail that exists cannot be erased here');
});

test('review: a malformed cookie cannot crash the server', async t => {
    for (const k of SOCIAL_KEYS) delete process.env[k];
    const api = await startApi(); t.after(api.close);
    const res = await fetch(`${api.base}/auth/social/google/callback?state=x`, { redirect: 'manual', headers: { cookie: 'tj_social_state=%' } });
    assert.equal(res.status, 302);
    assert.match(res.headers.get('location'), /^\/login\.html#social=/);
});

test('review: mock mode cannot be linked to a real account', async t => {
    for (const k of SOCIAL_KEYS) delete process.env[k];
    const api = await startApi(); t.after(api.close);
    const refused = await browserFlow(api, 'google', { mock_name: 'User 4' }, { linkFor: 4 });
    assert.equal(refused.link.code, 409, 'member 4 has a password: a typed mock name must never open that account');
    const list = await api.call('GET', '/auth/social/linked', undefined, 4);
    assert.equal(list.data.providers[0].can_link, false);
    // An account that was itself made with a mock button is already a shared test account: it may add another
    const born = await browserFlow(api, 'line', { mock_name: 'ทดลอง' });
    const made = await api.call('POST', '/auth/social/complete', { ticket: born.exchange.ticket, full_name: 'ทดลอง', accept_terms: true });
    const extra = await browserFlow(api, 'google', { mock_name: 'ทดลอง กูเกิล' }, { linkFor: made.user.id });
    assert.equal(extra.exchange.linked, true);
});

test('review: never lock yourself out (no e-mail = a password is no way in)', async t => {
    for (const k of SOCIAL_KEYS) delete process.env[k];
    const api = await startApi(); t.after(api.close);
    const { db, call } = api;
    await db.run("INSERT INTO users (id, email, password_hash, full_name, role) VALUES (80, NULL, NULL, 'ไม่มีอีเมล', 'buyer')");
    await db.run("INSERT INTO user_social_accounts (user_id, provider, provider_user_id, email_verified) VALUES (80, 'line', 'mock:80', 0)");
    const pwd = await call('PUT', '/auth/password', { new_password: 'Secret123' }, 80);
    assert.equal(pwd.code, 400, 'no e-mail: a password could never be used to sign in');
    await db.run("UPDATE users SET password_hash = 'x' WHERE id = 80");          // older rows may already have one
    const unlink = await call('DELETE', '/auth/social/linked/line', undefined, 80);
    assert.equal(unlink.code, 409);
    assert.match(unlink.message, /ทางเดียว/);
    // The profile list says so before anyone presses the button
    const only = (await call('GET', '/auth/social/linked', undefined, 80)).data.providers.find(p => p.provider === 'line').linked;
    assert.equal(only.can_unlink, false);
    assert.match(only.unlink_note, /ทางเข้าสู่ระบบทางเดียว/);
    await db.run("INSERT INTO user_social_accounts (user_id, provider, provider_user_id, email_verified) VALUES (80, 'google', 'mock:80g', 0)");
    const two = (await call('GET', '/auth/social/linked', undefined, 80)).data.providers.filter(p => p.linked).map(p => [p.provider, p.linked.can_unlink]);
    assert.deepEqual(two, [['google', true], ['line', true]]);

    // A link to a provider that is now live (old mock id) or turned off is no way in either
    await db.run("INSERT INTO users (id, email, password_hash, full_name, role) VALUES (81, NULL, NULL, 'สองทาง', 'buyer')");
    await db.run("INSERT INTO user_social_accounts (user_id, provider, provider_user_id, email_verified) VALUES (81, 'line', 'mock:81', 0), (81, 'google', 'G81', 1)");
    process.env.SOCIAL_LOGIN_MOCK = 'false';                       // LINE has no keys: now off
    t.after(() => delete process.env.SOCIAL_LOGIN_MOCK);
    process.env.GOOGLE_CLIENT_ID = 'id'; process.env.GOOGLE_CLIENT_SECRET = 's';
    t.after(() => { delete process.env.GOOGLE_CLIENT_ID; delete process.env.GOOGLE_CLIENT_SECRET; });
    assert.equal((await call('DELETE', '/auth/social/linked/google', undefined, 81)).code, 409, 'the LINE link left over cannot be used');
});

test('review: the one-time code and the link only work in the browser that started them', async t => {
    for (const k of SOCIAL_KEYS) delete process.env[k];
    const api = await startApi(); t.after(api.close);
    const other = await browserFlow(api, 'line', { mock_name: 'คนอื่น' }, { skipCookie: 'tj_social_done' });
    assert.equal(other.exchange.code, 400, 'a code opened in another browser');
    const ok = await browserFlow(api, 'line', { mock_name: 'คนอื่น' });
    assert.equal(ok.exchange.needs_signup, true);
    const made = await api.call('POST', '/auth/social/complete', { ticket: ok.exchange.ticket, full_name: 'คนอื่น', accept_terms: true });
    const link = await browserFlow(api, 'google', { mock_name: 'ลิงก์' }, { linkFor: made.user.id, skipCookie: 'tj_social_link' });
    assert.equal(link.start && link.start.location, '/profile.html#social-error=link', 'a link sent to someone else does not start');
});

test('minor: a bad start link goes back to a page, never raw JSON', async t => {
    for (const k of SOCIAL_KEYS) delete process.env[k];
    const api = await startApi(); t.after(api.close);
    const unknown = await fetch(`${api.base}/auth/social/twitter/start`, { redirect: 'manual' });
    assert.equal(unknown.status, 302);
    assert.equal(unknown.headers.get('location'), '/login.html#social-error=provider');
    const stale = await fetch(`${api.base}/auth/social/google/start?link=nope`, { redirect: 'manual' });
    assert.equal(stale.status, 302);
    assert.equal(stale.headers.get('location'), '/profile.html#social-error=link');
});

test('minor: the admin e-mail typed on the mock page gets the same answer as any other', async t => {
    for (const k of SOCIAL_KEYS) delete process.env[k];
    const api = await startApi(); t.after(api.close);
    const admin = await browserFlow(api, 'google', { mock_name: 'ลอง', mock_email: 'u1@example.com' });
    const buyer = await browserFlow(api, 'google', { mock_name: 'ลอง', mock_email: 'u4@example.com' });
    assert.equal(admin.exchange.message, buyer.exchange.message);
    assert.equal(admin.exchange.email, 'u1@example.com');
});

test('minor: two unlinks at the same moment never remove both ways in', async t => {
    for (const k of SOCIAL_KEYS) delete process.env[k];
    const api = await startApi(); t.after(api.close);
    const { db, call } = api;
    await db.run("INSERT INTO users (id, email, password_hash, full_name, role) VALUES (90, NULL, NULL, 'สองปุ่ม', 'buyer')");
    await db.run("INSERT INTO user_social_accounts (user_id, provider, provider_user_id, email_verified) VALUES (90, 'line', 'mock:90', 0), (90, 'google', 'mock:90g', 0)");
    const both = await Promise.all([call('DELETE', '/auth/social/linked/line', undefined, 90), call('DELETE', '/auth/social/linked/google', undefined, 90)]);
    assert.deepEqual(both.map(r => r.code).sort(), [200, 409]);
    assert.equal(Number((await db.get('SELECT COUNT(*) AS n FROM user_social_accounts WHERE user_id = 90')).n), 1);
});
