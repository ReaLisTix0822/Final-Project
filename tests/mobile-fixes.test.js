// Faults found in the phone review (2026-12-29): the ☰ menu, the order steps, the error summary and the chat suggestions
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const read = f => fs.readFileSync(path.join(__dirname, '../public/js', f), 'utf8');
// A stand-in element: remembers its classes, attributes and listeners, and gives the same child for the same selector
function node(name = '') {
    const classes = new Set(), listeners = {}, children = {}, attributes = {};
    return {
        name, style: { setProperty() {} }, dataset: {}, innerHTML: '', textContent: '', calls: [],
        classList: { add: c => classes.add(c), remove: c => classes.delete(c), contains: c => classes.has(c), toggle(c, on = !classes.has(c)) { on ? classes.add(c) : classes.delete(c); } },
        setAttribute(k, v) { attributes[k] = v; }, getAttribute: k => attributes[k] ?? null, removeAttribute(k) { delete attributes[k]; },
        addEventListener(type, f) { (listeners[type] ||= []).push(f); },
        emit(type, event) { (listeners[type] || []).forEach(f => f(event)); },
        querySelector(s) { return children[s] ||= node(s); }, querySelectorAll: () => [],
        before() {}, after() {}, append() {}, appendChild() {}, contains: () => false,
        getBoundingClientRect: () => ({ bottom: 0 }),
        focus() { this.calls.push('focus'); }, scrollIntoView(o) { this.calls.push(['scrollIntoView', o]); }
    };
}
function load(files, extra = {}) {
    const ids = {}, document = Object.assign(node('document'), { body: node('body'), documentElement: node('html'), readyState: 'loading', createElement: node, getElementById: id => ids[id] ||= node(id) });
    const window = { addEventListener() {}, matchMedia: () => ({ matches: true, addEventListener() {} }), location: { search: '', pathname: '/' } };
    const context = vm.createContext({ document, window, location: window.location, console, setTimeout, URL, URLSearchParams, HTMLElement: class {}, navigator: {}, sessionStorage: { getItem: () => null, setItem() {} }, localStorage: { getItem: () => null, setItem() {} }, ...extra });
    vm.runInContext(files.map(read).join('\n'), context);
    return { document, context, run: code => vm.runInContext(code, context) };
}

test('tapping the icon inside the ☰ button opens the menu, and tapping outside closes it', () => {
    const { document, run } = load(['main.js']);
    const header = document.querySelector('.site-header--search'), inner = header.querySelector('.header-inner');
    inner.querySelector = (find => s => s === '.site-drawer' ? null : find(s))(inner.querySelector);
    const made = [];
    document.createElement = tag => { const el = node(tag); made.push(el); return el; };
    run('initMobileHeader()');
    const button = made.find(el => el.className === 'mobile-header-tools').querySelector('.mobile-menu-toggle');
    const icon = node('path');                         // taken out of the page as soon as the menu opens
    const tap = pathOfTap => { const event = { target: pathOfTap[0], composedPath: () => pathOfTap }; if (pathOfTap.includes(button)) button.emit('click', event); document.emit('click', event); };

    tap([icon, button, inner, header, document.body]);
    assert.equal(button.getAttribute('aria-expanded'), 'true');
    tap([document.body]);
    assert.equal(button.getAttribute('aria-expanded'), 'false');
});

test('the first order step says "paid" only when the order is paid', () => {
    const { run } = load(['profile.js']);
    const title = (status, method) => run(`getOrderFirstStepTitle('${status}', '${method}')`);
    assert.equal(title('pending', 'promptpay'), 'รอชำระเงิน');
    assert.equal(title('paid', 'promptpay'), 'ชำระเงินแล้ว');
    assert.equal(title('shipped', 'credit_card'), 'ชำระเงินแล้ว');
    assert.equal(title('paid', 'cod'), 'สั่งซื้อแล้ว');
    assert.match(read('profile.js'), /class="step-title">\$\{getOrderFirstStepTitle\(o\.status, o\.payment_method\)\}</);
});

