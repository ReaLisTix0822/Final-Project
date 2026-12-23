const express = require('express');
const router = express.Router();
const db = require('../config/database');
const model3d = require('../services/model3dRequests');
const { authenticate, authorize } = require('../middleware/auth');
const { notify } = require('../services/notificationService');
const { logAdmin, ACTIONS, TARGETS } = require('../services/adminLog');
const { openRequests, issueCode, cancelRequest } = require('../services/passwordReset');
const { cleanPhone } = require('../services/phone');
const { DOC_TYPE_LABELS, sendStoreDocument, recordVerificationDecision } = require('../services/storeDocuments');
const { getSellerRevenueDaily } = require('../services/salesStats');
// ===== ตัวดูฐานข้อมูล (db-viewer) =====
// เปิดใช้เฉพาะตอนพัฒนา: ถ้าตั้ง NODE_ENV=production ตัวดูฐานข้อมูลจะถูกปิดทั้งหมด
const DB_VIEWER_ENABLED = process.env.NODE_ENV !== 'production';

// รายชื่อตารางที่ดูได้ (ใช้ร่วมกันทั้ง /tables และ /table/:tableName)
const DB_VIEWER_TABLES = [
    'users', 'stores', 'categories', 'products', 'orders', 'order_items', 'reviews',
    'favorites', 'campaigns', 'campaign_participants', 'chat_messages', 'disability_types',
    'product_images', 'product_3d_models', 'addresses', 'cart_items', 'payments',
    'shipping_tracking', 'tips', 'follows', 'matching_preferences', 'reports',
    'notifications', 'chatbot_logs', 'search_history',
    // ตารางที่เหลือจากรายงาน 32 ตาราง (db/migrations/20261019_align_32_tables.md)
    'complaints', 'store_videos', 'accessibility_settings', 'store_verifications',
    'support_goals', 'order_status_history', 'chat_rooms', 'bot_sessions', 'bot_messages',
    // เพิ่มเมื่อ 14 ธ.ค. 2569 (db/migrations/20261214_four_new_tables.sql)
    'password_resets', 'stock_movements', 'admin_actions', 'product_questions'
];

// ตารางที่เพิ่มจากรายงานใช้ชื่อ primary key ต่างจาก id
const DB_VIEWER_PRIMARY_KEYS = {
    accessibility_settings: 'setting_id', store_verifications: 'verification_id', support_goals: 'goal_id',
    order_status_history: 'history_id', chat_rooms: 'chat_id', bot_sessions: 'session_id', bot_messages: 'bot_message_id',
    password_resets: 'reset_id', stock_movements: 'movement_id', admin_actions: 'action_id', product_questions: 'question_id'
};

// คอลัมน์ที่ห้ามส่งออกไปหน้าเว็บ ไม่ว่าตารางไหน
const DB_VIEWER_HIDDEN_COLUMNS = new Set(['password_hash', 'code_hash']);

// ถ้าปิดตัวดูฐานข้อมูล ให้ตอบ 404 เหมือนไม่มีหน้านี้อยู่
const requireDbViewer = (req, res, next) => {
    if (!DB_VIEWER_ENABLED) {
        return res.status(404).json({ success: false, message: 'ตัวดูฐานข้อมูลปิดใช้งานในระบบจริง' });
    }
    next();
};

// ตัดคอลัมน์ต้องห้ามออกจากแถวข้อมูล
const stripHiddenColumns = row =>
    Object.fromEntries(Object.entries(row).filter(([column]) => !DB_VIEWER_HIDDEN_COLUMNS.has(column.toLowerCase())));

// GET /api/admin/stats (Platform overview dashboard statistics)
router.get('/stats', authenticate, authorize('admin'), async (req, res, next) => {
    try {
        const totalSales = await db.get(`
            SELECT COALESCE(SUM(grand_total), 0) as total,
                   (SELECT COALESCE(SUM(amount), 0) FROM tips) as total_tips
            FROM orders`);
        const ordersCount = await db.get('SELECT COUNT(*) as total, SUM(CASE WHEN status = "paid" THEN 1 ELSE 0 END) as pending_shipment, SUM(CASE WHEN status IN ("shipped", "delivered", "completed") THEN 1 ELSE 0 END) as shipped FROM orders');
        const storesCount = await db.get('SELECT COUNT(*) as total, SUM(CASE WHEN verification_status = "approved" THEN 1 ELSE 0 END) as verified, SUM(CASE WHEN verification_status = "pending" THEN 1 ELSE 0 END) as pending FROM stores');
        const productsCount = await db.get('SELECT COUNT(*) as total, SUM(CASE WHEN model_3d_url IS NOT NULL AND model_3d_url != "" THEN 1 ELSE 0 END) as with_3d FROM products WHERE is_active = 1');
        // Sellers still waiting for approval are applicants, not members yet
        const usersCount = await db.get("SELECT COUNT(*) as total FROM users WHERE deleted_at IS NULL AND NOT EXISTS (SELECT 1 FROM stores s WHERE s.user_id = users.id AND s.verification_status = 'pending')");
        const orderStatuses = await db.all('SELECT status, COUNT(*) AS count FROM orders GROUP BY status');
        const model3dPending = await db.get("SELECT COUNT(*) as total FROM model_3d_requests WHERE status = 'pending'");
        const approvedStores = await db.all("SELECT id, store_name, disability_type FROM stores WHERE verification_status = 'approved' ORDER BY id LIMIT 6");

        const recentOrders = await db.all(`
            SELECT o.*, u.full_name as buyer_name, s.store_name
            FROM orders o
            JOIN users u ON o.buyer_id = u.id
            JOIN stores s ON o.store_id = s.id
            ORDER BY o.created_at DESC
            LIMIT 5
        `);

        const storesByDisability = await db.all(`
            SELECT disability_type, COUNT(*) as count 
            FROM stores 
            GROUP BY disability_type
        `);

        // Same formula as the homepage: subtotal + tips of paid orders, without shipping (services/salesStats.js)
        const salesDaily = await getSellerRevenueDaily();
        const salesRevenue = salesDaily.reduce((sum, row) => sum + Number(row.revenue), 0);
        const paidOrderCount = salesDaily.reduce((sum, row) => sum + Number(row.order_count), 0);

        res.json({
            success: true,
            data: {
                total_revenue: totalSales.total,
                sales_revenue: salesRevenue,
                paid_order_count: paidOrderCount,
                average_order_value: paidOrderCount ? salesRevenue / paidOrderCount : 0,
                sales_daily: salesDaily,
                total_tips: totalSales.total_tips,
                total_orders: ordersCount.total,
                shipped_orders: ordersCount.shipped || 0,
                pending_shipment_orders: ordersCount.pending_shipment || 0,
                total_stores: storesCount.total,
                verified_stores: storesCount.verified || 0,
                pending_stores: storesCount.pending || 0,
                total_products: productsCount.total,
                products_with_3d: productsCount.with_3d || 0,
                model_3d_pending: Number(model3dPending.total) || 0,
                total_users: usersCount.total,
                recent_orders: recentOrders,
                order_statuses: orderStatuses,
                approved_stores: approvedStores,
                stores_by_disability: storesByDisability,
                database_driver: db.getDriver()
            }
        });
    } catch (err) {
        next(err);
    }
});

