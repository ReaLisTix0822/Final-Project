// A sign-in token the server refuses (password reset elsewhere, expired, closed account) signs the browser out.
// Runs the real js/api.js and js/auth.js against the real routes, so a new refusal message cannot be missed.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const jwt = require('jsonwebtoken');
const { startApi } = require('./helpers/api');
const { JWT_SECRET, authenticate, optionalUserId } = require('../middleware/auth');

const source = ['api.js', 'auth.js'].map(f => fs.readFileSync(path.join(__dirname, '../public/js', f), 'utf8')).join('\n');
const hour = 3600, now = () => Math.floor(Date.now() / 1000);
const signedIn = (id, iat = now()) => jwt.sign({ id, iat, exp: now() + hour }, JWT_SECRET);

// A browser that already has a saved session; `answer` replaces the network when given
function browser(base, token, role = 'buyer', answer, pathname = '/') {
    const saved = new Map([['token', token], ['user', JSON.stringify({ id: 0, role })], ['store', '{}'], ['taladjai_favorites', '[1]'], ['marketplace_cart', '[2]']]);
    const localStorage = { getItem: k => saved.get(k) ?? null, setItem: (k, v) => saved.set(k, String(v)), removeItem: k => saved.delete(k) };
    const document = { readyState: 'loading', addEventListener() {}, dispatchEvent() {}, getElementById: () => null, querySelector: () => null, querySelectorAll: () => [] };
    const toasts = [], alerts = [];
    const window = { location: { pathname, search: '', hash: '' }, showToast: message => toasts.push(message) };
    const quiet = { log() {}, warn() {}, error() {} };
    vm.runInNewContext(source, {
        window, document, localStorage, sessionStorage: localStorage, console: quiet, URLSearchParams, FormData, setTimeout, setInterval() {}, alert: message => alerts.push(message),
        CustomEvent: class {}, fetch: answer || ((url, options) => fetch(base.replace(/\/api$/, '') + url, options))
    });
    return { saved, toasts, alerts, document, window, Auth: window.Auth, API: window.API };
}

test('a refused sign-in token signs the browser out, whatever the reason', async t => {
    const api = await startApi();
    t.after(() => api.close());
    await api.db.run("INSERT INTO password_resets (user_id, status, used_at) VALUES (4, 'used', CURRENT_TIMESTAMP)");
    await api.db.run('UPDATE users SET deleted_at = CURRENT_TIMESTAMP WHERE id = 5');
    for (const [why, token] of [
        ['password reset on another device', signedIn(4, now() - hour)],
        ['closed account', signedIn(5)],
        ['expired', jwt.sign({ id: 2, iat: now() - 2 * hour, exp: now() - hour }, JWT_SECRET)],
        ['not a token', 'nonsense']
    ]) {
        const { Auth, saved } = browser(api.base, token);
        assert.equal(await Auth.checkCurrentUser(), null, why);
        assert.equal(Auth.isLoggedIn(), false, why);
        assert.deepEqual([...saved.keys()], ['marketplace_cart'], `${why}: only the cart is kept`);
    }
    const again = browser(api.base, signedIn(4, now() + 1));
    assert.equal((await again.Auth.checkCurrentUser()).id, 4, 'signing in after the reset works');
    assert.equal(again.Auth.isLoggedIn(), true);
});

test('a problem that is not about the token keeps the browser signed in', async t => {
    const api = await startApi();
    t.after(() => api.close());
    const json = (status, body) => async () => ({ ok: status < 400, status, json: async () => body });
    for (const [why, answer] of [
        ['server error', json(500, { success: false, message: 'ผิดพลาด 401' })],
        ['proxy error page', async () => ({ ok: false, status: 502, json: async () => { throw new Error('not JSON'); } })],
        ['no internet', async () => { throw new Error('offline'); }]
    ]) {
        const { Auth } = browser(api.base, signedIn(4), 'buyer', answer);
        assert.equal(await Auth.checkCurrentUser(), null, why);
        assert.equal(Auth.isLoggedIn(), true, why);
    }
    const waiting = browser(api.base, signedIn(6), 'seller');   // store not approved: refused with 403, not 401
    await waiting.Auth.checkCurrentUser();
    assert.equal(waiting.Auth.isLoggedIn(), true);
});