test('the error summary takes focus and is scrolled into view', () => {
    const { document, context, run } = load(['form-errors.js']);
    context.window.innerHeight = 600;
    document.getElementById('sum').offsetHeight = 160;
    document.getElementById('tall').offsetHeight = 900;
    run(`['sum', 'tall'].forEach(id => FormErrors.showSummary(id, [{ field: null, message: 'x' }]))`);
    assert.equal(document.getElementById('tall').calls[1][1].block, 'start');   // the heading, not the last line
    const { hidden, calls } = document.getElementById('sum');
    assert.equal(hidden, false);
    assert.equal(calls[0], 'focus');
    assert.equal(calls[1]?.[0], 'scrollIntoView');
    assert.equal(calls[1][1].block, 'nearest');        // a summary that is already on screen does not move the page
});

test('the chat is marked as started by the first message from the person, not by the welcome text', () => {
    const { document, run } = load(['chatbot.js'], { TJFormat: {} });
    const box = document.getElementById('chatbot-widget-container');
    run(`ChatbotWidget.appendMessage('assistant', 'สวัสดี', [], '', null, false)`);
    assert.equal(box.classList.contains('has-conversation'), false);
    run(`ChatbotWidget.appendMessage('user', 'สวัสดี', [], '', null, false)`);
    assert.equal(box.classList.contains('has-conversation'), true);
});

test('"เมนูผู้ดูแล" opens and closes the admin menu, and Esc closes it and gives the focus back', () => {
    const { run, context } = load(['dashboard-shell.js']);
    const sidebar = context.sidebar = node('sidebar'), toggle = sidebar.querySelector('.admin-menu-toggle');
    toggle.setAttribute('aria-expanded', 'false');
    toggle.offsetWidth = 100;
    run('DashShell.initMenuToggle(sidebar)');
    toggle.emit('click', {});
    assert.equal(toggle.getAttribute('aria-expanded'), 'true');
    sidebar.emit('keydown', { key: 'Escape' });
    assert.equal(toggle.getAttribute('aria-expanded'), 'false');
    assert.deepEqual(toggle.calls, ['focus']);
    toggle.emit('click', {});
    toggle.emit('click', {});
    assert.equal(toggle.getAttribute('aria-expanded'), 'false');
});

test('every admin page with a sidebar has the menu button and the accessibility button', () => {
    const dir = path.join(__dirname, '../public');
    const pages = fs.readdirSync(dir).filter(f => /^admin-.*\.html$/.test(f)).map(f => [f, fs.readFileSync(path.join(dir, f), 'utf8')]).filter(([, html]) => html.includes('class="admin-sidebar"'));
    assert.ok(pages.length >= 12);
    for (const [f, html] of pages) {
        assert.match(html, /class="admin-menu-toggle" aria-expanded="false" aria-controls="admin-menu"/, f);
        assert.match(html, /<nav id="admin-menu"/, f);
        assert.equal(html.split('data-a11y-open').length - 1, 1, f);
    }
});

test('reading down hides the chat button on phones, and it is back on the way up and at the end of the page', () => {
    const { document, context, run } = load(['chatbot.js'], { TJFormat: {} });
    const { window } = context, scroll = {};
    window.addEventListener = (type, f) => { scroll[type] = f; };
    Object.assign(window, { scrollY: 0, innerHeight: 600 });
    document.documentElement.scrollHeight = 3000;
    run('ChatbotWidget.bindEvents()');
    const box = document.getElementById('chatbot-widget-container');
    const at = y => { window.scrollY = y; scroll.scroll(); return box.classList.contains('is-tucked'); };
    assert.deepEqual([at(40), at(500), at(400), at(900), at(2400)], [false, true, false, true, false]);
});

