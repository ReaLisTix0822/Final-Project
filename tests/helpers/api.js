// Runs the real API routes on an empty in-memory SQLite database. The real database is never opened.
const path = require('node:path');
process.env.JWT_SECRET = 'test-only-secret-'.repeat(4);
const express = require('express');
const jwt = require('jsonwebtoken');
const db = require('../../config/database');
const { JWT_SECRET } = require('../../middleware/auth');

const SHIPPING = { shipping_name: 'ผู้ซื้อ ทดสอบ', shipping_phone: '0812345678', shipping_address: '1 ถนนทดสอบ ขอนแก่น 40000' };

// Users: 1 admin, 2 and 3 sellers (stores 1 and 2), 4 and 5 buyers, 6 seller of store 3 (not approved)
// Products: 1 and 2 in store 1, 3 in store 2, 4 in store 3
async function startApi() {
    const log = console.log;
    console.log = () => {};
    await db.openSqlite(':memory:');
    db.seedAll = async () => {};                 // schema only, the rows below are enough
    await db.initSQLiteTables();
    console.log = log;

    for (const [id, role] of [[1, 'admin'], [2, 'seller'], [3, 'seller'], [4, 'buyer'], [5, 'buyer'], [6, 'seller']]) {
        await db.run('INSERT INTO users (id, email, password_hash, full_name, role) VALUES (?, ?, ?, ?, ?)', [id, `u${id}@example.com`, 'x', `User ${id}`, role]);
    }
    for (const [id, owner, status] of [[1, 2, 'approved'], [2, 3, 'approved'], [3, 6, 'pending']]) {
        await db.run('INSERT INTO stores (id, user_id, store_name, story, verification_status, support_goal_current) VALUES (?, ?, ?, ?, ?, 0)', [id, owner, `Store ${id}`, 'Story', status]);
    }
    await db.run("INSERT INTO categories (id, name, slug) VALUES (1, 'Test', 'test')").catch(() => db.run("INSERT INTO categories (id, name) VALUES (1, 'Test')"));
    for (const [id, store, price, stock] of [[1, 1, 100, 5], [2, 1, 250.5, 5], [3, 2, 400, 1], [4, 3, 50, 5]]) {
        await db.run('INSERT INTO products (id, store_id, category_id, name, description, price, stock, image_url) VALUES (?, ?, 1, ?, ?, ?, ?, ?)', [id, store, `Product ${id}`, 'Description', price, stock, '/images/x.webp']);
    }

    const app = express();
    app.use(express.json());
    app.use('/api/auth/social', require('../../routes/socialAuth'));
    for (const name of ['orders', 'reviews', 'products', 'ai', 'campaigns', 'admin', 'stores', 'auth', 'questions', 'complaints', 'reports', 'notifications', 'content', 'model3d']) app.use(`/api/${name}`, require(path.join('../../routes', name)));
    app.use('/api/accessibility-feedback', require('../../routes/accessibilityFeedback'));
    app.use((err, req, res, next) => res.status(err.status || 500).json({ success: false, message: err.message }));
    const server = await new Promise(resolve => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
    const base = `http://127.0.0.1:${server.address().port}/api`;

    // call('POST', '/orders', body, 4) -> { code, success, message, data, ... } as user 4 (no user = guest)
    async function call(method, url, body, userId) {
        const headers = { 'Content-Type': 'application/json' };
        if (userId) headers.Authorization = `Bearer ${jwt.sign({ id: userId }, JWT_SECRET)}`;
        const res = await fetch(base + url, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
        return { code: res.status, ...await res.json() };
    }
    const buy = (items, userId = 4, extra = {}) => call('POST', '/orders', {
        ...SHIPPING, ...extra, items: items.map(([product_id, quantity]) => ({ product_id, quantity }))
    }, userId);
    const stock = async id => Number((await db.get('SELECT stock FROM products WHERE id = ?', [id])).stock);
    const count = async table => Number((await db.get(`SELECT COUNT(*) AS n FROM ${table}`)).n);
    return { base, db, call, buy, stock, count, close: () => new Promise(resolve => { server.closeAllConnections(); server.close(resolve); }) };
}

module.exports = { startApi };