// GET /api/admin/actions?before=<action_id> (what admins did, newest first, 10 at a time)
router.get('/actions', authenticate, authorize('admin'), async (req, res, next) => {
    try {
        const before = Number(req.query.before);
        const older = Number.isSafeInteger(before) && before > 0;
        const rows = await db.all(`
            SELECT a.action_id, a.action, a.target_type, a.target_id, a.detail, a.created_at, u.full_name AS admin_name
            FROM admin_actions a JOIN users u ON u.id = a.admin_id
            ${older ? 'WHERE a.action_id < ?' : ''} ORDER BY a.action_id DESC LIMIT 11`, older ? [before] : []);
        res.json({
            success: true,
            data: rows.slice(0, 10).map(row => ({ ...row, action_label: ACTIONS[row.action] || row.action, target_label: `${TARGETS[row.target_type] || row.target_type} #${row.target_id}` })),
            has_more: rows.length > 10
        });
    } catch (err) {
        next(err);
    }
});

// GET /api/admin/password-resets (members waiting for a code; the code itself is never sent again)
router.get('/password-resets', authenticate, authorize('admin'), async (req, res, next) => {
    try {
        res.json({ success: true, data: await openRequests() });
    } catch (err) {
        next(err);
    }
});

// POST /api/admin/password-resets/:id/issue - Makes the one-time code. This answer is the only time it can be read.
router.post('/password-resets/:id/issue', authenticate, authorize('admin'), async (req, res, next) => {
    try {
        const issued = await issueCode(Number(req.params.id) || 0, req.user.id);
        if (!issued) return res.status(404).json({ success: false, message: 'คำขอนี้หมดอายุหรือถูกใช้ไปแล้ว ให้สมาชิกส่งคำขอใหม่' });
        await logAdmin(req, 'password_issue', issued.user_id);
        res.set('Cache-Control', 'no-store').json({ success: true, code: issued.code, minutes: issued.minutes });
    } catch (err) {
        next(err);
    }
});

// PUT /api/admin/password-resets/:id/cancel - The admin could not confirm who is asking
router.put('/password-resets/:id/cancel', authenticate, authorize('admin'), async (req, res, next) => {
    try {
        const cancelled = await cancelRequest(Number(req.params.id) || 0);
        if (!cancelled) return res.status(404).json({ success: false, message: 'ไม่พบคำขอที่ยังเปิดอยู่' });
        await logAdmin(req, 'password_cancel', cancelled.user_id);
        res.json({ success: true, message: 'ยกเลิกคำขอแล้ว' });
    } catch (err) {
        next(err);
    }
});

// GET /api/admin/usage (how the website is used: totals only, never who searched or asked what)
router.get('/usage', authenticate, authorize('admin'), async (req, res, next) => {
    try {
        const recent = db.getDriver() === 'mysql' ? 'created_at >= NOW() - INTERVAL 30 DAY' : "created_at >= datetime('now', '-30 days')";
        const part = (name, condition) => `
            SUM(CASE WHEN ${condition} THEN 1 ELSE 0 END) as ${name}_all,
            SUM(CASE WHEN ${condition} AND ${recent} THEN 1 ELSE 0 END) as ${name}_recent`;
        const [logins, searches, chatbot, topSearches, emptySearches] = await Promise.all([
            db.get(`SELECT ${part('logins', "status = 'success'")},
                           COUNT(DISTINCT CASE WHEN status = 'success' THEN user_id END) as people_all,
                           COUNT(DISTINCT CASE WHEN status = 'success' AND ${recent} THEN user_id END) as people_recent
                    FROM login_history`),
            db.get(`SELECT ${part('typed', "input_type = 'text'")}, ${part('voice', "input_type = 'voice'")} FROM search_history`),
            db.get(`SELECT ${part('questions', '1 = 1')}, ${part('gemini', "source LIKE 'gemini%'")} FROM chatbot_logs`),
            db.all('SELECT query, COUNT(*) as searches FROM search_history GROUP BY query ORDER BY searches DESC, MAX(created_at) DESC LIMIT 5'),
            db.all('SELECT query, COUNT(*) as searches FROM search_history WHERE results_count = 0 GROUP BY query ORDER BY searches DESC, MAX(created_at) DESC LIMIT 5')
        ]);
        const totals = Object.fromEntries(Object.entries({ ...logins, ...searches, ...chatbot }).map(([key, value]) => [key, Number(value) || 0]));
        const terms = rows => rows.map(row => ({ query: row.query, searches: Number(row.searches) }));
        res.json({ success: true, data: { totals, top_searches: terms(topSearches), empty_searches: terms(emptySearches) } });
    } catch (err) {
        next(err);
    }
});

