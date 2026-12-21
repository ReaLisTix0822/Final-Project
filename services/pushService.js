// Push notifications on the member's own device (table push_subscriptions), sent with web-push.
// Works only when VAPID keys are in .env. Never throws: a failed push must not break an order or a reply.
const db = require('../config/database');

let webpush = null;
try { webpush = require('web-push'); } catch (err) { webpush = null; }

let configured = false;
let forced = null;      // tests: pretend the keys are there (or not)
let sender = null;      // tests: replaces webpush.sendNotification

function pushEnabled() {
    if (forced !== null) return forced;
    return Boolean(webpush && process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY);
}

function publicKey() {
    return pushEnabled() ? (process.env.VAPID_PUBLIC_KEY || '') : '';
}

function send(subscription, payload) {
    if (sender) return sender(subscription, payload);
    if (!configured) {
        webpush.setVapidDetails(process.env.VAPID_SUBJECT || 'mailto:admin@example.invalid', process.env.VAPID_PUBLIC_KEY, process.env.VAPID_PRIVATE_KEY);
        configured = true;
    }
    return webpush.sendNotification(subscription, payload, { TTL: 60 * 60 });
}

// Send to every device of the member. Returns how many were delivered.
// A device the browser says is gone (404 / 410) is removed.
async function sendPush(userId, { title, body = '', url = '/' }) {
    if (!userId || !pushEnabled()) return 0;
    let sent = 0;
    try {
        const devices = await db.all('SELECT subscription_id, endpoint, p256dh, auth FROM push_subscriptions WHERE user_id = ?', [userId]);
        const safeUrl = typeof url === 'string' && /^\/(?!\/)/.test(url) ? url : '/';
        const payload = JSON.stringify({ title: String(title || 'ตลาดใจ').slice(0, 120), body: String(body || '').slice(0, 240), url: safeUrl });
        for (const device of devices) {
            try {
                await send({ endpoint: device.endpoint, keys: { p256dh: device.p256dh, auth: device.auth } }, payload);
                sent++;
            } catch (err) {
                if (err && (err.statusCode === 404 || err.statusCode === 410)) {
                    await db.run('DELETE FROM push_subscriptions WHERE subscription_id = ?', [device.subscription_id]).catch(() => {});
                } else {
                    console.warn('[Push] Send failed:', err && (err.statusCode || err.message));
                }
            }
        }
    } catch (err) {
        console.warn('[Push] Failed:', err.message);
    }
    return sent;
}

module.exports = {
    pushEnabled,
    publicKey,
    sendPush,
    setSender(fn) { sender = fn; if (!fn) forced = null; },
    forceEnabled(value) { forced = value; }
};