test('closing the chat with ✕ gives the focus back to the chat button', () => {
    const { document, run } = load(['chatbot.js'], { TJFormat: {} });
    run('ChatbotWidget.bindEvents(); ChatbotWidget.close = () => {}');
    document.getElementById('chatbot-close-btn').emit('click', {});
    assert.ok(document.getElementById('chatbot-trigger-btn').calls.includes('focus'));
});

test('a new password needs 8 letters in the change-password forms, as at sign-up', () => {
    const { run } = load(['form-errors.js']);
    const message = value => run(`(() => { let found; FormErrors.validate = (id, rules) => { found = rules[1].check('${value}'); }; FormErrors.checkPasswordChange('s', {}, { value: '${value}' }, {}); return found; })()`);
    assert.match(message('Abc1234'), /อย่างน้อย 8 ตัวอักษร/);
    assert.equal(message('Abc12345'), '');
    for (const f of ['profile.html', 'admin-profile.html', 'seller-dashboard.html']) {
        const html = fs.readFileSync(path.join(__dirname, '../public', f), 'utf8');
        assert.doesNotMatch(html, /minlength="6"|6 ตัวอักษร/, f);
    }
});

const publicDir = path.join(__dirname, '../public');
const pagesOf = pattern => fs.readdirSync(publicDir).filter(f => pattern.test(f)).map(f => [f, fs.readFileSync(path.join(publicDir, f), 'utf8')]);

test('a button with its own aria-label is spoken with the words that are written on it', () => {
    // "ลบ" on the button, "ลบ <ชื่อ>" as the name: voice control finds it by the word a person sees. A space ends the word.
    const wrong = [];
    for (const f of fs.readdirSync(path.join(publicDir, 'js')).filter(f => f.endsWith('.js'))) {
        for (const [, label, text] of read(f).matchAll(/<(?:button|a)\b[^<]*?\saria-label="([^"]*)"[^<>]*>([^<]+)<\/(?:button|a)>/g)) {
            const words = text.replace(/&\w+;/g, '').trim().replace(/^[^\p{L}\p{N}$]+/u, '');   // ✎, ✕ and &lt; are not words, nor is the one-letter size sample "ก"
            if (words.length > 1 && !`${label} `.replace(/:/g, '').includes(`${words} `.replace(/:/g, ''))) wrong.push(`${f}: "${words}" / "${label}"`);
        }
    }
    assert.deepEqual(wrong, []);
});

test('the chat button and the account buttons are spoken with the words that are written on them', () => {
    const { document, run } = load(['chatbot.js'], { TJFormat: {} });
    assert.match(read('chatbot.js'), /aria-label="เปิดผู้ช่วย น้องใจดี AI Gemini"/);
    for (const open of [true, false]) {
        run(`ChatbotWidget.setTriggerState(${open})`);
        assert.equal(document.getElementById('chatbot-trigger-btn').getAttribute('aria-label'), `${open ? 'ปิด' : 'เปิด'}ผู้ช่วย น้องใจดี AI Gemini`);
    }
    let found = 0;
    for (const [f, html] of pagesOf(/^(admin|seller)-.*\.html$/)) {
        for (const [tag] of html.matchAll(/<(a|button)[^>]*class="(?:admin-topbar-account|dash-user-profile)"[^]*?<\/\1>/g)) {
            found++;
            assert.doesNotMatch(tag, /aria-label/, f);
            assert.match(tag, /sr-only/, f);
        }
    }
    assert.ok(found >= 13, String(found));
});

test('touching the page after closing the chat lets the chat button hide again', () => {
    const { document, context, run } = load(['chatbot.js'], { TJFormat: {} });
    const on = {}, button = document.getElementById('chatbot-trigger-btn');
    context.window.addEventListener = (type, f) => { on[type] = f; };
    button.blur = () => button.calls.push('blur');
    run('ChatbotWidget.bindEvents()');
    document.activeElement = document.body;
    on.touchmove();
    assert.deepEqual(button.calls, []);
    document.activeElement = button;
    on.touchmove();
    assert.deepEqual(button.calls, ['blur']);
});

