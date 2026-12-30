const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const root = path.join(__dirname, '../public');
const authSource = fs.readFileSync(path.join(root, 'js/auth.js'), 'utf8');
// Same order as the script tags in admin-dashboard.html (form-errors.js: admin-campaigns / admin-ai-settings)
const source = ['format.js', 'dashboard-overview.js', 'form-errors.js', 'admin.js'].map(file => fs.readFileSync(path.join(root, 'js', file), 'utf8')).join('\n');
const pages = {
    'admin-dashboard.html': ['/admin/stats', '/marketplace/stats', '/admin/users', '/admin/usage', '/admin/actions'],
    'admin-stores.html': '/admin/stores',
    'admin-users.html': ['/admin/users', '/admin/password-resets'],
    'admin-ai-settings.html': '/ai/status',
    'admin-campaigns.html': '/campaigns/manage',
    'admin-profile.html': null
};
// A small stand-in for a DOM element: remembers its listeners and gives the same child for the same selector
function makeNode() {
    const listeners = {}, children = {};
    return {
        value: '', innerHTML: '', textContent: '', style: {}, dataset: {}, attributes: {},
        classList: { add() {}, remove() {}, toggle() {} },
        setAttribute(name, value) { this.attributes[name] = value; }, getAttribute(name) { return this.attributes[name] ?? null; },
        removeAttribute(name) { delete this.attributes[name]; },
        addEventListener(type, handler) { (listeners[type] ||= []).push(handler); },
        removeEventListener(type, handler) { listeners[type] = (listeners[type] || []).filter(item => item !== handler); },
        emit(type, event = {}) { (listeners[type] || []).slice().forEach(handler => handler({ preventDefault() {}, target: this, ...event })); },
        querySelector(selector) { return children[selector] ||= makeNode(); },
        querySelectorAll(selector) { return this.lists?.[selector] || []; },
        showModal() { this.open = true; }, close() { this.open = false; },
        focus() { this.focused = true; }, scrollIntoView() {}, reset() { this.didReset = true; },
        closest() { return makeNode(); },
        replaceChildren(...list) { this.children = list; },
        appendChild(child) { (this.children ||= []).push(child); return child; },
        append(...list) { (this.children ||= []).push(...list); },
        add(option) { (this.options ||= []).push(option); (this.children ||= []).push(option); }
    };
}
// The sales chart on the dashboard. part('total') is the element with data-trend-total
function trendCard(nodes) {
    const root = nodes['admin-trend'];
    root.lists = { '[data-period]': ['day', 'week', 'month', 'year', 'all'].map(period => Object.assign(makeNode(), { dataset: { period } })) };
    const part = name => root.querySelector(`[data-trend-${name}]`);
    return {
        part,
        period: name => root.lists['[data-period]'].find(button => button.dataset.period === name).emit('click'),
        pick(value) { part('date').value = value; part('date').emit('change'); },
        rows: () => (part('table').innerHTML.match(/<th scope="row">/g) || []).length
    };
}
// Freeze "now" inside the page scripts
const setNow = (context, iso) => vm.runInContext(`{ const Real = Date; globalThis.Date = class extends Real { constructor(...a) { a.length ? super(...a) : super('${iso}'); } static now() { return new Real('${iso}').getTime(); } }; }`, context);
const stats = sales_daily => ({ sales_revenue: 0, shipped_orders: 0, total_orders: 0, sales_daily });
function setup(file, role = 'admin') {
    const html = fs.readFileSync(path.join(root, file), 'utf8');
    const nodes = Object.fromEntries([...html.matchAll(/\bid="([^"]+)"/g)].map(m => [m[1], Object.assign(makeNode(), { id: m[1] })]));
    const calls = [];
    const context = {
        document: {
            getElementById: id => nodes[id] || null,
            querySelector: () => null,
            querySelectorAll: () => [],
            addEventListener() {},
            createElement: () => makeNode()
        },
        window: { addEventListener() {}, location: { pathname: '/' + file, search: '', hash: '', origin: 'http://localhost' }, showToast() {} },
        API: { get: async url => { calls.push(url); return { success: true, data: url === '/admin/stats' ? { sales_revenue: 0, shipped_orders: 0, sales_daily: [] } : [] }; },
            post: async (url, body) => { calls.push({ url, body }); return { success: true }; } },
        alert() {}, localStorage: { getItem: () => null, setItem() {}, removeItem() {} }, console, URL, Intl, encodeURIComponent,
        Option: class Option { constructor(text = '', value = '') { this.text = text; this.value = value; } }
    };
    vm.createContext(context);
    // The real page guard (js/auth.js) with a fixed session
    context.Auth = Object.assign(vm.runInContext(`(() => { ${authSource}; return Auth; })()`, context),
        { isLoggedIn: () => role !== null, getUser: () => ({ role, full_name: 'Admin' }), checkCurrentUser: async () => null });
    vm.runInContext(source, context);
    return { html, nodes, calls, context };
}
for (const [file, endpoint] of Object.entries(pages)) {
    test(`${file}: independent content, navigation and data loading`, async () => {
        const { html, calls, context, nodes } = setup(file);
        if (nodes['admin-trend']) trendCard(nodes);
        const ids = [...html.matchAll(/\bid="([^"]+)"/g)].map(m => m[1]);
        assert.equal(ids.length, new Set(ids).size);
        assert.equal((html.match(/<h1\b/g) || []).length, 1);
        assert.equal((html.match(/aria-current="page"/g) || []).length, 2);
        assert.ok(html.includes(`href="/${file}" class="admin-menu-link active" aria-current="page"`));
        for (const target of Object.keys(pages)) assert.ok(html.includes(`href="/${target}"`));
        assert.ok(!html.includes('campaign-modal'));
        assert.equal(html.includes('id="campaign-form"'), file === 'admin-campaigns.html');
        await context.initAdminDashboard();
        assert.deepEqual(calls, [].concat(endpoint || []));
    });
    test(`${file}: protects entry and preserves login destination`, async () => {
        const guest = setup(file, null);
        await guest.context.initAdminDashboard();
        assert.equal(guest.context.window.location.href, '/login.html?redirect=' + encodeURIComponent('/' + file));
        assert.equal(guest.calls.length, 0);
        const buyer = setup(file, 'buyer');
        await buyer.context.initAdminDashboard();
        assert.equal(buyer.context.window.location.href, '/index.html');
        assert.equal(buyer.calls.length, 0);
    });
}
test('store approval refreshes its table without loading overview elements', async () => {
    const { context, calls } = setup('admin-stores.html');
    context.API.put = async () => ({ success: true });
    await context.setStoreStatus(1, 'approved');
    assert.deepEqual(calls, ['/admin/stores']);
});
test('campaign page validates dates and resets form after successful creation', async () => {
    const { context, nodes, calls } = setup('admin-campaigns.html');
    Object.assign(nodes['camp-title'], { value: 'งานทดสอบ' });
    Object.assign(nodes['camp-location'], { value: 'ขอนแก่น' });
    Object.assign(nodes['camp-image'], { value: '/uploads/banner.jpg' });
    Object.assign(nodes['camp-desc'], { value: 'กิจกรรมสาธิตงานจักสาน' });
    nodes['camp-start'].value = '2026-10-02';
    nodes['camp-end'].value = '2026-10-01';
    await context.handleCreateCampaign({ preventDefault() {} });
    assert.equal(calls.length, 0);
    // Error under the end date (form-errors.js) and a summary that takes focus and links to the field
    assert.equal(nodes['camp-end'].getAttribute('aria-invalid'), 'true');
    assert.equal(nodes['camp-title'].getAttribute('aria-invalid'), null);
    assert.equal(nodes['campaign-error-summary'].focused, true);
    assert.match(nodes['campaign-error-summary'].innerHTML, /href="#camp-end"/);
    nodes['camp-end'].value = '2026-10-03';
    await context.handleCreateCampaign({ preventDefault() {} });
    assert.equal(calls[0].url, '/campaigns');
    assert.equal(nodes['campaign-form'].didReset, true);
    assert.equal(nodes['campaign-submit'].disabled, false);
    assert.match(nodes['campaign-status'].textContent, /เรียบร้อย/);
});

test('user search matches contact fields and escapes user supplied markup', async () => {
    const { context, nodes } = setup('admin-users.html');
    context.API.get = async () => ({ success: true, data: [
        { id: 2, full_name: '<img src=x onerror=alert(1)>', phone: '0812345678', email: 'seller@example.com', role: 'seller', created_at: '2026-01-01' },
        { id: 3, full_name: 'ผู้ซื้อ', phone: '0999999999', email: 'buyer@example.com', role: 'buyer', created_at: '2026-01-02' }
    ] });
    await context.loadAdminUsers();
    assert.equal(nodes['users-count-all'].textContent, '2');
    assert.ok(nodes['admin-users-table-container'].innerHTML.includes('&lt;img'));
    for (const query of ['seller@', '081234', '<img']) {
        nodes['admin-user-search'].value = query;
        context.renderAdminUsers();
        assert.match(nodes['admin-users-status'].textContent, /แสดง 1 จาก 2/);
    }
    nodes['admin-user-search'].value = 'ไม่พบ';
    context.renderAdminUsers();
    assert.match(nodes['admin-users-table-container'].innerHTML, /ไม่พบสมาชิก/);
});

test('store search combines status and contact filters while counts remain global', async () => {
    const { context, nodes } = setup('admin-stores.html');
    context.API.get = async () => ({ success: true, data: [
        { id: 1, store_name: '<script>alert(1)</script>', owner_name: 'ช่างเอ', owner_email: 'a@example.com', province: 'ขอนแก่น', phone: '0812345678', verification_status: 'pending', support_goal_current: '1200.50', support_goal_target: '10000' },
        { id: 2, store_name: 'ร้านบี', owner_name: 'ช่างบี', province: 'ขอนแก่น', verification_status: 'approved' },
        { id: 3, store_name: 'ร้านซี', province: 'กรุงเทพ', verification_status: 'rejected' }
    ] });
    await context.loadAdminStores();
    assert.equal(nodes['stores-count-all'].textContent, '3');
    assert.equal(nodes['stores-count-pending'].textContent, '1');
    assert.ok(nodes['admin-stores-table-container'].innerHTML.includes('&lt;script&gt;'));
    nodes['admin-store-filter'].value = 'pending';
    for (const query of ['ขอนแก่น', 'ช่างเอ', 'a@example', '081234']) {
        nodes['admin-store-search'].value = query;
        context.renderAdminStores();
        assert.match(nodes['admin-stores-status'].textContent, /แสดง 1 จาก 3/);
    }
    assert.equal(nodes['stores-count-all'].textContent, '3');
    nodes['admin-store-search'].value = 'กรุงเทพ';
    context.renderAdminStores();
    assert.match(nodes['admin-stores-table-container'].innerHTML, /ไม่พบร้านค้า/);
});

test('store rejection needs a reason; failed updates can be retried', async () => {
    const { context, nodes } = setup('admin-stores.html');
    const sent = [];
    context.API.put = async (url, body) => { sent.push(body); throw new Error('offline'); };
    const dialog = nodes['admin-reject-dialog'], form = nodes['admin-reject-form'], reason = nodes['admin-reject-reason'];

    let action = context.setStoreStatus(1, 'rejected');
    assert.equal(dialog.open, true);
    nodes['admin-reject-cancel'].emit('click');
    await action;
    assert.equal(sent.length, 0);

    for (let i = 0; i < 2; i++) {
        action = context.setStoreStatus(1, 'rejected');
        reason.value = 'สั้น';
        form.emit('submit');
        assert.match(nodes['admin-reject-error'].textContent, /อย่างน้อย 5 ตัวอักษร/);
        assert.equal(reason.attributes['aria-invalid'], 'true');
        reason.value = 'เอกสารไม่ครบ';
        form.emit('submit');
        await action;
    }
    assert.deepEqual(sent.map(body => ({ ...body })), Array(2).fill({ status: 'rejected', reason: 'เอกสารไม่ครบ' }));
    await context.setStoreStatus(1, 'invalid');
    assert.equal(sent.length, 2);
});

test('monthly KPI buckets fill gaps and end at the current month in Bangkok', () => {
    const { context } = setup('admin-dashboard.html');
    setNow(context, '2026-12-31T18:00:00Z');         // already 1 January 2027 in Bangkok
    context.daily = [{ date: '2026-12-31', revenue: '100.50', order_count: 1 }, { date: '2027-01-01', revenue: 200, order_count: 2 }];
    const months = vm.runInContext('TJDash.monthBuckets(daily, 7)', context);
    assert.equal(months.length, 7);
    assert.equal(new Set(months.map(m => m.key)).size, 7);
    assert.deepEqual([months.at(-1).key, months.at(-1).revenue, months.at(-1).orders, months.at(-1).average], ['2027-01', 200, 2, 100]);
    assert.deepEqual([months.at(-2).key, months.at(-2).revenue], ['2026-12', 100.5]);
    assert.equal(months[0].orders, 0);
});

test('overview shows real totals, the chart with its table, and keeps old numbers when a refresh fails', async () => {
    const { context, nodes } = setup('admin-dashboard.html');
    const chart = trendCard(nodes);
    context.API.get = async url => ({ success: true, data: url === '/admin/stats' ? { ...stats([]), sales_revenue: 250, total_orders: 4 } : null });
    await context.loadAdminStats();
    assert.equal(nodes['admin-total-revenue'].textContent, '฿250');
    assert.equal(nodes['admin-total-orders'].textContent, '4');
    assert.match(chart.part('status').textContent, /ไม่มีคำสั่งซื้อ/);
    assert.match(chart.part('chart').innerHTML, /<svg/);
    assert.doesNotMatch(chart.part('chart').innerHTML, /NaN|Infinity/);
    context.API.get = async () => { throw new Error('offline'); };
    await context.loadAdminStats();
    assert.match(nodes['admin-overview-status'].textContent, /ยังแสดงข้อมูลครั้งก่อน/);
    assert.equal(nodes['admin-total-revenue'].textContent, '฿250');
});

test('day, month and year views count both edges of the period and nothing outside it', async () => {
    const { context, nodes } = setup('admin-dashboard.html');
    const chart = trendCard(nodes);
    const daily = ['2024-01-31', '2024-02-01', '2024-02-29', '2024-03-01'].map(date => ({ date, revenue: 100, order_count: 1 }));
    context.API.get = async url => ({ success: true, data: url === '/admin/stats' ? stats(daily) : null });
    await context.loadAdminStats();
    chart.pick('2024-02');
    assert.equal(chart.part('total').textContent, '฿200');
    assert.equal(chart.rows(), 29);
    chart.period('year');
    assert.equal(chart.part('total').textContent, '฿400');
    assert.equal(chart.rows(), 12);
    chart.period('day');
    chart.pick('2024-02-29');
    assert.equal(chart.part('total').textContent, '฿100');
    assert.equal(chart.rows(), 1);
    await context.loadAdminStats();
    assert.equal(chart.part('total').textContent, '฿100', 'a refresh keeps the chosen day');
    for (const wrong of ['', '2024-02-30', '2999-01-01']) {
        chart.pick(wrong);
        assert.match(chart.part('error').textContent, /เลือกวันที่ให้ถูกต้อง/, wrong);
    }
    assert.equal(chart.part('total').textContent, '฿100');
});

test('all includes old years; a week runs Monday to Sunday across two years', async () => {
    const { context, nodes } = setup('admin-dashboard.html');
    setNow(context, '2027-01-05T05:00:00Z');
    const chart = trendCard(nodes);
    const daily = [['2020-06-01', 100], ['2026-12-28', 200], ['2027-01-03', 300], ['2027-01-04', 400]].map(([date, revenue]) => ({ date, revenue, order_count: 1 }));
    context.API.get = async url => ({ success: true, data: url === '/admin/stats' ? stats(daily) : null });
    await context.loadAdminStats();
    chart.period('all');
    assert.equal(chart.part('total').textContent, '฿1,000');
    assert.equal(chart.rows(), 8);
    chart.period('day');
    chart.pick('2027-01-03');
    chart.period('week');
    assert.equal(chart.part('total').textContent, '฿500');
    assert.equal(chart.rows(), 7);
});

test('admin profile fills account fields without requesting orders or favorites', async () => {
    const { context, nodes, calls } = setup('admin-profile.html');
    vm.runInContext(fs.readFileSync(path.join(root, 'js/profile.js'), 'utf8'), context);
    context.Auth.getUser = () => ({ id: 1, role: 'admin', full_name: 'Admin Test', email: 'admin@example.com', phone: '0800000000', bio: 'About me' });
    await context.initProfilePage();
    assert.equal(nodes['edit-fullname'].value, 'Admin Test');
    assert.equal(nodes['edit-email'].value, 'admin@example.com');
    assert.equal(nodes['admin-topbar-name'].textContent, 'Admin Test');
    assert.equal(calls.length, 0);
    context.Auth.getUser = () => ({ role: 'buyer' });
    await context.initProfilePage();
    assert.equal(context.window.location.href, '/index.html');
});


test('old stats API reports missing data instead of false zero totals', async () => {
    const { context, nodes } = setup('admin-dashboard.html');
    trendCard(nodes);
    context.API.get = async () => ({ success: true, data: { total_orders: 2, total_revenue: '1690.00' } });
    await context.loadAdminStats();
    assert.equal(nodes['admin-total-revenue'].textContent, '');       // never overwritten: the page keeps its "—"
    assert.match(nodes['admin-overview-status'].textContent, /รีสตาร์ตเซิร์ฟเวอร์/);
});

test('every admin page links to the 3D request page, which has one h1 and unique ids', () => {
    const dir = path.join(__dirname, '../public');
    const withMenu = fs.readdirSync(dir).filter(f => /^admin-.*\.html$/.test(f)).filter(f => fs.readFileSync(path.join(dir, f), 'utf8').includes('admin-menu-link'));
    assert.ok(withMenu.length >= 10);
    for (const file of withMenu) assert.ok(fs.readFileSync(path.join(dir, file), 'utf8').includes('href="/admin-3d-models.html"'), file);
    const html = fs.readFileSync(path.join(dir, 'admin-3d-models.html'), 'utf8');
    assert.equal((html.match(/<h1\b/g) || []).length, 1);
    const ids = [...html.matchAll(/\bid="([^"]+)"/g)].map(m => m[1]);
    assert.equal(ids.length, new Set(ids).size);
    assert.ok(html.includes('href="/admin-3d-models.html" class="admin-menu-link active" aria-current="page"'));
    assert.ok(html.includes('/js/model3d-status.js') && html.includes('/js/admin-3d-models.js') && html.includes('/css/model3d.css'));
});
