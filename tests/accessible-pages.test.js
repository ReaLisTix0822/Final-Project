// Problems axe cannot see: cards that only a mouse can open, links to pages that do not exist, numbers made up in the page
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '../public');
const files = [...fs.readdirSync(root).filter(f => f.endsWith('.html')), ...fs.readdirSync(path.join(root, 'js')).map(f => `js/${f}`)];
const read = file => fs.readFileSync(path.join(root, file), 'utf8');

test('nothing is opened by a click on a plain box', () => {
    const found = files.flatMap(file => [...read(file).matchAll(/<(div|article|section|span|li|tr|td|p|h[1-6]|img)\b[^>]*\sonclick=[^>]*/g)]
        .filter(m => !/class="pay-method-card/.test(m[0]))      // has a radio button inside that does the same
        .map(m => `${file}: ${m[0].slice(0, 90)}`));
    assert.deepEqual(found, []);
});

test('product cards have a real link, and buttons say which product', () => {
    for (const file of ['js/products.js', 'js/store-detail.js']) assert.match(read(file), /<a class="card-link" href="\/product-detail\.html\?id=/);
    assert.match(read('js/products.js'), /aria-label="ใส่ตะกร้า \$\{name\}"/);
    assert.match(read('js/products.js'), /aria-label="รายการโปรด \$\{name\}" aria-pressed=/);
});

test('every link to a page of this site has a page', () => {
    const missing = files.flatMap(file => [...read(file).matchAll(/["'`]\/([a-z0-9-]+\.html)/g)]
        .filter(m => !fs.existsSync(path.join(root, m[1]))).map(m => `${file} -> ${m[1]}`));
    assert.deepEqual(missing, []);
});

test('the store page shows no invented match percentage', () => {
    assert.doesNotMatch(read('js/store-detail.js'), /ตรงใจ|matchPercent/);
});

test('the sign-in page is opened with the reason, not after a short message', () => {
    const late = files.filter(file => file !== 'js/payment.js')
        .flatMap(file => read(file).split('\n').filter(line => /setTimeout\(.*login\.html\?redirect/.test(line)).map(line => `${file}: ${line.trim()}`));
    assert.deepEqual(late, []);
});
