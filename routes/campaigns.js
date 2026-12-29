const express = require('express');
const router = express.Router();
const db = require('../config/database');
const { PUBLIC_DISABILITY_SQL } = require('../services/consent');
const { logAdmin } = require('../services/adminLog');
const { authenticate, authorize, optionalUserId } = require('../middleware/auth');

const ENDED_SQL = 'CASE WHEN c.end_date < CURRENT_DATE THEN 1 ELSE 0 END';

// DATE columns arrive as a Date from MariaDB and as text from SQLite
function dayText(value) {
    if (!(value instanceof Date)) return String(value || '').slice(0, 10);
    const two = n => String(n).padStart(2, '0');
    return `${value.getFullYear()}-${two(value.getMonth() + 1)}-${two(value.getDate())}`;
}

const badRequest = message => Object.assign(new Error(message), { status: 400 });

// The same checks for a new campaign and for an edited one
function readCampaign(body = {}) {
    const text = (key, label, max) => {
        const value = typeof body[key] === 'string' ? body[key].trim() : '';
        if (!value) throw badRequest(`กรุณากรอก${label}`);
        if (value.length > max) throw badRequest(`${label}ยาวเกิน ${max} ตัวอักษร`);
        return value;
    };
    const day = (key, label) => {
        const value = text(key, label, 10);
        const date = new Date(`${value}T00:00:00Z`);
        if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value) throw badRequest(`${label}ไม่ถูกต้อง`);
        return value;
    };
    const campaign = {
        title: text('title', 'ชื่อแคมเปญ', 200),
        description: text('description', 'รายละเอียดกิจกรรม', 10000),
        location: text('location', 'สถานที่จัดงาน', 200),
        start_date: day('start_date', 'วันที่เริ่มต้น'),
        end_date: day('end_date', 'วันที่สิ้นสุด'),
        image_url: text('image_url', 'รูปภาพแบนเนอร์', 2000)
    };
    if (campaign.end_date < campaign.start_date) throw badRequest('วันที่สิ้นสุดต้องไม่ก่อนวันที่เริ่มต้น');
    if (!/^(https?:\/\/|\/(?!\/))/i.test(campaign.image_url)) throw badRequest('ลิงก์รูปภาพต้องขึ้นต้นด้วย https:// หรือเป็นไฟล์ที่อัปโหลดในเว็บ');
    return campaign;
}

// GET /api/campaigns
router.get('/', async (req, res, next) => {
    try {
        const campaigns = await db.all(`
            SELECT 
                c.*,
                ${ENDED_SQL} as has_ended,
                COUNT(DISTINCT cp.store_id) as participating_stores_count
            FROM campaigns c
            LEFT JOIN campaign_participants cp ON c.id = cp.campaign_id AND cp.status = 'approved'
            WHERE c.is_active = 1
            GROUP BY c.id
            ORDER BY has_ended ASC, c.start_date ASC   -- campaigns that are still open come first
        `);
        res.json({ success: true, count: campaigns.length, data: campaigns });
    } catch (err) {
        next(err);
    }
});

// GET /api/campaigns/manage (Admin: every campaign, also the closed ones)
router.get('/manage', authenticate, authorize('admin'), async (req, res, next) => {
    try {
        const campaigns = await db.all(`
            SELECT c.*, ${ENDED_SQL} as has_ended,
                   (SELECT COUNT(*) FROM campaign_participants cp WHERE cp.campaign_id = c.id AND cp.status = 'approved') as participating_stores_count
            FROM campaigns c
            ORDER BY c.start_date DESC, c.id DESC
        `);
        res.json({
            success: true,
            data: campaigns.map(c => ({
                ...c,
                start_date: dayText(c.start_date),
                end_date: dayText(c.end_date),
                is_active: Number(c.is_active),
                has_ended: Number(c.has_ended),
                participating_stores_count: Number(c.participating_stores_count)
            }))
        });
    } catch (err) {
        next(err);
    }
});

// GET /api/campaigns/:id
router.get('/:id', async (req, res, next) => {
    try {
        const campaignId = parseInt(req.params.id, 10);
        const campaign = await db.get('SELECT * FROM campaigns WHERE id = ?', [campaignId]);
        // A closed campaign is only visible to admins
        const viewerId = campaign && !Number(campaign.is_active) && await optionalUserId(req);
        const viewer = viewerId && await db.get('SELECT role FROM users WHERE id = ?', [viewerId]);
        if (!campaign || (!Number(campaign.is_active) && viewer?.role !== 'admin')) {
            return res.status(404).json({ success: false, message: 'ไม่พบแคมเปญนี้' });
        }

        const participants = await db.all(`
            SELECT 
                cp.booth_number,
                cp.status as participant_status,
                s.id, s.store_name, ${PUBLIC_DISABILITY_SQL} as disability_type, s.province, s.craft_technique,
                s.avatar_image, s.cover_image,
                COALESCE(dt.label, dt.name) as disability_name,
                u.full_name as owner_name,
                u.avatar_url as owner_avatar_url,
                (SELECT COUNT(*) FROM products p WHERE p.store_id = s.id AND p.is_active = 1) as product_count
            FROM campaign_participants cp
            JOIN stores s ON cp.store_id = s.id
            JOIN users u ON s.user_id = u.id
            LEFT JOIN disability_types dt ON dt.code = ${PUBLIC_DISABILITY_SQL}
            WHERE cp.campaign_id = ? AND cp.status = 'approved'
            ORDER BY cp.booth_number ASC
        `, [campaignId]);

        // Products from the stores that join this campaign
        const products = participants.length === 0 ? [] : await db.all(`
            SELECT p.id, p.name, p.price, p.image_url, p.model_3d_url, p.store_id, s.store_name
            FROM products p
            JOIN stores s ON p.store_id = s.id
            WHERE p.is_active = 1 AND p.store_id IN (${participants.map(() => '?').join(', ')})
            ORDER BY p.is_featured DESC, p.created_at DESC
            LIMIT 8
        `, participants.map(pt => pt.id));

        res.json({
            success: true,
            data: {
                ...campaign,
                participants: participants.map(pt => ({ ...pt, product_count: Number(pt.product_count) })),
                products: products.map(pr => ({ ...pr, price: Number(pr.price) }))
            }
        });
    } catch (err) {
        next(err);
    }
});

