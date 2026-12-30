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
