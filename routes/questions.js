// Public questions and answers on the product page (table product_questions)
const express = require('express');
const router = express.Router();
const db = require('../config/database');
const { authenticate, authorize, optionalUserId } = require('../middleware/auth');
const { notify } = require('../services/notificationService');
const { logAdmin } = require('../services/adminLog');

const MAX_WAITING = 3;       // unanswered questions of one member on one product
const badRequest = message => Object.assign(new Error(message), { status: 400 });
const readId = value => { const id = Number(value); if (!Number.isSafeInteger(id) || id < 1) throw badRequest('รหัสไม่ถูกต้อง'); return id; };
const readText = (value, label, min, max) => {
    const text = typeof value === 'string' ? value.trim() : '';
    if (text.length < min || text.length > max) throw badRequest(`${label}ต้องมี ${min}–${max.toLocaleString('th-TH')} ตัวอักษร`);
    return text;
};
const getProduct = id => db.get(`
    SELECT p.id, p.name, p.is_active, p.store_id, s.user_id AS owner_id, s.store_name, s.verification_status
    FROM products p JOIN stores s ON s.id = p.store_id WHERE p.id = ?`, [id]);
const onSale = product => Number(product.is_active) && product.verification_status === 'approved';

// GET /api/questions?product_id=1 - Everyone. Hidden questions are sent to admins only.
router.get('/', async (req, res, next) => {
    try {
        const product = await getProduct(readId(req.query.product_id));
        const viewerId = await optionalUserId(req);
        const viewer = viewerId && await db.get('SELECT id, role FROM users WHERE id = ? AND deleted_at IS NULL', [viewerId]);
        const admin = viewer?.role === 'admin';
        const owner = Boolean(viewer && product && Number(product.owner_id) === Number(viewer.id));
        if (!product || (!onSale(product) && !admin && !owner)) return res.status(404).json({ success: false, message: 'ไม่พบสินค้านี้' });

        const rows = await db.all(`
            SELECT q.question_id, q.question, q.answer, q.answered_at, q.is_hidden, q.created_at, u.full_name
            FROM product_questions q JOIN users u ON u.id = q.user_id
            WHERE q.product_id = ? ${admin ? '' : 'AND q.is_hidden = 0'}
            ORDER BY q.question_id DESC LIMIT 100`, [product.id]);
        res.json({
            success: true,
            // Anyone can read this page: the first name is enough
            data: rows.map(({ full_name, ...row }) => ({ ...row, is_hidden: Boolean(Number(row.is_hidden)), asker: String(full_name || '').trim().split(/\s+/)[0] || 'สมาชิก' })),
            store_name: product.store_name,
            can_ask: !owner && !admin,
            can_answer: owner,
            can_hide: admin
        });
    } catch (err) {
        next(err);
    }
});

// POST /api/questions { product_id, question }
router.post('/', authenticate, authorize('buyer', 'seller'), async (req, res, next) => {
    try {
        const productId = readId(req.body.product_id);
        const question = readText(req.body.question, 'คำถาม', 5, 500);
        const product = await getProduct(productId);
        if (!product || !onSale(product)) return res.status(404).json({ success: false, message: 'ไม่พบสินค้านี้' });
        if (Number(product.owner_id) === Number(req.user.id)) return res.status(403).json({ success: false, message: 'นี่คือสินค้าของร้านคุณ จึงถามเองไม่ได้' });

        const saved = await db.withTransaction(async () => {
            await db.run('UPDATE users SET id = id WHERE id = ?', [req.user.id]);      // two clicks at once wait for each other
            const waiting = await db.get('SELECT COUNT(*) AS n FROM product_questions WHERE product_id = ? AND user_id = ? AND answer IS NULL AND is_hidden = 0', [productId, req.user.id]);
            if (Number(waiting.n) >= MAX_WAITING) return false;
            await db.run('INSERT INTO product_questions (product_id, user_id, question) VALUES (?, ?, ?)', [productId, req.user.id, question]);
            return true;
        });
        if (!saved) return res.status(409).json({ success: false, message: `คุณมีคำถามที่รอคำตอบของสินค้านี้ ${MAX_WAITING} ข้อแล้ว กรุณารอร้านค้าตอบก่อน` });

        await notify(product.owner_id, {
            type: 'question',
            title: `มีคำถามใหม่เกี่ยวกับ "${product.name}"`,
            message: question.length > 100 ? `${question.slice(0, 100)}…` : question,
            link: `/product-detail.html?id=${productId}#questions`
        });
        res.status(201).json({ success: true, message: 'ส่งคำถามแล้ว ร้านค้าจะตอบในหน้านี้' });
    } catch (err) {
        next(err);
    }
});

// PUT /api/questions/:id/answer { answer } - Only the store that sells the product; sending it again edits the answer
router.put('/:id/answer', authenticate, authorize('seller'), async (req, res, next) => {
    try {
        const id = readId(req.params.id);
        const answer = readText(req.body.answer, 'คำตอบ', 2, 1000);
        const row = await db.get(`SELECT q.question_id, q.user_id, q.answer, q.is_hidden, q.product_id, p.name, p.store_id
            FROM product_questions q JOIN products p ON p.id = q.product_id WHERE q.question_id = ?`, [id]);
        if (!row || Number(row.is_hidden)) return res.status(404).json({ success: false, message: 'ไม่พบคำถามนี้' });
        if (!req.store || Number(row.store_id) !== Number(req.store.id)) return res.status(403).json({ success: false, message: 'ตอบได้เฉพาะคำถามของสินค้าในร้านคุณ' });

        await db.run('UPDATE product_questions SET answer = ?, answered_by = ?, answered_at = CURRENT_TIMESTAMP WHERE question_id = ?', [answer, req.user.id, id]);
        if (!row.answer) {
            await notify(row.user_id, {
                type: 'question',
                title: `ร้านค้าตอบคำถามของคุณเกี่ยวกับ "${row.name}"`,
                message: answer.length > 100 ? `${answer.slice(0, 100)}…` : answer,
                link: `/product-detail.html?id=${row.product_id}#questions`
            });
        }
        res.json({ success: true, message: row.answer ? 'แก้ไขคำตอบแล้ว' : 'ส่งคำตอบแล้ว' });
    } catch (err) {
        next(err);
    }
});

// PUT /api/questions/:id/hidden { hidden: true | false } - Admin hides a question with its answer, or shows it again
router.put('/:id/hidden', authenticate, authorize('admin'), async (req, res, next) => {
    try {
        const id = readId(req.params.id);
        if (typeof req.body.hidden !== 'boolean') throw badRequest('กรุณาระบุว่าจะซ่อนหรือแสดงคำถาม');
        const row = await db.get('SELECT product_id FROM product_questions WHERE question_id = ?', [id]);
        if (!row) return res.status(404).json({ success: false, message: 'ไม่พบคำถามนี้' });
        await db.run('UPDATE product_questions SET is_hidden = ? WHERE question_id = ?', [req.body.hidden ? 1 : 0, id]);
        await logAdmin(req, req.body.hidden ? 'question_hide' : 'question_show', id, `สินค้า #${row.product_id}`);
        res.json({ success: true, message: req.body.hidden ? 'ซ่อนคำถามแล้ว' : 'แสดงคำถามแล้ว' });
    } catch (err) {
        next(err);
    }
});

module.exports = router;
