// sell.html: explains both ways to open a store, and its sign-up buttons follow the signed-in account
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const page = f => fs.readFileSync(path.join(__dirname, '../public', f), 'utf8');
const steps = () => [...page('sell.html').matchAll(/<li class="sell-step">([\s\S]*?)<\/li>/g)].map(m => m[1]);

test('the steps cover both ways to open a store', () => {
    const [account, docs, wait, sell] = steps();
    assert.equal(steps().length, 4);
    assert.match(account, /ยังไม่มีบัญชี/);
    assert.match(account, /ชื่อ-นามสกุล อีเมล รหัสผ่าน และชื่อร้าน/);
    assert.match(account, /มีบัญชีผู้ซื้ออยู่แล้ว/);
    assert.match(account, /Google, Facebook หรือ LINE/);
    assert.match(docs, /บัตรประจำตัวคนพิการ/);
    assert.match(wait, /ยังเข้าสู่ระบบไม่ได้/);
    assert.match(wait, /ยังซื้อสินค้าได้ตามปกติ/);
    assert.match(sell, /บัญชีที่ใช้สมัคร/);
    assert.doesNotMatch(sell, /อีเมลและรหัสผ่าน/);
});

test('the questions say how to use a Google, Facebook or LINE account', () => {
    assert.match(page('sell.html'), /<summary>สมัครด้วย Google, Facebook หรือ LINE ได้ไหม/);
});

test('footers that offer seller sign-up also link to the guide', () => {
    for (const f of ['index.html', 'sell.html', 'products.html', 'stores.html']) {
        const footer = page(f).slice(page(f).indexOf('<footer'));
        assert.match(footer, /href="\/sell\.html"[^>]*>วิธีเปิดร้านกับตลาดใจ</, f);
    }
});

// ---------- Sign-up buttons (js/sell.js) ----------
const source = page('js/sell.js');
const SIGNUP = '/login.html?tab=register&role=seller';
const LOGIN = '/login.html?redirect=%2Fsell.html';
const buyer = application => ({ id: 9, role: 'buyer', store_application: application });

// `local` = the user saved in the browser; `me` stands in for Auth.checkCurrentUser (null = could not load)
function setup({ local = null, token = !!local, me = async session => session.user } = {}) {
    const session = { user: local };
    const calls = [];
    const links = [1, 2].map(() => ({ textContent: 'สมัครเปิดร้าน', href: SIGNUP }));
    const status = { textContent: '' };
    const login = { hidden: false }, words = { hidden: true };
    const Auth = {
        isLoggedIn: () => token && !!session.user,
        getUser: () => session.user,
        checkCurrentUser: () => { calls.push('me'); return me(session); }
    };
    const document = {
        getElementById: id => (id === 'sell-application-status' ? status : null),
        querySelectorAll: selector => (selector === '[data-sell-signup]' ? links : selector === '[data-sell-login]' ? [login] : selector === '[data-sell-signed-in]' ? [words] : [])
    };
    vm.runInNewContext(source, { document, window: { Auth }, Auth });
    return { links, status, calls, step1: () => [login, words].map(e => !e.hidden), settle: () => new Promise(resolve => setImmediate(resolve)) };
}
const shows = (s, text, href, note = '') => {
    assert.deepEqual(s.links.map(l => [l.textContent, l.href]), [[text, href], [text, href]]);
    assert.equal(s.status.textContent, note);
};

test('the server is asked about every signed-in account, and not for a visitor', async () => {
    for (const [local, text, href, asked] of [
        [null, 'สมัครเปิดร้าน', SIGNUP, 0],
        [{ id: 1, role: 'admin' }, 'สมัครเปิดร้าน', SIGNUP, 1],
        [{ id: 2, role: 'seller' }, 'ไปที่แดชบอร์ดร้านค้า', '/seller-dashboard.html', 1]
    ]) {
        const s = setup({ local });
        await s.settle();
        shows(s, text, href);
        assert.equal(s.calls.length, asked);
    }
});

test('a buyer without an application opens a store with this account', async () => {
    const s = setup({ local: buyer(), me: async () => buyer(null) });
    await s.settle();
    shows(s, 'เปิดร้านด้วยบัญชีนี้', SIGNUP);
});