// GET /api/admin/tables (รายชื่อตารางและจำนวนแถว) - ปิดในระบบจริง
router.get('/tables', requireDbViewer, authenticate, authorize('admin'), async (req, res, next) => {
    try {
        const tablesInfo = [];
        for (const name of DB_VIEWER_TABLES) {
            try {
                const countRes = await db.get(`SELECT COUNT(*) as total FROM ${name}`);
                tablesInfo.push({
                    name,
                    total_rows: countRes ? countRes.total : 0
                });
            } catch (e) {
                // ตารางอาจยังไม่ถูกสร้าง ข้ามไป
            }
        }

        res.json({
            success: true,
            database_driver: db.getDriver(),
            tables: tablesInfo
        });
    } catch (err) {
        next(err);
    }
});

// GET /api/admin/table/:tableName (ดูแถวข้อมูลของตารางหนึ่ง) - ปิดในระบบจริง
router.get('/table/:tableName', requireDbViewer, authenticate, authorize('admin'), async (req, res, next) => {
    try {
        const { tableName } = req.params;

        if (!DB_VIEWER_TABLES.includes(tableName)) {
            return res.status(400).json({ success: false, message: 'ไม่อนุญาตให้เข้าถึงตารางนี้' });
        }

        const primaryKey = DB_VIEWER_PRIMARY_KEYS[tableName] || 'id';
        // ดึง 100 แถวล่าสุดก่อน (DESC + LIMIT) แล้วเรียงน้อยไปมาก (ASC) ให้แถวใหม่อยู่ท้ายสุด
        // ตารางย่อย (alias t) ต้องมีชื่อ เพราะ MySQL บังคับ ส่วน SQLite ใช้ได้ทั้งสองแบบ
        const rows = (await db.all(
            `SELECT * FROM (SELECT * FROM ${tableName} ORDER BY ${primaryKey} DESC LIMIT 100) t ORDER BY ${primaryKey} ASC`
        )).map(stripHiddenColumns);
        res.json({
            success: true,
            table: tableName,
            count: rows.length,
            data: rows
        });
    } catch (err) {
        next(err);
    }
});

// GET /api/admin/users
router.get('/users', authenticate, authorize('admin'), async (req, res, next) => {
    try {
        // Sellers whose store is still pending approval are listed under store management only
        // Closed (soft-deleted) accounts are not members any more
        const users = await db.all(`SELECT id, email, full_name, phone, role, created_at FROM users
            WHERE deleted_at IS NULL
              AND NOT EXISTS (SELECT 1 FROM stores s WHERE s.user_id = users.id AND s.verification_status = 'pending')
            ORDER BY created_at DESC`);
        res.json({ success: true, count: users.length, data: users });
    } catch (err) {
        next(err);
    }
});