test('no page puts "·" between the footer links, where it could start a line', () => {
    const pages = pagesOf(/\.html$/).filter(([, html]) => html.includes('footer-complaint-link'));
    assert.ok(pages.length >= 20);
    for (const [f, html] of pages) assert.doesNotMatch(html, /<\/a> · <a/, f);
});

// ---------- Second phone review (2027-01-02) ----------
const page = f => fs.readFileSync(path.join(publicDir, f), 'utf8');
const store = (values = {}) => ({ getItem: k => values[k] ?? null, setItem(k, v) { values[k] = String(v); }, removeItem(k) { delete values[k]; } });
const offline = () => Promise.reject(Object.assign(new Error('เชื่อมต่อไม่ได้'), { isConnection: true }));
const settle = () => new Promise(resolve => setTimeout(resolve, 5));

test('Thai words are not cut in the middle on iPhone: no keep-all or strict line breaking', () => {
    // Safari does not look for Thai word ends under word-break: keep-all, so "overflow-wrap: anywhere" then cut "ในต|ะกร้า"
    for (const f of fs.readdirSync(path.join(publicDir, 'css'))) assert.doesNotMatch(page(`css/${f}`), /word-break:\s*keep-all|line-break:\s*strict/, f);
});

test('a failed load says why and has a button that tries again', () => {
    const { document, context } = load(['main.js']);
    const box = document.getElementById('box');
    let tries = 0;
    context.window.showLoadError(box, 'โหลดไม่สำเร็จ <b>', () => { tries++; });
    assert.match(box.innerHTML, /role="alert"/);
    assert.match(box.innerHTML, /<button type="button"[^>]*>ลองใหม่อีกครั้ง<\/button>/);
    assert.equal(box.querySelector('p').textContent, 'โหลดไม่สำเร็จ <b>');   // as text, never as HTML
    box.querySelector('button').emit('click', {});
    assert.equal(tries, 1);
    assert.ok(box.calls.includes('focus'));   // the button is gone after the tap, so the focus stays in the same place
});

test('without a connection the product list, the product, the shops and the shop page offer to try again', async () => {
    const cases = [
        [['format.js', 'products.js'], 'loadProducts()', 'products-catalog-grid'],
        [['format.js', 'product-detail.js'], 'loadProductDetail()', 'product-detail-container'],
        [['format.js', 'stores.js'], 'fetchStoresList()', 'stores-directory-grid'],
        [['format.js', 'store-detail.js'], "loadStoreData('1')", 'store-load-error']
    ];
    for (const [files, call, id] of cases) {
        const { document, context, run } = load(files, { API: { get: offline }, Auth: { isLoggedIn: () => false } });
        const shown = [];
        context.showLoadError = context.window.showLoadError = (box, message, retry) => shown.push([box, message, typeof retry]);
        await run(call);
        assert.equal(shown.length, 1, id);
        assert.equal(shown[0][0], document.getElementById(id), id);
        assert.match(shown[0][1], /ไม่สำเร็จ.*เชื่อมต่อไม่ได้/, id);
        assert.equal(shown[0][2], 'function', id);
    }
});

test('"shop not found" is only for a shop that does not exist', async () => {
    const answer = async error => {
        const { document, context, run } = load(['format.js', 'store-detail.js'], { API: { get: () => Promise.reject(error) }, Auth: {} });
        document.getElementById('store-not-found').hidden = true;
        context.showLoadError = context.window.showLoadError = () => {};
        await run("loadStoreData('1')");
        return !document.getElementById('store-not-found').hidden;
    };
    assert.equal(await answer(Object.assign(new Error('x'), { status: 404 })), true);
    assert.equal(await answer(Object.assign(new Error('x'), { isConnection: true })), false);
});