test('a waiting application shows its status instead of the form', async () => {
    const s = setup({ local: buyer(), me: async () => buyer({ status: 'pending', store_name: 'ร้าน <b>ไผ่</b>' }) });
    await s.settle();
    shows(s, 'ดูสถานะคำขอในหน้าโปรไฟล์', '/profile.html', 'คำขอเปิดร้าน "ร้าน <b>ไผ่</b>" กำลังรอผู้ดูแลตรวจสอบ ระหว่างนี้ยังซื้อสินค้าได้ตามปกติ');
});

test('a refused application shows the reason, and no loose colon without one', async () => {
    for (const [reason, note] of [['เอกสารไม่ชัดเจน', 'คำขอเปิดร้านไม่ผ่านการอนุมัติ: เอกสารไม่ชัดเจน'], [null, 'คำขอเปิดร้านไม่ผ่านการอนุมัติ']]) {
        const s = setup({ local: buyer(), me: async () => buyer({ status: 'rejected', store_name: 'x', rejection_reason: reason }) });
        await s.settle();
        shows(s, 'แก้ไขและส่งคำขออีกครั้ง', SIGNUP, note);
    }
});

test('a store approved since the last visit leads to the dashboard', async () => {
    const s = setup({ local: buyer(), me: async () => ({ id: 9, role: 'seller' }) });
    await s.settle();
    shows(s, 'ไปที่แดชบอร์ดร้านค้า', '/seller-dashboard.html');
});

test('before the answer, and when it fails, an old saved status is not shown', async () => {
    const s = setup({ local: buyer({ status: 'pending', store_name: 'เก่า' }), me: async () => null });
    shows(s, 'เปิดร้านด้วยบัญชีนี้', SIGNUP);
    await s.settle();
    shows(s, 'เปิดร้านด้วยบัญชีนี้', SIGNUP);
});

test('an expired session goes back to the visitor button', async () => {
    const s = setup({ local: buyer(), me: async session => { session.user = null; return null; } });
    shows(s, 'เปิดร้านด้วยบัญชีนี้', SIGNUP);
    await s.settle();
    shows(s, 'สมัครเปิดร้าน', SIGNUP);
});

test('a seller whose session has ended gets the visitor button, but keeps the dashboard when the server cannot be reached', async () => {
    const seller = { id: 2, role: 'seller' };
    const ended = setup({ local: seller, me: async session => { session.user = null; return null; } });
    await ended.settle();
    shows(ended, 'สมัครเปิดร้าน', SIGNUP);
    const offline = setup({ local: seller, me: async () => null });
    await offline.settle();
    shows(offline, 'ไปที่แดชบอร์ดร้านค้า', '/seller-dashboard.html');
});

test('step 1 links to the sign-in page and back, and is plain words for a person who is signed in', async () => {
    assert.match(steps()[0], new RegExp(`<a href="${LOGIN.replace('?', '\\?')}" data-sell-login>เข้าสู่ระบบ</a><span data-sell-signed-in hidden>เข้าสู่ระบบ</span>`));
    const visitor = setup();
    await visitor.settle();
    assert.deepEqual(visitor.step1(), [true, false]);
    const signedIn = setup({ local: buyer(), me: async () => buyer(null) });
    assert.deepEqual(signedIn.step1(), [false, true]);
    await signedIn.settle();
    assert.deepEqual(signedIn.step1(), [false, true]);
    const ended = setup({ local: buyer(), me: async session => { session.user = null; return null; } });
    await ended.settle();
    assert.deepEqual(ended.step1(), [true, false]);
});

test('a saved user without a sign-in token is a visitor', async () => {
    for (const local of [buyer(), { id: 2, role: 'seller' }]) {
        const s = setup({ local, token: false });
        await s.settle();
        shows(s, 'สมัครเปิดร้าน', SIGNUP);
        assert.equal(s.calls.length, 0);
    }
});

test('the status place is announced and stays in the page', () => {
    assert.match(page('sell.html'), /<div[^>]*id="sell-application-status"[^>]*role="status"[^>]*><\/div>/);
    assert.doesNotMatch(page('sell.html'), /id="sell-application-status"[^>]*hidden/);
});