// GET /api/admin/users/:id/activity - Profile, statistics and usage history of one member
router.get('/users/:id/activity', authenticate, authorize('admin'), async (req, res, next) => {
    try {
        const id = Number(req.params.id);
        if (!Number.isSafeInteger(id) || id < 1) return res.status(400).json({ success: false, message: 'รหัสสมาชิกไม่ถูกต้อง' });
        const user = await db.get(
            'SELECT id, email, full_name, phone, role, avatar_url, bio, created_at, updated_at, last_login_at FROM users WHERE id = ?', [id]);
        if (!user) return res.status(404).json({ success: false, message: 'ไม่พบสมาชิก' });

        const num = value => Number(value) || 0;
        const one = async (sql, params = [id]) => (await db.get(sql, params)) || {};

        // Buyers who applied to open a store have one too (still waiting or refused)
        const store = user.role !== 'admin' ? await db.get(`
            SELECT s.id, s.store_name, s.verification_status, s.rejection_reason, s.created_at, s.province,
                   s.support_goal_current, s.support_goal_target, COALESCE(dt.label, dt.name) as disability_name,
                   (SELECT COUNT(*) FROM products p WHERE p.store_id = s.id) as product_count,
                   (SELECT COUNT(*) FROM orders o WHERE o.store_id = s.id) as order_count,
                   (SELECT COALESCE(SUM(o.grand_total), 0) FROM orders o WHERE o.store_id = s.id AND o.status <> 'cancelled') as revenue,
                   (SELECT COUNT(*) FROM follows f WHERE f.store_id = s.id) as follower_count
            FROM stores s LEFT JOIN disability_types dt ON dt.code = s.disability_type
            WHERE s.user_id = ?`, [id]) || null : null;

        const [orders, storeOrders, reviews, tips, favorites, follows, searches, chatbot, logins, addresses, reports, complaints] = await Promise.all([
            db.all(`SELECT o.id, o.status, o.grand_total, o.tip_amount, o.payment_method, o.created_at, s.store_name,
                           (SELECT COALESCE(SUM(oi.quantity), 0) FROM order_items oi WHERE oi.order_id = o.id) as item_count
                    FROM orders o LEFT JOIN stores s ON s.id = o.store_id WHERE o.buyer_id = ? ORDER BY o.created_at DESC LIMIT 50`, [id]),
            store ? db.all(`SELECT o.id, o.status, o.grand_total, o.created_at, u.full_name as buyer_name
                            FROM orders o LEFT JOIN users u ON u.id = o.buyer_id WHERE o.store_id = ? ORDER BY o.created_at DESC LIMIT 50`, [store.id]) : [],
            db.all(`SELECT r.id, r.rating, r.comment, r.status, r.created_at, r.product_id, p.name as product_name
                    FROM reviews r LEFT JOIN products p ON p.id = r.product_id WHERE r.buyer_id = ? ORDER BY r.created_at DESC LIMIT 50`, [id]),
            db.all(`SELECT t.id, t.amount, t.order_id, t.created_at, s.store_name
                    FROM tips t LEFT JOIN stores s ON s.id = t.store_id WHERE t.buyer_id = ? ORDER BY t.created_at DESC LIMIT 50`, [id]),
            db.all(`SELECT f.product_id, f.created_at, p.name as product_name
                    FROM favorites f LEFT JOIN products p ON p.id = f.product_id WHERE f.user_id = ? ORDER BY f.created_at DESC LIMIT 50`, [id]),
            db.all(`SELECT f.store_id, f.created_at, s.store_name
                    FROM follows f LEFT JOIN stores s ON s.id = f.store_id WHERE f.buyer_id = ? ORDER BY f.created_at DESC LIMIT 50`, [id]),
            db.all('SELECT query, source, results_count, created_at FROM search_history WHERE user_id = ? ORDER BY created_at DESC LIMIT 50', [id]),
            db.all('SELECT user_message, source, created_at FROM chatbot_logs WHERE user_id = ? ORDER BY created_at DESC LIMIT 30', [id]),
            db.all('SELECT status, ip_address, user_agent, created_at FROM login_history WHERE user_id = ? ORDER BY created_at DESC LIMIT 50', [id]),
            db.all('SELECT label, recipient_name, province, is_default FROM addresses WHERE user_id = ? ORDER BY is_default DESC, id', [id]),
            db.all('SELECT target_type, target_id, reason, status, created_at FROM reports WHERE reporter_id = ? ORDER BY created_at DESC LIMIT 30', [id]),
            db.all('SELECT id, category, subject, status, created_at FROM complaints WHERE user_id = ? ORDER BY created_at DESC LIMIT 30', [id])
        ]);

        const totals = await one(`SELECT
            (SELECT COUNT(*) FROM orders WHERE buyer_id = ?) as orders,
            (SELECT COALESCE(SUM(grand_total), 0) FROM orders WHERE buyer_id = ? AND status <> 'cancelled') as spent,
            (SELECT COUNT(*) FROM reviews WHERE buyer_id = ?) as reviews,
            (SELECT COALESCE(SUM(amount), 0) FROM tips WHERE buyer_id = ?) as tips,
            (SELECT COUNT(*) FROM favorites WHERE user_id = ?) as favorites,
            (SELECT COUNT(*) FROM follows WHERE buyer_id = ?) as follows,
            (SELECT COUNT(*) FROM search_history WHERE user_id = ?) as searches,
            (SELECT COUNT(*) FROM chatbot_logs WHERE user_id = ?) as chatbot,
            (SELECT COUNT(*) FROM chat_messages WHERE sender_id = ?) as messages,
            (SELECT COUNT(*) FROM login_history WHERE user_id = ? AND status = 'success') as logins`, Array(10).fill(id));

        // One merged, newest-first timeline of everything this member did
        const timeline = [
            { type: 'register', at: user.created_at, text: 'สมัครสมาชิก' },
            ...orders.map(o => ({ type: 'order', at: o.created_at, text: `สั่งซื้อ #${o.id} จาก ${o.store_name || 'ร้านค้า'} ยอด ฿${num(o.grand_total).toLocaleString('th-TH')}`, link: null })),
            ...reviews.map(r => ({ type: 'review', at: r.created_at, text: `รีวิว ${r.rating} ดาว: ${r.product_name || 'สินค้า'}`, link: `/product-detail.html?id=${r.product_id}` })),
            ...tips.filter(t => !t.order_id).map(t => ({ type: 'tip', at: t.created_at, text: `สนับสนุนเงิน ฿${num(t.amount).toLocaleString('th-TH')} ให้ ${t.store_name || 'ร้านค้า'}` })),
            ...favorites.map(f => ({ type: 'favorite', at: f.created_at, text: `ถูกใจ ${f.product_name || 'สินค้า'}`, link: `/product-detail.html?id=${f.product_id}` })),
            ...follows.map(f => ({ type: 'follow', at: f.created_at, text: `ติดตามร้าน ${f.store_name || ''}`, link: `/store-detail.html?id=${f.store_id}` })),
            ...searches.map(q => ({ type: 'search', at: q.created_at, text: `ค้นหา "${q.query}"${q.results_count != null ? ` (พบ ${q.results_count} รายการ)` : ''}` })),
            ...chatbot.map(c => ({ type: 'chatbot', at: c.created_at, text: `ถามแชทบอท: ${String(c.user_message).slice(0, 80)}` })),
            ...logins.map(l => ({ type: 'login', at: l.created_at, text: { success: 'เข้าสู่ระบบ', wrong_password: 'เข้าสู่ระบบไม่สำเร็จ (รหัสผ่านผิด)', blocked: 'เข้าสู่ระบบไม่ได้ (ร้านยังไม่อนุมัติ)' }[l.status] || l.status })),
            ...reports.map(r => ({ type: 'report', at: r.created_at, text: `รายงานปัญหา: ${String(r.reason).slice(0, 80)}` })),
            ...complaints.map(c => ({ type: 'report', at: c.created_at, text: `ส่งเรื่องร้องเรียน #${c.id}: ${String(c.subject).slice(0, 80)}`, link: `/admin-complaints.html?id=${c.id}` }))
        ].filter(e => e.at).sort((a, b) => new Date(b.at) - new Date(a.at)).slice(0, 150);

        res.json({
            success: true,
            data: {
                user,
                store: store && { ...store, product_count: num(store.product_count), order_count: num(store.order_count), revenue: num(store.revenue), follower_count: num(store.follower_count) },
                stats: Object.fromEntries(Object.entries(totals).map(([k, v]) => [k, num(v)])),
                orders, store_orders: storeOrders, reviews, tips, favorites, follows, searches, chatbot, logins, addresses, reports, complaints, timeline
            }
        });
    } catch (err) {
        next(err);
    }
});

