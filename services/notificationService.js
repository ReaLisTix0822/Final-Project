const db = require('../config/database');

const ORDER_STATUS_LABELS = {
    pending: 'รอการชำระเงิน',
    paid: 'ชำระเงินแล้ว / รอดำเนินการ',
    processing: 'ร้านค้ากำลังเตรียมสินค้า',
    preparing: 'ร้านค้ากำลังเตรียมสินค้า',
    shipped: 'กำลังจัดส่งโดยบริษัทขนส่ง',
    delivered: 'จัดส่งสำเร็จเรียบร้อย',
    completed: 'จัดส่งสำเร็จเรียบร้อย',
    cancelled: 'ยกเลิกคำสั่งซื้อ'
};

// Notification settings (table notification_preferences). Types that are not listed here, such as
// store_approved or password_reset, are about the account itself and cannot be switched off.
const PREF_CATEGORIES = {
    orders: ['order_new', 'order_status', 'order', 'tip'],
    messages: ['chat'],
    stores: ['store_announcement', 'new_product'],
    reviews: ['review', 'question']
};

function categoryOf(type) {
    return Object.keys(PREF_CATEGORIES).find(category => PREF_CATEGORIES[category].includes(type)) || null;
}

// { orders: { in_app, push }, ... } - a category without a saved row is fully on
async function getPreferences(userId) {
    const prefs = Object.fromEntries(Object.keys(PREF_CATEGORIES).map(category => [category, { in_app: true, push: true }]));
    const rows = await db.all('SELECT category, in_app, push FROM notification_preferences WHERE user_id = ?', [userId]);
    for (const row of rows) {
        if (prefs[row.category]) prefs[row.category] = { in_app: Boolean(Number(row.in_app)), push: Boolean(Number(row.push)) };
    }
    return prefs;
}

async function wantsInApp(userId, type) {
    const category = categoryOf(type);
    if (!category) return true;
    const row = await db.get('SELECT in_app FROM notification_preferences WHERE user_id = ? AND category = ?', [userId, category]);
    return !row || Boolean(Number(row.in_app));
}

// Create a notification. Never throws: a failed notification must not break the main action.
async function notify(userId, { type, title, message = '', link = null }) {
    if (!userId) return;
    try {
        const prefs = categoryOf(type) ? (await getPreferences(userId))[categoryOf(type)] : { in_app: true, push: false };
        // Push to the member's devices for orders only (not awaited, so it never slows or breaks the action)
        if (categoryOf(type) === 'orders' && prefs.push) {
            require('./pushService').sendPush(userId, { title, body: message, url: link || '/' }).catch(() => {});
        }
        if (!prefs.in_app) return;
        await db.run(
            'INSERT INTO notifications (user_id, type, title, message, link, is_read) VALUES (?, ?, ?, ?, ?, 0)',
            [userId, type, title, message, link]
        );
    } catch (err) {
        console.warn('[Notification] Create failed:', err.message);
    }
}

// One unread notification per chat thread: refresh it instead of stacking a new row per message
async function notifyChat(userId, { title, message, link }) {
    if (!userId) return;
    try {
        if (!(await wantsInApp(userId, 'chat'))) return;
        const existing = await db.get(
            'SELECT id FROM notifications WHERE user_id = ? AND type = ? AND link = ? AND is_read = 0',
            [userId, 'chat', link]
        );
        if (existing) {
            await db.run(
                'UPDATE notifications SET title = ?, message = ?, created_at = CURRENT_TIMESTAMP WHERE id = ?',
                [title, message, existing.id]
            );
        } else {
            await notify(userId, { type: 'chat', title, message, link });
        }
    } catch (err) {
        console.warn('[Notification] Chat notify failed:', err.message);
    }
}

module.exports = { notify, notifyChat, ORDER_STATUS_LABELS, PREF_CATEGORIES, categoryOf, getPreferences };
