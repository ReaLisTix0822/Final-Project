// Site content that admins write: frequently asked questions (table faqs) shown on /help.html,
// and the notice bar on the home page (table site_announcements)
const express = require('express');
const router = express.Router();
const db = require('../config/database');
const { authenticate, authorize, optionalUserId } = require('../middleware/auth');
const { logAdmin } = require('../services/adminLog');

const badRequest = message => Object.assign(new Error(message), { status: 400 });
const readId = value => { const id = Number(value); if (!Number.isSafeInteger(id) || id < 1) throw badRequest('รหัสไม่ถูกต้อง'); return id; };
const readText = (value, label, min, max) => {
    const text = typeof value === 'string' ? value.trim() : '';
    if (text.length < min || text.length > max) throw badRequest(`${label}ต้องมี ${min}–${max.toLocaleString('th-TH')} ตัวอักษร`);
    return text;
};

async function isAdmin(req) {
    const id = await optionalUserId(req);
    if (!id) return false;
    const user = await db.get('SELECT role FROM users WHERE id = ? AND deleted_at IS NULL', [id]);
    return user?.role === 'admin';
}

function readFaq(body) {
    const order = Number(body.sort_order ?? 0);
    return {
        category: readText(body.category, 'หมวด', 1, 50),
        question: readText(body.question, 'คำถาม', 5, 200),
        answer: readText(body.answer, 'คำตอบ', 5, 3000),
        sort_order: Number.isInteger(order) && order >= 0 && order <= 9999 ? order : 0,
        is_published: body.is_published === false || body.is_published === 0 || body.is_published === '0' ? 0 : 1
    };
}

// GET /api/content/faqs - Published questions, by category then order. ?all=1 adds drafts for admins.
router.get('/faqs', async (req, res, next) => {
    try {
        const all = req.query.all === '1' && await isAdmin(req);
        const rows = await db.all(`
            SELECT faq_id, category, question, answer, sort_order, is_published, updated_at
            FROM faqs ${all ? '' : 'WHERE is_published = 1'}
            ORDER BY category, sort_order, faq_id`);
        res.json({ success: true, data: rows.map(row => ({ ...row, is_published: Boolean(Number(row.is_published)) })) });
    } catch (err) {
        next(err);
    }
});

// POST /api/content/faqs - Admins
router.post('/faqs', authenticate, authorize('admin'), async (req, res, next) => {
    try {
        const faq = readFaq(req.body);
        const result = await db.run(
            'INSERT INTO faqs (category, question, answer, sort_order, is_published) VALUES (?, ?, ?, ?, ?)',
            [faq.category, faq.question, faq.answer, faq.sort_order, faq.is_published]);
        await logAdmin(req, 'faq_create', result.insertId, faq.question.slice(0, 80));
        res.status(201).json({ success: true, message: 'เพิ่มคำถามแล้ว', data: { faq_id: result.insertId, ...faq } });
    } catch (err) {
        next(err);
    }
});

// PUT /api/content/faqs/:id - Admins
router.put('/faqs/:id', authenticate, authorize('admin'), async (req, res, next) => {
    try {
        const id = readId(req.params.id);
        const faq = readFaq(req.body);
        const result = await db.run(
            'UPDATE faqs SET category = ?, question = ?, answer = ?, sort_order = ?, is_published = ?, updated_at = CURRENT_TIMESTAMP WHERE faq_id = ?',
            [faq.category, faq.question, faq.answer, faq.sort_order, faq.is_published, id]);
        if (!result.affectedRows) return res.status(404).json({ success: false, message: 'ไม่พบคำถามนี้' });
        await logAdmin(req, 'faq_edit', id, faq.question.slice(0, 80));
        res.json({ success: true, message: 'บันทึกคำถามแล้ว' });
    } catch (err) {
        next(err);
    }
});

// DELETE /api/content/faqs/:id - Admins
router.delete('/faqs/:id', authenticate, authorize('admin'), async (req, res, next) => {
    try {
        const id = readId(req.params.id);
        const row = await db.get('SELECT question FROM faqs WHERE faq_id = ?', [id]);
        if (!row) return res.status(404).json({ success: false, message: 'ไม่พบคำถามนี้' });
        await db.run('DELETE FROM faqs WHERE faq_id = ?', [id]);
        await logAdmin(req, 'faq_delete', id, row.question.slice(0, 80));
        res.json({ success: true, message: 'ลบคำถามแล้ว' });
    } catch (err) {
        next(err);
    }
});