// User management requires server-side administrator authorization.
router.put('/users/:id', authenticate, authorize('admin'), async (req, res, next) => {
    try {
        const id = Number(req.params.id);
        const { full_name, email, phone = '' } = req.body;
        if (!Number.isSafeInteger(id) || id < 1 || typeof full_name !== 'string' || !full_name.trim() || full_name.trim().length > 100 ||
            typeof email !== 'string' || email.trim().length > 150 || (email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) ||
            typeof phone !== 'string' || cleanPhone(phone) === null) {
            return res.status(400).json({ success: false, message: 'กรุณาระบุชื่อ อีเมล และเบอร์โทรให้ถูกต้อง' });
        }
        const before = await db.get('SELECT full_name, email, phone FROM users WHERE id = ?', [id]);
        if (!before) return res.status(404).json({ success: false, message: 'ไม่พบสมาชิก' });
        // Members who signed up with LINE may have no e-mail: it stays empty, but an existing e-mail cannot be erased here
        const newEmail = email.trim() || null;
        if (!newEmail && before.email) {
            return res.status(400).json({ success: false, message: 'กรุณาระบุชื่อ อีเมล และเบอร์โทรให้ถูกต้อง' });
        }
        if (newEmail && await db.get('SELECT id FROM users WHERE email = ? AND id <> ?', [newEmail, id])) {
            return res.status(409).json({ success: false, message: 'อีเมลนี้ถูกใช้งานแล้ว' });
        }
        await db.run('UPDATE users SET full_name = ?, email = ?, phone = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?', [full_name.trim(), newEmail, cleanPhone(phone), id]);
        // Which fields, not the values: the log keeps no personal data
        const changed = [['ชื่อ', before.full_name, full_name.trim()], ['อีเมล', before.email || '', newEmail || ''], ['เบอร์โทร', before.phone || '', cleanPhone(phone) || '']]
            .filter(([, old, now]) => old !== now).map(([label]) => label);
        if (changed.length) await logAdmin(req, 'user_edit', id, `แก้: ${changed.join(', ')}`);
        res.json({ success: true, message: 'บันทึกข้อมูลสมาชิกแล้ว' });
    } catch (err) {
        if (err.code === 'ER_DUP_ENTRY' || (err.code === 'SQLITE_CONSTRAINT' && /UNIQUE/.test(err.message))) {
            return res.status(409).json({ success: false, message: 'อีเมลนี้ถูกใช้งานแล้ว' });
        }
        next(err);
    }
});

router.delete('/users/:id', authenticate, authorize('admin'), async (req, res, next) => {
    try {
        const id = Number(req.params.id);
        if (!Number.isSafeInteger(id) || id < 1) return res.status(400).json({ success: false, message: 'รหัสสมาชิกไม่ถูกต้อง' });
        const user = await db.get('SELECT id, role FROM users WHERE id = ?', [id]);
        if (!user) return res.status(404).json({ success: false, message: 'ไม่พบสมาชิก' });
        if (Number(req.user.id) === id || user.role === 'admin') {
            return res.status(403).json({ success: false, message: 'ไม่สามารถลบบัญชีผู้ดูแลระบบหรือบัญชีตนเอง' });
        }
        // Records that matter to other people (store, orders, reviews, tips) block the delete
        const count = async sql => Number((await db.get(sql, [id])).total) || 0;
        const blockers = [
            [await count('SELECT COUNT(*) as total FROM stores WHERE user_id = ?'), n => 'มีร้านค้า'],
            [await count('SELECT COUNT(*) as total FROM orders WHERE buyer_id = ?'), n => `มีคำสั่งซื้อ ${n} รายการ`],
            [await count('SELECT COUNT(*) as total FROM reviews WHERE buyer_id = ?'), n => `มีรีวิว ${n} รายการ`],
            [await count('SELECT COUNT(*) as total FROM tips WHERE buyer_id = ?'), n => `มีประวัติสนับสนุนเงิน ${n} รายการ`]
        ].filter(([n]) => n > 0).map(([n, label]) => label(n));
        if (blockers.length) {
            return res.status(409).json({ success: false, message: `ไม่สามารถลบบัญชีนี้ได้ เพราะ${blockers.join(', ')}` });
        }

        // Personal data only: clear it, then delete the account
        await db.run('DELETE FROM chat_messages WHERE sender_id = ? OR receiver_id = ?', [id, id]);
        for (const table of ['favorites', 'cart_items', 'addresses', 'matching_preferences', 'notifications', 'password_resets', 'product_questions',
                           'review_votes', 'notification_preferences', 'push_subscriptions']) {
            await db.run(`DELETE FROM ${table} WHERE user_id = ?`, [id]);
        }
        await db.run('UPDATE accessibility_feedback SET user_id = NULL WHERE user_id = ?', [id]);
        await db.run('DELETE FROM follows WHERE buyer_id = ?', [id]);
        await db.run('DELETE FROM reports WHERE reporter_id = ?', [id]);
        await db.run('DELETE FROM complaints WHERE user_id = ?', [id]);
        await db.run('UPDATE chatbot_logs SET user_id = NULL WHERE user_id = ?', [id]);
        await db.run('UPDATE bot_sessions SET user_id = NULL WHERE user_id = ?', [id]);
        await db.run('UPDATE search_history SET user_id = NULL WHERE user_id = ?', [id]);
        const result = await db.run("DELETE FROM users WHERE id = ? AND role <> 'admin'", [id]);
        if (!result.affectedRows) return res.status(404).json({ success: false, message: 'ไม่พบสมาชิก' });
        await logAdmin(req, 'user_delete', id);
        res.json({ success: true, message: 'ลบบัญชีสมาชิกแล้ว' });
    } catch (err) {
        next(err);
    }
});

