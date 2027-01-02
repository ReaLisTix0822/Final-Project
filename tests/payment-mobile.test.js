// Phone review of the payment page and the order confirmation (2027-01-02)
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const publicDir = path.join(__dirname, '../public');
const read = f => fs.readFileSync(path.join(publicDir, f), 'utf8');
function node(name = '') {
    const attributes = {}, classes = new Set();
    return {
        name, style: {}, innerHTML: '', innerText: '', textContent: '', hidden: false, disabled: false, children: [],
        classList: { add: c => classes.add(c), remove: c => classes.delete(c), contains: c => classes.has(c), toggle(c, on) { on ? classes.add(c) : classes.delete(c); } },
        setAttribute(k, v) { attributes[k] = v; }, getAttribute: k => attributes[k] ?? null,
        querySelector: () => null, addEventListener() {}, focus() {}, replaceChildren() { this.children = []; },
        append(...kids) { this.children.push(...kids); }, prepend(...kids) { this.children.unshift(...kids); }, contains(el) { return this.children.includes(el); }
    };
}
function load(file, globals) {
    const ids = {}, found = {};
    const document = { title: '', body: node('body'), documentElement: node('html'), createElement: node, addEventListener() {}, getElementById: id => ids[id] ||= node(id), querySelector: s => found[s] ||= node(s) };
    const window = { location: { search: '?id=7', pathname: '/payment-success.html', replace() {} } };
    const context = vm.createContext({ document, window, location: window.location, console, setTimeout() {}, Intl, URLSearchParams, encodeURIComponent, sessionStorage: { getItem: () => null, removeItem() {} }, localStorage: { getItem: () => null }, ...globals(window) });
    vm.runInContext(read(file), context);
    return { document, window, run: code => vm.runInContext(code, context) };
}
function paymentPage(post = async () => ({ success: true, order_id: 1 })) {
    const toasts = [], sent = [];
    const page = load('js/payment.js', window => {
        window.showToast = (...args) => toasts.push(args);
        return {
            TJFormat: { esc: s => s },
            Cart: { getItems: () => [{ id: 1, name: 'กระเป๋า', price: 350, quantity: 2 }], getSubtotal: () => 700, getShippingCost: () => 50, clear() {} },
            API: { post: (url, body) => { sent.push([url, body]); return post(); } },
            matchMedia: () => ({ matches: true, addEventListener() {} })
        };
    });
    page.run("currentShippingData = { shipping_name: 'ก', shipping_phone: '0800000000', shipping_address: 'ข', tip_amount: 20 }");
    return { ...page, toasts, sent };
}

test('the payment page has the bar with the total and the confirm button, and it follows the chosen method', () => {
    const html = read('payment.html');
    assert.match(html, /<div id="pay-bar" class="buy-bar" role="region" aria-label="[^"]+"/);
    for (const f of ['payment.html', 'product-detail.html']) assert.match(read(f), /href="\/css\/buy-bar\.css"/, f);
    const { document, run } = paymentPage();
    const bar = () => ['pay-bar-total', 'pay-bar-method', 'pay-bar-btn'].map(id => document.getElementById(id).textContent);
    run("selectPaymentMethod('promptpay')");
    assert.deepEqual(bar(), ['฿770', 'พร้อมเพย์ (จำลอง)', 'ยืนยันการชำระเงิน']);
    run("selectPaymentMethod('cod')");
    assert.deepEqual(bar(), ['฿770', 'เก็บเงินปลายทาง (จำลอง)', 'ยืนยันการสั่งซื้อ']);
});

test('choosing a method does not hide the bar: only fields that open the keyboard do', () => {
    assert.match(read('css/buy-bar.css'), /input:not\(\[readonly\], \[type="radio"\], \[type="checkbox"\]\)/);
});

test('both confirm buttons are off while the order is sent, and on again after an error', async () => {
    let fail;
    const { document, run, sent } = paymentPage(() => new Promise((_, reject) => { fail = reject; }));
    run("selectPaymentMethod('promptpay')");
    const buttons = ['confirm-order-btn', 'pay-bar-btn'].map(id => document.getElementById(id));
    const done = run('submitFinalOrder()');
    run('submitFinalOrder()');
    assert.equal(sent.length, 1);
    assert.deepEqual(buttons.map(b => b.disabled), [true, true]);
    fail(new Error('เชื่อมต่อไม่ได้'));
    await done;
    assert.deepEqual(buttons.map(b => b.disabled), [false, false]);
    assert.equal(buttons[1].textContent, 'ยืนยันการชำระเงิน');
});