// ---------- Home page notice (site_announcements) ----------
const SAFE_LINK = /^(\/(?!\/)|https:\/\/)/;
const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Bangkok' });   // YYYY-MM-DD in Thailand
const dateText = value => value instanceof Date ? value.toLocaleDateString('en-CA') : (value ? String(value).slice(0, 10) : null);
const readDate = (value, label, optional) => {
    if (optional && (value === undefined || value === null || value === '')) return null;
    const text = typeof value === 'string' ? value.trim() : '';
    if (!/^\d{4}-\d{2}-\d{2}$/.test(text) || Number.isNaN(Date.parse(text))) throw badRequest(`${label}ไม่ถูกต้อง`);
    return text;
};

function readAnnouncement(body) {
    const message = readText(body.message, 'ข้อความประกาศ', 5, 200);
    const link = typeof body.link_url === 'string' ? body.link_url.trim() : '';
    if (link && (!SAFE_LINK.test(link) || link.length > 255 || /\s/.test(link))) {
        throw badRequest('ลิงก์ต้องเป็นหน้าในเว็บนี้ (ขึ้นต้นด้วย /) หรือเว็บที่ขึ้นต้นด้วย https://');
    }
    const startsOn = readDate(body.starts_on ?? today(), 'วันเริ่ม', false);
    const endsOn = readDate(body.ends_on, 'วันสิ้นสุด', true);
    if (endsOn && endsOn < startsOn) throw badRequest('วันสิ้นสุดต้องไม่ก่อนวันเริ่ม');
    return { message, link_url: link || null, starts_on: startsOn, ends_on: endsOn, is_active: body.is_active === false || body.is_active === 0 ? 0 : 1 };
}

const announcementRow = row => row && ({ ...row, starts_on: dateText(row.starts_on), ends_on: dateText(row.ends_on), is_active: Boolean(Number(row.is_active)) });

// GET /api/content/announcement - The newest notice that runs today, or null
router.get('/announcement', async (req, res, next) => {
    try {
        const day = today();
        const row = await db.get(`
            SELECT announcement_id, message, link_url FROM site_announcements
            WHERE is_active = 1 AND starts_on <= ? AND (ends_on IS NULL OR ends_on >= ?)
            ORDER BY announcement_id DESC LIMIT 1`, [day, day]);
        res.json({ success: true, data: row || null });
    } catch (err) {
        next(err);
    }
});

// GET /api/content/announcements - Admins: every notice
router.get('/announcements', authenticate, authorize('admin'), async (req, res, next) => {
    try {
        const rows = await db.all(`SELECT announcement_id, message, link_url, starts_on, ends_on, is_active, created_at
            FROM site_announcements ORDER BY announcement_id DESC LIMIT 200`);
        res.json({ success: true, data: rows.map(announcementRow), today: today() });
    } catch (err) {
        next(err);
    }
});

router.post('/announcements', authenticate, authorize('admin'), async (req, res, next) => {
    try {
        const a = readAnnouncement(req.body);
        const result = await db.run(
            'INSERT INTO site_announcements (message, link_url, starts_on, ends_on, is_active, created_by) VALUES (?, ?, ?, ?, ?, ?)',
            [a.message, a.link_url, a.starts_on, a.ends_on, a.is_active, req.user.id]);
        await logAdmin(req, 'announcement_create', result.insertId, a.message.slice(0, 80));
        res.status(201).json({ success: true, message: 'เพิ่มประกาศแล้ว', data: { announcement_id: result.insertId, ...a } });
    } catch (err) {
        next(err);
    }
});

router.put('/announcements/:id', authenticate, authorize('admin'), async (req, res, next) => {
    try {
        const id = readId(req.params.id);
        const a = readAnnouncement(req.body);
        const result = await db.run(
            'UPDATE site_announcements SET message = ?, link_url = ?, starts_on = ?, ends_on = ?, is_active = ? WHERE announcement_id = ?',
            [a.message, a.link_url, a.starts_on, a.ends_on, a.is_active, id]);
        if (!result.affectedRows) return res.status(404).json({ success: false, message: 'ไม่พบประกาศนี้' });
        await logAdmin(req, 'announcement_edit', id, a.message.slice(0, 80));
        res.json({ success: true, message: 'บันทึกประกาศแล้ว' });
    } catch (err) {
        next(err);
    }
});

router.delete('/announcements/:id', authenticate, authorize('admin'), async (req, res, next) => {
    try {
        const id = readId(req.params.id);
        const row = await db.get('SELECT message FROM site_announcements WHERE announcement_id = ?', [id]);
        if (!row) return res.status(404).json({ success: false, message: 'ไม่พบประกาศนี้' });
        await db.run('DELETE FROM site_announcements WHERE announcement_id = ?', [id]);
        await logAdmin(req, 'announcement_delete', id, row.message.slice(0, 80));
        res.json({ success: true, message: 'ลบประกาศแล้ว' });
    } catch (err) {
        next(err);
    }
});

module.exports = router;