// GET /api/admin/stores
router.get('/stores', authenticate, authorize('admin'), async (req, res, next) => {
    try {
        const stores = await db.all(`
            SELECT s.*, u.full_name as owner_name, u.email as owner_email, COALESCE(dt.label, dt.name) as disability_name,
                   (SELECT COUNT(*) FROM store_documents d WHERE d.store_id = s.id) as document_count
            FROM stores s
            JOIN users u ON s.user_id = u.id
            LEFT JOIN disability_types dt ON dt.code = s.disability_type
            ORDER BY s.created_at DESC
        `);
        res.json({ success: true, count: stores.length, data: stores });
    } catch (err) {
        next(err);
    }
});

// GET /api/admin/stores/:id/documents - Verification files the seller attached
router.get('/stores/:id/documents', authenticate, authorize('admin'), async (req, res, next) => {
    try {
        const storeId = Number(req.params.id);
        if (!Number.isSafeInteger(storeId) || storeId < 1) {
            return res.status(400).json({ success: false, message: 'รหัสร้านค้าไม่ถูกต้อง' });
        }
        const docs = await db.all(
            'SELECT id, doc_type, original_name, mime_type, file_size, created_at FROM store_documents WHERE store_id = ? ORDER BY id',
            [storeId]
        );
        res.json({ success: true, data: docs.map(d => ({ ...d, doc_label: DOC_TYPE_LABELS[d.doc_type] || d.doc_type })) });
    } catch (err) {
        next(err);
    }
});

// GET /api/admin/stores/:id/documents/:docId/file - Stream one document (admin only, never public)
router.get('/stores/:id/documents/:docId/file', authenticate, authorize('admin'), async (req, res, next) => {
    try {
        const doc = await db.get(
            'SELECT file_path, original_name, mime_type FROM store_documents WHERE id = ? AND store_id = ?',
            [Number(req.params.docId), Number(req.params.id)]
        );
        sendStoreDocument(res, doc);
    } catch (err) {
        next(err);
    }
});

// PUT /api/admin/stores/:id/verify
router.put('/stores/:id/verify', authenticate, authorize('admin'), async (req, res, next) => {
    try {
        const storeId = Number(req.params.id);
        const { status } = req.body;
        const reason = typeof req.body.reason === 'string' ? req.body.reason.trim() : '';

        if (!Number.isSafeInteger(storeId) || storeId < 1 || !['approved', 'rejected'].includes(status)) {
            return res.status(400).json({ success: false, message: 'รหัสร้านค้าหรือสถานะไม่ถูกต้อง' });
        }
        if (status === 'rejected' && (reason.length < 5 || reason.length > 500)) {
            return res.status(400).json({ success: false, message: 'กรุณาระบุเหตุผลที่ไม่อนุมัติ 5–500 ตัวอักษร' });
        }
        const store = await db.get(`SELECT s.id, s.user_id, s.store_name, s.verification_status, u.role as owner_role
                                    FROM stores s JOIN users u ON u.id = s.user_id WHERE s.id = ?`, [storeId]);
        if (!store) {
            return res.status(404).json({ success: false, message: 'ไม่พบร้านค้า' });
        }
        if (store.verification_status === 'closed') {
            return res.status(409).json({ success: false, message: 'เจ้าของร้านลบบัญชีแล้ว จึงเปลี่ยนสถานะร้านนี้ไม่ได้' });
        }
        await db.run('UPDATE stores SET verification_status = ?, rejection_reason = ? WHERE id = ?',
            [status, status === 'rejected' ? reason : null, storeId]);
        // A buyer who applied from their account becomes a seller only now (POST /api/auth/become-seller)
        if (status === 'approved' && store.owner_role === 'buyer') {
            await db.run("UPDATE users SET role = 'seller' WHERE id = ? AND role = 'buyer'", [store.user_id]);
        }
        await recordVerificationDecision(storeId, status, reason, req.user.id);
        await logAdmin(req, status === 'approved' ? 'store_approve' : 'store_reject', storeId, status === 'rejected' ? `${store.store_name} · เหตุผล: ${reason}` : store.store_name);
        if (status === 'rejected') {
            await notify(store.user_id, {
                type: 'store_rejected',
                title: store.verification_status === 'approved' ? 'ร้านค้าของคุณถูกระงับ' : 'คำขอเปิดร้านค้าไม่ผ่านการอนุมัติ',
                message: `เหตุผล: ${reason}`,
                link: store.owner_role === 'buyer' ? '/profile.html' : '/login.html'
            });
        }
        if (status === 'approved' && store.verification_status !== 'approved') {
            await notify(store.user_id, {
                type: 'store_approved',
                title: 'ร้านค้าของคุณได้รับการอนุมัติแล้ว',
                message: `ยินดีต้อนรับ ${store.store_name} สู่ตลาดใจ เริ่มลงสินค้าได้เลย`,
                link: '/seller-dashboard.html'
            });
        }
        res.json({ success: true, message: `อัปเดตสถานะการยืนยันตัวตนร้านค้าเป็น ${status === 'approved' ? 'อนุมัติแล้ว' : 'ระงับ / ไม่อนุมัติ'} เรียบร้อยแล้ว` });
    } catch (err) {
        next(err);
    }
});