test('too little stock: the message has a link to the cart; other errors have none', async () => {
    for (const [message, href] of [['สินค้า "ก" มีจำนวนคงเหลือไม่พอ (คงเหลือ 1 ชิ้น)', '/cart.html'], ['ไม่พบสินค้า ID 3 หรือสินค้าไม่พร้อมจำหน่าย', '/cart.html'], ['เชื่อมต่อไม่ได้', undefined]]) {
        const { run, toasts } = paymentPage(async () => { throw new Error(message); });
        await run('submitFinalOrder()');
        assert.equal(toasts.at(-1)[3]?.href, href, message);
    }
});

test('the page never asks for card details and does not tell anyone to scan the sample QR', () => {
    const html = read('payment.html');
    assert.doesNotMatch(html, /id="cc-|type="password"|<input type="text"/);
    assert.doesNotMatch(html, /จ่ายทันที|ฟรีค่าธรรมเนียม|บันทึกภาพ QR|คัดลอกยอดเงิน/);
    for (const panel of ['promptpay', 'credit_card', 'cod']) assert.match(html.split(`id="panel-${panel}"`)[1].split('</section>')[0], /จำลอง|ตัวอย่าง/, panel);
});

test('the sample QR is a file of this site', () => {
    const src = read('payment.html').match(/id="qr-image" src="([^"]+)"/)[1];
    assert.ok(src.startsWith('/images/') && fs.existsSync(path.join(publicDir, src)), src);
    assert.doesNotMatch(read('payment.html'), /qrserver/);
});

test('the payment methods are one named group', () => {
    const html = read('payment.html');
    const id = html.match(/class="payment-methods" role="radiogroup" aria-labelledby="([^"]+)"/)?.[1];
    assert.ok(id && html.includes(`<h2 id="${id}"`));
});

test('on phones the chat button sits in the heading of the payment page, not over the address', () => {
    const { document, run } = paymentPage();
    run('placeChatButton()');
    assert.ok(document.querySelector('.payment-heading').contains(document.getElementById('chatbot-trigger-btn')));
});

test('long product names are shown whole in the summary', () => {
    assert.doesNotMatch(read('js/payment.js'), /ellipsis|nowrap/);
});

test('the complaint link is as tall as a finger, and the radio button stays next to its name in large text', () => {
    const css = read('css/payment-layout.css');
    assert.match(css, /\.payment-protection a \{[^}]*min-height: 44px/);
    assert.match(css, /\.payment-page \.pay-method-card[^{]*\{ flex-wrap: nowrap !important; \}/);
});

test('the confirmation says that cash on delivery is simulated too', async () => {
    for (const [method, title] of [['cod', 'สั่งซื้อสำเร็จแล้ว'], ['promptpay', 'ชำระเงินสำเร็จแล้ว']]) {
        const order = { id: 7, status: 'paid', payment_method: method, store_name: 'ร้าน', items: [] };
        const { document, run } = load('js/payment-success.js', () => ({ Auth: { isLoggedIn: () => true }, API: { get: async () => ({ success: true, data: order }) } }));
        await run('loadConfirmation()');
        assert.equal(document.getElementById('confirmation-title').textContent, title);
        assert.match(document.getElementById('confirmation-message').textContent, /จำลอง/);
    }
});

test('"track the order" comes right after the order number, before the summary', () => {
    const html = read('payment-success.html');
    const at = s => html.indexOf(s);
    assert.ok(at('id="confirmation-id"') < at('id="confirmation-track"') && at('id="confirmation-track"') < at('class="confirmation-grid"'));
});

test('the bar makes room for the chat window, and a long error keeps its full width next to a link', () => {
    assert.match(read('css/buy-bar.css'), /body:has\(#chatbot-widget-container\.is-chat-open\) \.buy-bar \{ display: none; \}/);
    assert.match(read('css/main.css'), /\.toast-error:has\(\.toast-link\) \{ flex-wrap: wrap; \}/);
});

test('on wide screens the notice about the simulated payment comes before the methods', () => {
    const css = read('css/payment-layout.css');
    const row = s => Number(css.match(s)[1]);
    assert.ok(row(/#payment-demo-notice \{ grid-column: 1 \/ -1; grid-row: (\d)/) < row(/\.payment-methods\{grid-column:1;grid-row:(\d)/));
});