// POST /api/campaigns/:id/join (Seller join campaign)
router.post('/:id/join', authenticate, authorize('seller', 'admin'), async (req, res, next) => {
    try {
        const campaignId = parseInt(req.params.id, 10);
        if (!req.store) {
            return res.status(400).json({ success: false, message: 'ไม่พบข้อมูลร้านค้าของคุณ' });
        }

        const campaign = await db.get(`SELECT c.is_active, ${ENDED_SQL} as has_ended FROM campaigns c WHERE c.id = ?`, [campaignId]);
        if (!campaign || !Number(campaign.is_active)) {
            return res.status(404).json({ success: false, message: 'ไม่พบแคมเปญนี้ หรือผู้ดูแลระบบปิดแคมเปญแล้ว' });
        }
        if (Number(campaign.has_ended)) {
            return res.status(409).json({ success: false, message: 'กิจกรรมนี้จบแล้ว ไม่เปิดรับสมัครบูธ' });
        }

        const existing = await db.get('SELECT * FROM campaign_participants WHERE campaign_id = ? AND store_id = ?', [campaignId, req.store.id]);
        if (existing) {
            return res.status(400).json({ success: false, message: 'ร้านค้าของคุณได้สมัครเข้าร่วมแคมเปญนี้แล้ว' });
        }

        const boothNumber = `B-${Math.floor(10 + Math.random() * 90)}`;

        await db.run(`
            INSERT INTO campaign_participants (campaign_id, store_id, status, booth_number)
            VALUES (?, ?, 'approved', ?)
        `, [campaignId, req.store.id, boothNumber]);

        res.json({ success: true, message: `สมัครเข้าร่วมงานสำเร็จ! หมายเลขบูธของคุณคือ ${boothNumber}` });
    } catch (err) {
        next(err);
    }
});

// POST /api/campaigns (Admin create campaign)
router.post('/', authenticate, authorize('admin'), async (req, res, next) => {
    try {
        const campaign = readCampaign(req.body);
        const eventType = ['online', 'offline', 'both'].includes(req.body.event_type) ? req.body.event_type : 'both';
        const result = await db.run(`
            INSERT INTO campaigns (title, description, location, start_date, end_date, image_url, event_type, is_active)
            VALUES (?, ?, ?, ?, ?, ?, ?, 1)
        `, [...Object.values(campaign), eventType]);

        const newCamp = await db.get('SELECT * FROM campaigns WHERE id = ?', [result.insertId]);
        await logAdmin(req, 'campaign_create', result.insertId, campaign.title);
        res.status(201).json({ success: true, message: 'สร้างแคมเปญใหม่สำเร็จ', data: newCamp });
    } catch (err) {
        next(err);
    }
});

// PUT /api/campaigns/:id (Admin edits a campaign)
router.put('/:id', authenticate, authorize('admin'), async (req, res, next) => {
    try {
        const campaignId = parseInt(req.params.id, 10);
        const campaign = readCampaign(req.body);
        if (!await db.get('SELECT id FROM campaigns WHERE id = ?', [campaignId])) {
            return res.status(404).json({ success: false, message: 'ไม่พบแคมเปญนี้' });
        }
        await db.run('UPDATE campaigns SET title = ?, description = ?, location = ?, start_date = ?, end_date = ?, image_url = ? WHERE id = ?',
            [...Object.values(campaign), campaignId]);
        await logAdmin(req, 'campaign_edit', campaignId, campaign.title);
        res.json({ success: true, message: 'บันทึกการแก้ไขแคมเปญเรียบร้อยแล้ว' });
    } catch (err) {
        next(err);
    }
});

// PUT /api/campaigns/:id/status (Admin closes or reopens a campaign). Nothing is deleted: stores that joined stay on record.
router.put('/:id/status', authenticate, authorize('admin'), async (req, res, next) => {
    try {
        const campaignId = parseInt(req.params.id, 10);
        if (typeof req.body.is_active !== 'boolean') throw badRequest('กรุณาระบุสถานะของแคมเปญ');
        const campaign = await db.get('SELECT title FROM campaigns WHERE id = ?', [campaignId]);
        if (!campaign) {
            return res.status(404).json({ success: false, message: 'ไม่พบแคมเปญนี้' });
        }
        await db.run('UPDATE campaigns SET is_active = ? WHERE id = ?', [req.body.is_active ? 1 : 0, campaignId]);
        await logAdmin(req, req.body.is_active ? 'campaign_open' : 'campaign_close', campaignId, campaign.title);
        res.json({ success: true, message: req.body.is_active ? 'เปิดแคมเปญอีกครั้งแล้ว' : 'ปิดแคมเปญเรียบร้อยแล้ว' });
    } catch (err) {
        next(err);
    }
});

module.exports = router;