// GET /api/admin/products - Every product, including ones hidden by the seller or removed by an admin
router.get('/products', authenticate, authorize('admin'), async (req, res, next) => {
    try {
        const products = await db.all(`
            SELECT p.id, p.name, p.price, p.stock, p.image_url, p.is_active, p.removed_by_admin, p.removal_reason, p.removed_at, p.created_at,
                   s.id as store_id, s.store_name, u.full_name as owner_name, c.name as category_name,
                   (SELECT COUNT(*) FROM order_items oi WHERE oi.product_id = p.id) as order_count,
                   (SELECT COUNT(*) FROM reports rp WHERE rp.target_type = 'product' AND rp.target_id = p.id) as report_count
            FROM products p
            LEFT JOIN stores s ON s.id = p.store_id
            LEFT JOIN users u ON u.id = s.user_id
            LEFT JOIN categories c ON c.id = p.category_id
            ORDER BY p.removed_by_admin ASC, report_count DESC, p.created_at DESC
        `);
        res.json({
            success: true,
            data: products.map(p => ({
                ...p, price: Number(p.price), stock: Number(p.stock), is_active: Boolean(Number(p.is_active)),
                removed_by_admin: Boolean(Number(p.removed_by_admin)), order_count: Number(p.order_count) || 0, report_count: Number(p.report_count) || 0
            }))
        });
    } catch (err) {
        next(err);
    }
});

// PUT /api/admin/products/:id/remove - Take a product off the marketplace (e.g. illegal goods).
// The row stays so past orders keep their history; the seller cannot put it back on sale.
router.put('/products/:id/remove', authenticate, authorize('admin'), async (req, res, next) => {
    try {
        const id = Number(req.params.id);
        const reason = typeof req.body.reason === 'string' ? req.body.reason.trim() : '';
        if (!Number.isSafeInteger(id) || id < 1) return res.status(400).json({ success: false, message: 'รหัสสินค้าไม่ถูกต้อง' });
        if (reason.length < 5 || reason.length > 500) {
            return res.status(400).json({ success: false, message: 'กรุณาระบุเหตุผลที่นำสินค้าออก 5–500 ตัวอักษร' });
        }
        const product = await db.get(
            'SELECT p.id, p.name, s.user_id as owner_id FROM products p LEFT JOIN stores s ON s.id = p.store_id WHERE p.id = ?', [id]);
        if (!product) return res.status(404).json({ success: false, message: 'ไม่พบสินค้า' });

        await db.run('UPDATE products SET is_active = 0, removed_by_admin = 1, removal_reason = ?, removed_at = CURRENT_TIMESTAMP WHERE id = ?', [reason, id]);
        await db.run('DELETE FROM cart_items WHERE product_id = ?', [id]);
        await db.run(`UPDATE reports SET status = 'resolved' WHERE target_type = 'product' AND target_id = ? AND status IN ('pending', 'reviewing')`, [id]);
        await notify(product.owner_id, {
            type: 'product_removed',
            title: `สินค้า "${product.name}" ถูกนำออกจากตลาดใจ`,
            message: `เหตุผล: ${reason}`,
            link: '/seller-dashboard.html'
        });
        await logAdmin(req, 'product_remove', id, `${product.name} · เหตุผล: ${reason}`);
        res.json({ success: true, message: `นำ "${product.name}" ออกจากเว็บไซต์แล้ว และแจ้งผู้ขายเรียบร้อย` });
    } catch (err) {
        next(err);
    }
});

// PUT /api/admin/products/:id/restore - Undo an admin removal (the product goes back on sale)
router.put('/products/:id/restore', authenticate, authorize('admin'), async (req, res, next) => {
    try {
        const id = Number(req.params.id);
        const product = await db.get(
            'SELECT p.id, p.name, p.removed_by_admin, s.user_id as owner_id FROM products p LEFT JOIN stores s ON s.id = p.store_id WHERE p.id = ?', [id]);
        if (!product) return res.status(404).json({ success: false, message: 'ไม่พบสินค้า' });
        if (!Number(product.removed_by_admin)) return res.status(400).json({ success: false, message: 'สินค้านี้ไม่ได้ถูกนำออกโดยผู้ดูแลระบบ' });
        await db.run('UPDATE products SET is_active = 1, removed_by_admin = 0, removal_reason = NULL, removed_at = NULL WHERE id = ?', [id]);
        await notify(product.owner_id, {
            type: 'product_restored',
            title: `สินค้า "${product.name}" กลับมาแสดงบนตลาดใจแล้ว`,
            message: 'ผู้ดูแลระบบตรวจสอบและคืนสถานะสินค้าเรียบร้อย',
            link: `/product-detail.html?id=${id}`
        });
        await logAdmin(req, 'product_restore', id, product.name);
        res.json({ success: true, message: `คืนสถานะ "${product.name}" แล้ว` });
    } catch (err) {
        next(err);
    }
});