test('the cart is not called empty before the cart of the account has been read', async () => {
    const cart = (get) => {
        const { document, context, run } = load(['main.js', 'cart.js'], { API: { get }, localStorage: store({ token: 't' }), Auth: { isLoggedIn: () => true }, TJFormat: {} });
        context.window.API = context.API; context.window.Auth = context.Auth;
        document.dispatchEvent = event => document.emit(event.type, event);
        context.CustomEvent = class { constructor(type) { this.type = type; } };
        return { run, shown: id => document.getElementById(id), view: () => ['cart-empty-view', 'cart-load-view'].map(id => document.getElementById(id).style.display) };
    };
    let answer;
    const slow = cart(() => new Promise(resolve => { answer = resolve; }));
    slow.run('renderCart(); Cart.loadFromServer()');
    assert.deepEqual(slow.view(), ['none', 'block']);
    assert.match(slow.shown('cart-load-view').innerHTML, /กำลังโหลดตะกร้า/);
    answer({ success: true, data: [] });
    await settle();
    assert.deepEqual(slow.view(), ['block', 'none']);     // really empty

    const failed = cart(offline);
    failed.run('renderCart(); Cart.loadFromServer()');
    await settle();
    assert.deepEqual(failed.view(), ['none', 'block']);
    assert.match(failed.shown('cart-load-view').innerHTML, /ลองใหม่อีกครั้ง/);
});

test('the chosen product category is kept in the address, so going back shows it again', () => {
    const { context, run } = load(['format.js', 'products.js']);
    let href = 'https://x.test/products.html?search=a';
    context.window.location = { get href() { return href; } };
    context.history = { replaceState(a, b, url) { href = String(url); } };
    run('applyFilters = () => {}');
    run("selectCategoryChip('3')");
    assert.equal(href, 'https://x.test/products.html?search=a&category=3');
    run("selectCategoryChip('all')");
    assert.equal(href, 'https://x.test/products.html?search=a');
    run("selectCategoryChip('goal'); clearAllFilters()");
    assert.equal(href, 'https://x.test/products.html');
});

test('the phone header has a cart button with the number of pieces', () => {
    assert.match(read('main.js'), /class="mobile-header-btn mobile-cart-link"[\s\S]{0,700}cart-count-badge/);
});