test('a refused request carries its HTTP status', async t => {
    const api = await startApi();
    t.after(() => api.close());
    await assert.rejects(browser(api.base, 'nonsense').API.get('/auth/me'), { status: 401, message: 'เซสชันหมดอายุแล้ว กรุณาเข้าสู่ระบบอีกครั้ง' });
    await assert.rejects(browser(api.base, 'x', 'buyer', async () => ({ ok: false, status: 502, json: async () => null })).API.get('/auth/me'), { status: 502, isConnection: true });
});

const CHANGED = 'รหัสผ่านถูกเปลี่ยนแล้ว กรุณาเข้าสู่ระบบอีกครั้ง';

test('changing the password signs every other device out, not the one that changed it', async t => {
    const api = await startApi();
    t.after(() => api.close());
    const send = async (method, url, body, token) => {
        const res = await fetch(api.base + url, { method, headers: { 'Content-Type': 'application/json', ...(token && { Authorization: `Bearer ${token}` }) }, body: body && JSON.stringify(body) });
        return { code: res.status, ...await res.json() };
    };
    const login = password => send('POST', '/auth/login', { email: 'u4@example.com', password });
    const guestId = token => optionalUserId({ headers: { authorization: `Bearer ${token}` } });
    await api.db.run('UPDATE users SET password_hash = ? WHERE id = 4', [require('bcryptjs').hashSync('Old12345', 4)]);
    const other = (await login('Old12345')).token, mine = (await login('Old12345')).token, before = signedIn(4);   // before = a token from before this feature

    const wrong = await send('PUT', '/auth/password', { current_password: 'nope', new_password: 'New12345' }, mine);
    assert.deepEqual([wrong.code, wrong.token], [400, undefined]);
    const short = await send('PUT', '/auth/password', { current_password: 'Old12345', new_password: 'New1234' }, mine);
    assert.deepEqual([short.code, /8 ตัวอักษร/.test(short.message)], [400, true], 'as long as at sign-up');
    assert.equal((await send('GET', '/auth/me', null, other)).code, 200, 'a failed change signs nobody out');

    const changed = await send('PUT', '/auth/password', { current_password: 'Old12345', new_password: 'New12345' }, mine);
    assert.equal(changed.code, 200);
    for (const [who, token] of [['another device', other], ['the replaced token', mine], ['an older token', before]]) {
        const me = await send('GET', '/auth/me', null, token);
        assert.deepEqual([me.code, me.message], [401, CHANGED], who);
        assert.equal(await guestId(token), null, `${who}: only a guest in the chat and other open pages`);
    }
    const me = await send('GET', '/auth/me', null, changed.token);
    assert.deepEqual([me.code, me.user.id, me.user.session_version], [200, 4, undefined]);
    assert.equal(await guestId(changed.token), 4);
    assert.equal((await send('GET', '/auth/me', null, signedIn(5))).code, 200, 'other members stay signed in');

    const again = await login('New12345');
    assert.equal((await send('GET', '/auth/me', null, again.token)).code, 200, 'signing in with the new password works');
    assert.equal((await login('Old12345')).code, 401);
});

test('setting the first password of a Google / Facebook / LINE account signs nobody out', async t => {
    const api = await startApi();
    t.after(() => api.close());
    await api.db.run('UPDATE users SET password_hash = NULL WHERE id = 5');
    assert.equal((await api.call('PUT', '/auth/password', { new_password: 'First123' }, 5)).code, 200);
    assert.equal((await api.call('GET', '/auth/me', undefined, 5)).code, 200);
});

test('open pages treat a token from before a password reset or of a closed account as a guest', async t => {
    const api = await startApi();
    t.after(() => api.close());
    const guestId = token => optionalUserId({ headers: { authorization: `Bearer ${token}` } });
    await api.db.run("INSERT INTO password_resets (user_id, status, used_at) VALUES (4, 'used', CURRENT_TIMESTAMP)");
    await api.db.run('UPDATE users SET deleted_at = CURRENT_TIMESTAMP WHERE id = 5');
    assert.deepEqual([await guestId(signedIn(4, now() - hour)), await guestId(signedIn(5)), await guestId('nonsense'), await optionalUserId({ headers: {} })], [null, null, null, null]);
    assert.equal(await guestId(signedIn(2)), 2);
});

