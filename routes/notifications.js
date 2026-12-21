const express = require('express');
const router = express.Router();
const db = require('../config/database');
const { authenticate } = require('../middleware/auth');
const { PREF_CATEGORIES, getPreferences } = require('../services/notificationService');
const push = require('../services/pushService');

router.use(authenticate);

// GET /api/notifications - Latest notifications + unread count of current user
router.get('/', async (req, res, next) => {
    try {
        const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 20, 1), 50);
        const data = await db.all(
            `SELECT id, type, title, message, link, is_read, created_at
             FROM notifications WHERE user_id = ?
             ORDER BY created_at DESC, id DESC LIMIT ${limit}`,
            [req.user.id]
        );
        const unread = await db.get('SELECT COUNT(*) as count FROM notifications WHERE user_id = ? AND is_read = 0', [req.user.id]);

        res.json({
            success: true,
            unread_count: Number(unread.count),
            data: data.map(n => ({ ...n, is_read: Boolean(Number(n.is_read)) }))
        });
    } catch (err) {
        next(err);
    }
});

// GET /api/notifications/preferences - Which kinds of notification this member wants (notification_preferences)
router.get('/preferences', async (req, res, next) => {
    try {
        res.json({ success: true, data: await getPreferences(req.user.id) });
    } catch (err) {
        next(err);
    }
});

// PUT /api/notifications/preferences { category, in_app, push }
router.put('/preferences', async (req, res, next) => {
    try {
        const { category } = req.body;
        if (!Object.hasOwn(PREF_CATEGORIES, category || '')) {
            return res.status(400).json({ success: false, message: 'ไม่พบหมวดการแจ้งเตือนนี้' });
        }
        const inApp = req.body.in_app === false ? 0 : 1;
        const push = req.body.push === false ? 0 : 1;
        const saved = await db.run('UPDATE notification_preferences SET in_app = ?, push = ? WHERE user_id = ? AND category = ?', [inApp, push, req.user.id, category]);
        if (!saved.affectedRows) {
            try {
                await db.run('INSERT INTO notification_preferences (user_id, category, in_app, push) VALUES (?, ?, ?, ?)', [req.user.id, category, inApp, push]);
            } catch (err) {
                // Two saves at once: the UNIQUE key keeps one row, so update it
                if (!/duplicate|unique/i.test(`${err.code} ${err.message}`)) throw err;
                await db.run('UPDATE notification_preferences SET in_app = ?, push = ? WHERE user_id = ? AND category = ?', [inApp, push, req.user.id, category]);
            }
        }
        res.json({ success: true, message: 'บันทึกการตั้งค่าการแจ้งเตือนแล้ว', data: await getPreferences(req.user.id) });
    } catch (err) {
        next(err);
    }
});

// GET /api/notifications/push/key - The public key a browser needs to subscribe (no key = push is off)
router.get('/push/key', (req, res) => {
    res.json({ success: true, data: { enabled: push.pushEnabled(), publicKey: push.publicKey() } });
});

const readEndpoint = value => {
    const endpoint = typeof value === 'string' ? value.trim() : '';
    return /^https:\/\/[^\s]+$/.test(endpoint) && endpoint.length <= 500 ? endpoint : null;
};

// POST /api/notifications/push/subscribe { endpoint, keys: { p256dh, auth } } - This device gets push
router.post('/push/subscribe', async (req, res, next) => {
    try {
        const endpoint = readEndpoint(req.body.endpoint);
        const p256dh = typeof req.body.keys?.p256dh === 'string' ? req.body.keys.p256dh.trim() : '';
        const auth = typeof req.body.keys?.auth === 'string' ? req.body.keys.auth.trim() : '';
        if (!endpoint || !p256dh || !auth || p256dh.length > 255 || auth.length > 255) {
            return res.status(400).json({ success: false, message: 'ข้อมูลการสมัครรับแจ้งเตือนของเบราว์เซอร์ไม่ถูกต้อง' });
        }
        const agent = String(req.get('user-agent') || '').slice(0, 255);
        // One row per device. A device that signs in as someone else now belongs to them.
        const moved = await db.run('UPDATE push_subscriptions SET user_id = ?, p256dh = ?, auth = ?, user_agent = ? WHERE endpoint = ?', [req.user.id, p256dh, auth, agent, endpoint]);
        const exists = moved.affectedRows || await db.get('SELECT subscription_id FROM push_subscriptions WHERE endpoint = ?', [endpoint]);
        if (!exists) {
            try {
                await db.run('INSERT INTO push_subscriptions (user_id, endpoint, p256dh, auth, user_agent) VALUES (?, ?, ?, ?, ?)', [req.user.id, endpoint, p256dh, auth, agent]);
            } catch (err) {
                if (!/duplicate|unique/i.test(`${err.code} ${err.message}`)) throw err;
                await db.run('UPDATE push_subscriptions SET user_id = ?, p256dh = ?, auth = ? WHERE endpoint = ?', [req.user.id, p256dh, auth, endpoint]);
            }
        }
        res.status(201).json({ success: true, message: 'เปิดแจ้งเตือนบนเครื่องนี้แล้ว' });
    } catch (err) {
        next(err);
    }
});

// DELETE /api/notifications/push/subscribe { endpoint } - Stop push on this device (only your own)
router.delete('/push/subscribe', async (req, res, next) => {
    try {
        const endpoint = readEndpoint(req.body.endpoint);
        if (!endpoint) return res.status(400).json({ success: false, message: 'ข้อมูลเครื่องไม่ถูกต้อง' });
        await db.run('DELETE FROM push_subscriptions WHERE endpoint = ? AND user_id = ?', [endpoint, req.user.id]);
        res.json({ success: true, message: 'ปิดแจ้งเตือนบนเครื่องนี้แล้ว' });
    } catch (err) {
        next(err);
    }
});

// POST /api/notifications/read-all - Mark all as read
router.post('/read-all', async (req, res, next) => {
    try {
        await db.run('UPDATE notifications SET is_read = 1 WHERE user_id = ? AND is_read = 0', [req.user.id]);
        res.json({ success: true });
    } catch (err) {
        next(err);
    }
});

// POST /api/notifications/:id/read - Mark one as read
router.post('/:id/read', async (req, res, next) => {
    try {
        const notificationId = parseInt(req.params.id, 10);
        if (!notificationId) {
            return res.status(400).json({ success: false, message: 'หมายเลขการแจ้งเตือนไม่ถูกต้อง' });
        }
        await db.run('UPDATE notifications SET is_read = 1 WHERE id = ? AND user_id = ?', [notificationId, req.user.id]);
        res.json({ success: true });
    } catch (err) {
        next(err);
    }
});

module.exports = router;
