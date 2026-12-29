// Reports about pages that are hard to use (table accessibility_feedback).
// Anyone may send one, signed in or not, from the accessibility menu. Admins read them and set a status.
const express = require('express');
const router = express.Router();
const db = require('../config/database');
const { authenticate, authorize, optionalUserId } = require('../middleware/auth');
const { logAdmin } = require('../services/adminLog');

const CATEGORIES = ['visual', 'hearing', 'motor', 'cognitive', 'other'];
const STATUSES = ['new', 'in_progress', 'resolved'];
const STATUS_LABELS = { new: 'ใหม่', in_progress: 'กำลังแก้ไข', resolved: 'แก้ไขแล้ว' };
const LIMIT = 5;                       // reports per IP address
const WINDOW_MS = 10 * 60 * 1000;      // in 10 minutes
const recent = new Map();              // ip -> times of recent reports (memory only, cleared on restart)

const badRequest = message => Object.assign(new Error(message), { status: 400 });

function tooMany(ip) {
    const now = Date.now();
    const times = (recent.get(ip) || []).filter(time => now - time < WINDOW_MS);
    if (times.length >= LIMIT) {
        recent.set(ip, times);
        return true;
    }
    times.push(now);
    recent.set(ip, times);
    if (recent.size > 5000) for (const [key, list] of recent) if (!list.some(time => now - time < WINDOW_MS)) recent.delete(key);
    return false;
}

// Only a path on this site is kept, such as "/cart.html?x=1". Anything else is saved as "/"
function readPageUrl(value) {
    const url = typeof value === 'string' ? value.trim() : '';
    return /^\/(?!\/)/.test(url) && url.length <= 255 ? url : '/';
}

// POST /api/accessibility-feedback { category, description, page_url }
router.post('/', async (req, res, next) => {
    try {
        const category = req.body.category;
        if (!CATEGORIES.includes(category)) throw badRequest('กรุณาเลือกประเภทของปัญหา');
        const description = typeof req.body.description === 'string' ? req.body.description.trim() : '';
        if (description.length < 10 || description.length > 1000) throw badRequest('กรุณาเล่าปัญหา 10–1,000 ตัวอักษร เช่น ปุ่มไหน ใช้อุปกรณ์อะไร');
        if (tooMany(req.ip)) {
            return res.status(429).json({ success: false, message: 'ส่งรายงานหลายครั้งเกินไป กรุณารอ 10 นาทีแล้วลองใหม่' });
        }
        const userId = await optionalUserId(req) || null;
        const result = await db.run(
            'INSERT INTO accessibility_feedback (user_id, category, page_url, description) VALUES (?, ?, ?, ?)',
            [userId, category, readPageUrl(req.body.page_url), description]);
        res.status(201).json({ success: true, message: 'ขอบคุณที่แจ้ง ทีมงานจะตรวจสอบและแก้ไขโดยเร็ว', data: { feedback_id: result.insertId } });
    } catch (err) {
        next(err);
    }
});

// GET /api/accessibility-feedback - Admins: the latest 200
router.get('/', authenticate, authorize('admin'), async (req, res, next) => {
    try {
        const data = await db.all(`
            SELECT f.feedback_id, f.category, f.page_url, f.description, f.status, f.created_at, f.updated_at,
                   u.full_name, u.email
            FROM accessibility_feedback f LEFT JOIN users u ON u.id = f.user_id
            ORDER BY f.feedback_id DESC LIMIT 200`);
        res.json({ success: true, data });
    } catch (err) {
        next(err);
    }
});

// PUT /api/accessibility-feedback/:id { status } - Admins
router.put('/:id', authenticate, authorize('admin'), async (req, res, next) => {
    try {
        const id = Number(req.params.id);
        if (!Number.isSafeInteger(id) || id < 1) throw badRequest('รหัสไม่ถูกต้อง');
        if (!STATUSES.includes(req.body.status)) throw badRequest('สถานะไม่ถูกต้อง');
        const result = await db.run(
            'UPDATE accessibility_feedback SET status = ?, updated_at = CURRENT_TIMESTAMP WHERE feedback_id = ?', [req.body.status, id]);
        if (!result.affectedRows) return res.status(404).json({ success: false, message: 'ไม่พบรายงานนี้' });
        await logAdmin(req, 'feedback_update', id, `สถานะ: ${STATUS_LABELS[req.body.status]}`);
        res.json({ success: true, message: 'บันทึกสถานะแล้ว' });
    } catch (err) {
        next(err);
    }
});

router.resetLimits = () => recent.clear();
module.exports = router;
module.exports.resetLimits = router.resetLimits;