test('a database failure is not reported as an expired session', async t => {
    const api = await startApi();
    t.after(() => api.close());
    const get = api.db.get;
    api.db.get = async () => { throw new Error('database is down'); };
    t.after(() => { api.db.get = get; });
    const error = await new Promise(resolve => authenticate({ headers: { authorization: `Bearer ${signedIn(4)}` } },
        { status: code => ({ json: () => resolve(`answered ${code}`) }) }, resolve));
    assert.equal(error?.message, 'database is down');
});

test('the person is told why: on the page, or on the sign-in page when the page needs an account', async t => {
    const api = await startApi();
    t.after(() => api.close());
    await api.db.run('UPDATE users SET session_version = 1 WHERE id = 4');
    const shop = browser(api.base, signedIn(4), 'buyer', undefined, '/products.html');
    await Promise.all([shop.Auth.checkCurrentUser(), shop.Auth.checkCurrentUser()]);
    assert.deepEqual([shop.toasts, shop.window.location.href], [[CHANGED], undefined], 'said once');
    for (const page of ['/profile.html', '/seller-dashboard.html', '/admin-users.html', '/messages.html', '/favorites.html', '/shipping.html', '/payment.html', '/product-add.html']) {
        const { Auth, window, saved, toasts } = browser(api.base, signedIn(4), 'buyer', undefined, page);
        await Auth.checkCurrentUser();
        assert.deepEqual([window.location.href, saved.get('login_notice'), toasts], [`/login.html?redirect=${encodeURIComponent(page)}`, CHANGED, []], page);
    }
});

test('a late refusal of the old token does not end the session that replaced it', async () => {
    const page = browser('', 'old', 'buyer', async () => { page.API.setToken('new'); return { ok: false, status: 401, json: async () => ({ message: CHANGED }) }; });
    await page.Auth.checkCurrentUser();
    assert.deepEqual([page.saved.get('token'), page.Auth.isLoggedIn(), page.toasts], ['new', true, []]);
});

test('a page for one role asks the server before it turns anyone away', async t => {
    const api = await startApi();
    t.after(() => api.close());
    const ONLY = 'หน้านี้สำหรับบัญชีผู้ขายเท่านั้น';
    await api.db.run('UPDATE users SET session_version = 1 WHERE id = 5');
    const visit = async (...args) => { const page = browser(api.base, ...args, undefined, '/seller-dashboard.html'); page.user = await page.Auth.requireRole(['seller', 'admin'], ONLY); return page; };

    const refused = await visit(signedIn(5), 'buyer');
    assert.deepEqual([refused.user, refused.alerts, refused.window.location.href, refused.saved.get('login_notice')], [null, [], '/login.html?redirect=%2Fseller-dashboard.html', CHANGED]);
    const buyer = await visit(signedIn(4), 'buyer');
    assert.deepEqual([buyer.user, buyer.alerts, buyer.window.location.href, buyer.Auth.isLoggedIn()], [null, [ONLY], '/index.html', true]);
    const approved = await visit(signedIn(2), 'buyer');   // still saved as a buyer, the server says seller
    assert.deepEqual([approved.user?.role, approved.alerts, approved.window.location.href], ['seller', [], undefined]);
    const seller = await visit(signedIn(2), 'seller');
    assert.deepEqual([seller.user?.role, seller.alerts, seller.window.location.href], ['seller', [], undefined]);
    const guest = await visit('', 'buyer');
    assert.deepEqual([guest.user, guest.alerts, guest.window.location.href, guest.saved.has('login_notice')], [null, [], '/login.html?redirect=%2Fseller-dashboard.html', false]);
});

test('on the sign-in page the reason is written on the page, not in a message that goes away', async t => {
    const api = await startApi();
    t.after(() => api.close());
    await api.db.run('UPDATE users SET session_version = 1 WHERE id = 4');
    const page = browser(api.base, signedIn(4), 'buyer', undefined, '/login.html'), notice = { textContent: '' };
    page.document.getElementById = id => id === 'login-notice' ? notice : null;
    await page.Auth.checkCurrentUser();
    assert.deepEqual([notice.textContent, page.toasts, page.window.location.href], [CHANGED, [], undefined]);
});