// DELETE /api/admin/products/:id - Permanent delete, only for products nobody has ordered
// (deleting an ordered product would also erase those orders' line items)
router.delete('/products/:id', authenticate, authorize('admin'), async (req, res, next) => {
    try {
        const id = Number(req.params.id);
        const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim() : '';
        const product = await db.get(
            'SELECT p.id, p.name, s.user_id as owner_id FROM products p LEFT JOIN stores s ON s.id = p.store_id WHERE p.id = ?', [id]);
        if (!product) return res.status(404).json({ success: false, message: 'ไม่พบสินค้า' });
        const ordered = await db.get('SELECT COUNT(*) as total FROM order_items WHERE product_id = ?', [id]);
        if (Number(ordered.total) > 0) {
            return res.status(409).json({ success: false, message: `ลบถาวรไม่ได้ เพราะมีคำสั่งซื้อ ${ordered.total} รายการอ้างอิงสินค้านี้ ใช้ "นำสินค้าออก" แทน` });
        }
        const reviewed = await db.get('SELECT COUNT(*) as total FROM reviews WHERE product_id = ?', [id]);
        if (Number(reviewed.total) > 0) {
            return res.status(409).json({ success: false, message: `ลบถาวรไม่ได้ เพราะมีรีวิว ${reviewed.total} รายการอ้างอิงสินค้านี้ ใช้ "นำสินค้าออก" แทน` });
        }
        const modelFiles = await model3d.modelFilesFor(id);
        await db.run('DELETE FROM products WHERE id = ?', [id]);
        await model3d.discardModels(id, modelFiles);
        await notify(product.owner_id, {
            type: 'product_removed',
            title: `สินค้า "${product.name}" ถูกลบโดยผู้ดูแลระบบ`,
            message: reason ? `เหตุผล: ${reason}` : 'ติดต่อผู้ดูแลระบบหากมีข้อสงสัย',
            link: '/seller-dashboard.html'
        });
        await logAdmin(req, 'product_delete', id, reason ? `${product.name} · เหตุผล: ${reason}` : product.name);
        res.json({ success: true, message: `ลบ "${product.name}" ถาวรแล้ว` });
    } catch (err) {
        next(err);
    }
});

// GET /api/admin/reviews - Every review on the platform (including hidden ones)
router.get('/reviews', authenticate, authorize('admin'), async (req, res, next) => {
    try {
        const reviews = await db.all(`
            SELECT r.id, r.product_id, r.buyer_id, r.rating, r.comment, r.seller_reply, r.seller_replied_at,
                   COALESCE(r.status, 'approved') as status, r.created_at,
                   p.name as product_name, p.image_url as product_image,
                   s.id as store_id, s.store_name,
                   u.full_name as buyer_name, u.email as buyer_email, u.avatar_url as buyer_avatar,
                   (SELECT COUNT(*) FROM reports rp WHERE rp.target_type = 'review' AND rp.target_id = r.id) as report_count
            FROM reviews r
            LEFT JOIN products p ON p.id = r.product_id
            LEFT JOIN stores s ON s.id = p.store_id
            LEFT JOIN users u ON u.id = r.buyer_id
            ORDER BY r.created_at DESC, r.id DESC
        `);
        res.json({
            success: true,
            data: reviews.map(r => ({ ...r, rating: Number(r.rating), report_count: Number(r.report_count) || 0 }))
        });
    } catch (err) {
        next(err);
    }
});

// PUT /api/admin/reviews/:id/status - Show (approved) or hide (hidden) a review on the public site
router.put('/reviews/:id/status', authenticate, authorize('admin'), async (req, res, next) => {
    try {
        const reviewId = Number(req.params.id);
        const { status } = req.body;
        if (!Number.isSafeInteger(reviewId) || reviewId < 1 || !['approved', 'hidden'].includes(status)) {
            return res.status(400).json({ success: false, message: 'รหัสรีวิวหรือสถานะไม่ถูกต้อง' });
        }
        if (!await db.get('SELECT id FROM reviews WHERE id = ?', [reviewId])) {
            return res.status(404).json({ success: false, message: 'ไม่พบรีวิว' });
        }
        await db.run('UPDATE reviews SET status = ? WHERE id = ?', [status, reviewId]);
        await logAdmin(req, status === 'hidden' ? 'review_hide' : 'review_show', reviewId);
        res.json({ success: true, message: status === 'hidden' ? 'ซ่อนรีวิวจากหน้าเว็บไซต์แล้ว' : 'แสดงรีวิวบนหน้าเว็บไซต์แล้ว' });
    } catch (err) {
        next(err);
    }
});

// DELETE /api/admin/reviews/:id - Remove a review permanently
router.delete('/reviews/:id', authenticate, authorize('admin'), async (req, res, next) => {
    try {
        const reviewId = Number(req.params.id);
        if (!Number.isSafeInteger(reviewId) || reviewId < 1) {
            return res.status(400).json({ success: false, message: 'รหัสรีวิวไม่ถูกต้อง' });
        }
        const result = await db.run('DELETE FROM reviews WHERE id = ?', [reviewId]);
        if (!result.affectedRows) {
            return res.status(404).json({ success: false, message: 'ไม่พบรีวิว' });
        }
        await logAdmin(req, 'review_delete', reviewId);
        res.json({ success: true, message: 'ลบรีวิวเรียบร้อยแล้ว' });
    } catch (err) {
        next(err);
    }
});

module.exports = router;
