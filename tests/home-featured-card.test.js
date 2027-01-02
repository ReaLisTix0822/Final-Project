// The featured product cards on the homepage: the script of index.html runs against stand-in page parts and API answers
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const read = f => fs.readFileSync(path.join(__dirname, '../public', f), 'utf8');
const html = read('index.html');
const script = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]).find(s => s.includes('loadHomeContent'));
const product = { id: 7, store_id: 2, name: 'ตะกร้า <b>', price: 490, image_url: '/a.jpg', store_name: 'ร้านสาน', province: 'ขอนแก่น', disability_type: 'visual', average_rating: '4.50', review_count: 2 };

async function cards(...products) {
    const parts = {}, part = () => ({ innerHTML: '', hidden: false, querySelectorAll: () => [] });
    const document = { getElementById: id => parts[id] ||= part(), querySelectorAll: () => [], addEventListener() {} };
    const window = {};
    const API = { get: async url => ({ success: true, data: url === '/products' ? products : [] }) };
    const context = vm.createContext({ document, window, API, console, Intl });
    vm.runInContext(`${read('js/format.js')}\n;${script}`, context);
    await vm.runInContext('loadHomeContent()', context);
    return parts['featured-products-grid'].innerHTML;
}

test('the product name is the link that covers the whole card, photo included', async () => {
    const card = await cards(product);
    assert.match(card, /<article class="product-card home-card"/);
    assert.match(card, /<h3 class="product-title"><a class="card-link" href="\/product-detail\.html\?id=7">ตะกร้า &lt;b&gt;<\/a><\/h3>/);
});

test('the rating shows a star, and is still called a rating for screen readers', async () => {
    const card = await cards(product);
    assert.match(card, /<span class="star-icon" aria-hidden="true">★<\/span>\s*<span class="sr-only">คะแนน <\/span>4\.5 \(2 รีวิว\)/);
    const none = await cards({ ...product, review_count: 0 });
    assert.match(none, /ยังไม่มีรีวิว/);
    assert.doesNotMatch(none, /★/);
});

test('the province has a line of its own, and no empty line when the shop has none', async () => {
    const card = await cards(product);
    assert.match(card, /<div class="product-store">ร้านสาน<\/div>\s*<div class="home-card-place">ขอนแก่น<\/div>/);
    assert.doesNotMatch(await cards({ ...product, province: null }), /home-card-place/);
});

test('the listen button has a drawn speaker next to its words', async () => {
    assert.match(await cards(product), /data-featured-listen="7"[^>]*>\s*<svg[^>]*aria-hidden="true"[\s\S]*?<\/svg>\s*ฟังเรื่องราว/);
});

test('"see all" is in the heading on wide screens and after the cards on phones, never both at once', () => {
    const section = html.match(/<section class="home-featured">[\s\S]*?<\/section>/)[0];
    const at = s => section.indexOf(s);
    assert.ok(at('home-featured-all--top') > 0 && at('home-featured-all--top') < at('featured-products-grid'));
    assert.ok(at('home-featured-all--end') > at('featured-products-grid'));
    const css = read('css/main.css');
    assert.match(css, /\.home-featured \.home-featured-all--end \{ display: none; \}/);
    assert.match(css, /@media \(max-width: 640px\) \{[^@]*\.home-featured \.home-featured-all--top \{ display: none; \}[^@]*\.home-featured \.home-featured-all--end \{ display: flex;/);
});

test('each part of the homepage that cannot be loaded says so and can be tried again; the others still show', async () => {
    const parts = {}, shown = [];
    const document = { getElementById: id => parts[id] ||= { id, innerHTML: '', hidden: true, querySelectorAll: () => [] }, querySelectorAll: () => [], addEventListener() {} };
    let down = true;
    const API = { get: async url => { if (url === '/products' && down) throw new Error('เชื่อมต่อไม่ได้'); return { success: true, data: url === '/products' ? [product] : url === '/stores' ? [{ id: 1, store_name: 'ร้านสาน', support_goal_title: 'กี่ทอผ้า', support_goal_target: 100 }] : [] }; } };
    const showLoadError = (box, message, retry) => shown.push({ id: box.id, message, retry });
    const context = vm.createContext({ document, window: {}, API, showLoadError, console: { ...console, error() {} }, Intl });
    parts['support-goals-container'] = { id: 'support-goals-container', innerHTML: '', querySelectorAll: () => [] };
    vm.runInContext(`${read('js/format.js')}\n;${script}`, context);
    await vm.runInContext('loadHomeContent()', context);
    assert.deepEqual(shown.map(s => s.id), ['featured-products-grid']);
    assert.match(shown[0].message, /โหลดสินค้าแนะนำไม่สำเร็จ.*เชื่อมต่อไม่ได้/);
    assert.match(parts['support-goals-container'].innerHTML, /กี่ทอผ้า/);
    down = false;
    await shown[0].retry();
    assert.match(parts['featured-products-grid'].innerHTML, /home-card/);
});