test('"added to the cart" has a link to the cart', () => {
    const { document, context } = load(['main.js'], { setTimeout() {} });   // the message is never hidden here
    const made = [];
    document.createElement = tag => { const el = node(tag); el.append = el.appendChild = child => { (el.kids ||= []).push(child); }; el.children = []; el.lastElementChild = node('text'); made.push(el); return el; };
    document.getElementById('toast-container').children = [];
    context.window.showToast('เพิ่มแล้ว', 'success', undefined, { href: '/cart.html', label: 'ดูตะกร้า' });
    const link = made.find(el => el.name === 'a');
    assert.deepEqual([link?.href, link?.textContent], ['/cart.html', 'ดูตะกร้า']);
    assert.match(read('main.js'), /ลงตะกร้าแล้ว`, 'success', undefined, /);
});

test('the icons in the ☰ menu have words next to them', () => {
    for (const words of ['รายการโปรด', 'ตะกร้าสินค้า', 'การแจ้งเตือน']) assert.match(read('auth.js'), new RegExp(`<span class="nav-btn-text">${words}</span>`));
});

test('the product page has a buy bar for phones, which counts the chosen number of pieces', () => {
    const { document, run } = load(['format.js', 'product-detail.js']);
    document.getElementById('buy-qty-input').value = '2';
    run('currentProduct = { price: 490, stock: 5 }; adjustQty(1)');
    assert.match(document.getElementById('buy-bar-total').textContent, /1,470/);
    assert.match(document.getElementById('buy-bar-qty').textContent, /3 ชิ้น/);
    const js = read('product-detail.js');
    assert.match(js, /p\.stock > 0 \? `\s*<div id="buy-bar"/);       // nothing to buy, no bar
    assert.match(js, /id="buy-bar" class="buy-bar" role="region" aria-label="/);
});

test('the account menu is folded on phones behind a button that says if it is open', () => {
    const html = page('profile.html');
    assert.match(html, /<button type="button" class="profile-menu-toggle"[^>]*aria-expanded="false" aria-controls="profile-menu"/);
    assert.match(html, /<nav id="profile-menu"/);
    const { document, run } = load(['profile.js']);
    const toggle = document.querySelector('.profile-menu-toggle');
    run('initProfileMenu()');
    toggle.emit('click', {});
    assert.equal(toggle.getAttribute('aria-expanded'), 'true');
    document.querySelector('.profile-sidebar').emit('keydown', { key: 'Escape' });
    assert.equal(toggle.getAttribute('aria-expanded'), 'false');
    assert.ok(toggle.calls.includes('focus'));
});

test('the homepage and the sign-in page do not load what a phone does not need', () => {
    assert.doesNotMatch(page('index.html'), /model-viewer/);
    for (const [f, photo] of [['css/main.css', 'home-craft-background-sm.jpg'], ['login.html', 'indigo_silk_scarf-sm.jpg']]) assert.ok(page(f).includes(photo), f);
    for (const f of ['images/home-craft-background-sm.jpg', 'images/products/indigo_silk_scarf-sm.jpg']) assert.ok(fs.statSync(path.join(publicDir, f)).size < 250 * 1024, f);
    for (const f of ['products.html', 'stores.html', 'matching.html']) assert.doesNotMatch(page(f), /url\('\/images\/home-craft-background\.jpg'\)/, f);
});

test('the arrow of a select box is light on the black of the high-contrast mode', () => {
    assert.match(page('css/accessibility.css'), /html\.a11y-contrast-high select:not\(\[multiple\]\):not\(\[size\]\) \{ background-image: url\("[^"]*stroke='%23ffff00'/);
});

test('on phones the page starts close under the header, not after three layers of padding', () => {
    const css = page('css/main.css');
    assert.match(css, /main:has\(> \.site-breadcrumb:first-child\) \{ padding-top: \.25rem !important; \}/);
    assert.match(css, /\.site-breadcrumb:not\(\.admin-breadcrumb, \.dash-breadcrumb\) \{ padding-top: 0;/);
});

test('in the narrow cart the delete button is not in the corner where the chat button floats', () => {
    const narrow = page('css/main.css').split('@container (max-width: 31rem)')[1].split('@container')[0];
    assert.doesNotMatch(narrow, /info del/);
    assert.match(narrow, /\.cart-item-qty > :last-child \{ order: 1; margin-left: auto; \}/);   // the line price is last, at the right edge
});

test('the sign-in form uses the width of a phone, and "remember me" is as tall as a finger', () => {
    const html = page('login.html');
    assert.match(html, /\.auth-page-wrapper > \.container \{ padding-inline: 0; \}/);
    assert.match(html, /\.remember-row label \{[^}]*min-height: 44px/);
});

test('on phones the chat button of the sign-in page sits in the heading, off the form, and floats while the heading is hidden', () => {
    const { document, context, run } = load(['login.js'], { Auth: {}, FormErrors: {} });
    const header = document.querySelector('.auth-card-header'), float = document.getElementById('chatbot-widget-container'), chat = document.getElementById('chatbot-trigger-btn');
    const card = document.querySelector('.auth-form-card');
    let place = 'float', phone = true;
    context.matchMedia = context.window.matchMedia = () => ({ matches: phone });
    header.append = el => { if (el === chat) place = 'heading'; };
    header.contains = el => el === chat && place === 'heading';
    float.prepend = el => { if (el === chat) place = 'float'; };
    document.getElementById('register-panel').hidden = true;
    const at = () => { run('updateSellerRegistrationHeader()'); return place; };
    assert.equal(at(), 'heading');
    card.classList.add('is-forgot');
    assert.equal(at(), 'float');
    card.classList.remove('is-forgot');
    header.hidden = true;
    assert.equal(at(), 'float');
    header.hidden = false;
    phone = false;
    assert.equal(at(), 'float');
});
