// Products 1, 2 and 5 show free sample photos until the shops send their own
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const sqlite3 = require('sqlite3');

const root = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');
const PHOTOS = { 1: 'sample-woven-bag.jpg', 2: 'sample-bamboo-coaster.jpg', 5: 'sample-wooden-tray.jpg' };
const PENDING = '/images/placeholders/product-pending.svg';
const migration = () => read('db/migrations/20270102_watermarked_images_sample_photos.sql');

test('the sample photos are files of the site, each under 250 KB', () => {
    for (const f of Object.values(PHOTOS)) {
        const file = fs.readFileSync(path.join(root, 'public/images/products', f));
        assert.equal(file.subarray(0, 2).toString('hex'), 'ffd8', f);
        assert.ok(file.length < 250 * 1024, f);
    }
});

test('the migration replaces only the temporary image, never a photo that a shop uploaded', async () => {
    const db = new sqlite3.Database(':memory:');
    const call = (fn, ...args) => new Promise((ok, no) => db[fn](...args, (err, row) => (err ? no(err) : ok(row))));
    await call('exec', 'CREATE TABLE products (id INTEGER, name TEXT, image_url TEXT); CREATE TABLE product_images (id INTEGER, product_id INTEGER, image_url TEXT, alt_text TEXT);');
    for (const [id, url] of [[1, PENDING], [2, '/uploads/products/new.jpg'], [5, PENDING], [7, PENDING]]) {
        await call('run', 'INSERT INTO products VALUES (?,?,?)', [id, 'ชื่อ' + id, url]);
        await call('run', 'INSERT INTO product_images VALUES (?,?,?,?)', [id, id, url, 'เดิม']);
    }
    const sql = migration().replace(/^SET NAMES.*$/m, '');
    await call('exec', sql);
    await call('exec', sql);
    const row = id => call('get', 'SELECT p.image_url AS url, i.image_url AS image, i.alt_text AS alt FROM products p JOIN product_images i ON i.product_id = p.id WHERE p.id = ?', [id]);
    for (const id of [1, 5]) {
        const photo = '/images/products/' + PHOTOS[id];
        assert.deepEqual({ ...await row(id) }, { url: photo, image: photo, alt: 'ภาพตัวอย่าง: ชื่อ' + id });
    }
    assert.deepEqual({ ...await row(2) }, { url: '/uploads/products/new.jpg', image: '/uploads/products/new.jpg', alt: 'เดิม' });
    assert.deepEqual({ ...await row(7) }, { url: PENDING, image: PENDING, alt: 'เดิม' });
    await call('close');
});

test('the help page credits the photographers, with licence, source and changes for the photo that needs it', () => {
    const html = read('public/help.html');
    const credits = html.slice(html.indexOf('id="photo-credits"'));
    for (const text of ['Bukky658', 'https://commons.wikimedia.org/wiki/File:Flat_wooden_plates.jpg', 'https://creativecommons.org/licenses/by-sa/4.0/', 'ครอบภาพ', 'Bigul Malayi', 'Beluca Mudryi Ahn']) assert.ok(credits.includes(text), text);
});
