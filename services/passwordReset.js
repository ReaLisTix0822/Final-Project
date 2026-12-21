// "Forgot password", two ways:
//   1. by e-mail (the usual way): a 6-digit code is mailed at once (contact_by 'auto_email', services/mailer.js)
//   2. through an admin (fallback, e.g. no access to the mailbox): the member asks, an admin checks who is asking
//      (phone call, SMS or e-mail) and hands over a one-time code.
// Either code then sets a new password (resetPassword).
const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const db = require('../config/database');
const { notify } = require('./notificationService');
const mailer = require('./mailer');

const VALID_MINUTES = 30;
const MAX_ATTEMPTS = 5;
const CODE_LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';      // no 0/O, 1/I/L: the code is read out on the phone
const NOT_EXPIRED = 'expires_at > CURRENT_TIMESTAMP';
const OPEN = `(pr.status = 'requested' OR (pr.status = 'issued' AND pr.${NOT_EXPIRED}))`;
const ADMIN_OPEN = `pr.contact_by <> 'auto_email' AND ${OPEN}`;   // e-mailed codes are not requests for an admin
const EMAIL_VALID_MINUTES = 15;
const EMAIL_RESEND_SECONDS = 60;
const EMAIL_MAX_PER_HOUR = 5;
const IP_MAX = 10, IP_WINDOW_MS = 10 * 60 * 1000;
const ipTries = new Map();
const since = seconds => db.getDriver() === 'mysql' ? `NOW() - INTERVAL ${seconds} SECOND` : `datetime('now', '-${seconds} seconds')`;
const CONTACT_WAYS = ['call', 'sms', 'email'];      // sms: for members who cannot hear or speak on the phone, email: for members without a phone number (an admin writes from their own mailbox)
const cleanCode = value => String(value || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
const unknownHash = bcrypt.hashSync(crypto.randomBytes(16).toString('hex'), 10);

// Does nothing for an unknown e-mail, an admin or a member who is already waiting. The caller answers the same in every case.
async function requestReset(email, contactBy = 'call') {
    const user = await db.get("SELECT id FROM users WHERE email = ? AND deleted_at IS NULL AND role <> 'admin'", [email]);
    if (!user) return;
    const created = await db.withTransaction(async () => {
        await db.run('UPDATE users SET id = id WHERE id = ?', [user.id]);      // two clicks at once wait for each other
        const open = await db.get(`SELECT pr.reset_id FROM password_resets pr WHERE pr.user_id = ? AND ${ADMIN_OPEN}`, [user.id]);
        if (open) {
            await db.run('UPDATE password_resets SET contact_by = ? WHERE reset_id = ?', [contactBy, open.reset_id]);      // asked again with another choice
            return false;
        }
        await db.run("UPDATE password_resets SET status = 'cancelled', code_hash = NULL WHERE user_id = ? AND status = 'issued'", [user.id]);
        await db.run('INSERT INTO password_resets (user_id, contact_by) VALUES (?, ?)', [user.id, contactBy]);
        return true;
    });
    if (!created) return;
    for (const admin of await db.all("SELECT id FROM users WHERE role = 'admin' AND deleted_at IS NULL")) {
        await notify(admin.id, {
            type: 'password_reset',
            title: 'มีสมาชิกขอตั้งรหัสผ่านใหม่',
            message: 'ยืนยันตัวตนสมาชิกก่อนออกรหัส',
            link: '/admin-users.html#password-resets'
        });
    }
}

const openRequests = () => db.all(`
    SELECT pr.reset_id, pr.user_id, pr.status, pr.contact_by, pr.requested_at, pr.expires_at, u.full_name, u.email, u.phone, u.role
    FROM password_resets pr JOIN users u ON u.id = pr.user_id
    WHERE ${ADMIN_OPEN} AND u.deleted_at IS NULL ORDER BY pr.requested_at, pr.reset_id`);

// Returns { code, user_id } once, or null when the request is no longer open. Asking again replaces the old code.
async function issueCode(resetId, adminId) {
    const code = Array.from({ length: 8 }, () => CODE_LETTERS[crypto.randomInt(CODE_LETTERS.length)]).join('');
    const expires = db.getDriver() === 'mysql' ? `NOW() + INTERVAL ${VALID_MINUTES} MINUTE` : `datetime('now', '+${VALID_MINUTES} minutes')`;
    const saved = await db.run(`
        UPDATE password_resets SET status = 'issued', code_hash = ?, attempts = 0, issued_by = ?, expires_at = ${expires}
        WHERE reset_id = ? AND (status = 'requested' OR (status = 'issued' AND ${NOT_EXPIRED}))`, [await bcrypt.hash(code, 10), adminId, resetId]);
    if (!saved.affectedRows) return null;
    const { user_id } = await db.get('SELECT user_id FROM password_resets WHERE reset_id = ?', [resetId]);
    return { code: `${code.slice(0, 4)}-${code.slice(4)}`, user_id, minutes: VALID_MINUTES };
}

async function cancelRequest(resetId) {
    const saved = await db.run("UPDATE password_resets SET status = 'cancelled', code_hash = NULL WHERE reset_id = ? AND status IN ('requested', 'issued')", [resetId]);
    return saved.affectedRows ? db.get('SELECT user_id FROM password_resets WHERE reset_id = ?', [resetId]) : null;
}

// ---------- 1. by e-mail ----------
// Per place (IP): at most 10 asks in 10 minutes. false = refuse with 429
function ipAllowed(ip) {
    const now = Date.now();
    const recent = (ipTries.get(ip) || []).filter(t => now - t < IP_WINDOW_MS);
    if (recent.length >= IP_MAX) { ipTries.set(ip, recent); return false; }
    recent.push(now);
    ipTries.set(ip, recent);
    return true;
}

function resetLimits() {
    ipTries.clear();
}

function codeMail(to, code) {
    const lines = [
        `รหัสสำหรับตั้งรหัสผ่านใหม่ของคุณคือ ${code}`,
        `ใช้ได้ ${EMAIL_VALID_MINUTES} นาที กรอกรหัสนี้ในหน้า "ลืมรหัสผ่าน" ของตลาดใจ`,
        'ถ้าคุณไม่ได้ขอตั้งรหัสผ่านใหม่ ไม่ต้องทำอะไร รหัสผ่านเดิมยังใช้ได้ตามปกติ',
        'อย่าบอกรหัสนี้กับใคร ทีมงานตลาดใจจะไม่ขอรหัสนี้จากคุณ'
    ];
    const html = `<!DOCTYPE html><html lang="th"><body style="font-family:Sarabun,Tahoma,sans-serif;font-size:18px;line-height:1.6;color:#1f2a1a;">
<p>${lines[0].replace(code, '')}</p>
<p style="font-size:32px;font-weight:700;letter-spacing:8px;color:#2f4f1f;margin:16px 0;">${code}</p>
${lines.slice(1).map(l => `<p>${l}</p>`).join('')}
<p style="color:#4b5544;">ตลาดใจ</p></body></html>`;
    return { to, subject: 'รหัสสำหรับตั้งรหัสผ่านใหม่ ตลาดใจ', text: lines.join('\n') + '\n\nตลาดใจ', html };
}

// Mails a new 6-digit code. Does nothing (quietly) for an unknown e-mail, an admin, within 60 seconds of the last
// code, or after 5 codes in an hour. The caller answers the same in every case.
async function emailCode(email) {
    const user = await db.get("SELECT id, email FROM users WHERE email = ? AND deleted_at IS NULL AND role <> 'admin'", [email]);
    if (!user) return false;
    const code = String(crypto.randomInt(0, 1000000)).padStart(6, '0');
    const hash = await bcrypt.hash(code, 10);
    const expires = db.getDriver() === 'mysql' ? `NOW() + INTERVAL ${EMAIL_VALID_MINUTES} MINUTE` : `datetime('now', '+${EMAIL_VALID_MINUTES} minutes')`;
    const created = await db.withTransaction(async () => {
        await db.run('UPDATE users SET id = id WHERE id = ?', [user.id]);      // two clicks at once wait for each other
        const recent = await db.get(`SELECT
                SUM(CASE WHEN requested_at > ${since(EMAIL_RESEND_SECONDS)} THEN 1 ELSE 0 END) AS last_minute,
                COUNT(*) AS last_hour
            FROM password_resets WHERE user_id = ? AND contact_by = 'auto_email' AND requested_at > ${since(3600)}`, [user.id]);
        if (Number(recent?.last_minute) > 0 || Number(recent?.last_hour) >= EMAIL_MAX_PER_HOUR) return false;
        await db.run("UPDATE password_resets SET status = 'cancelled', code_hash = NULL WHERE user_id = ? AND contact_by = 'auto_email' AND status = 'issued'", [user.id]);
        await db.run(`INSERT INTO password_resets (user_id, status, contact_by, code_hash, attempts, expires_at)
            VALUES (?, 'issued', 'auto_email', ?, 0, ${expires})`, [user.id, hash]);
        return true;
    });
    if (created) await mailer.send(codeMail(user.email, code));
    return created;
}

// ---------- checking a code (both ways) ----------
// The newest live code of this e-mail. One try is counted before the code is compared, so many guesses at the same
// time do not get extra tries. Returns the row when the code is right, otherwise null.
async function tryCode(email, code) {
    const row = await db.get(`
        SELECT pr.reset_id, pr.user_id, pr.code_hash FROM password_resets pr JOIN users u ON u.id = pr.user_id
        WHERE u.email = ? AND u.deleted_at IS NULL AND pr.status = 'issued' AND pr.${NOT_EXPIRED} AND pr.attempts < ?
        ORDER BY pr.reset_id DESC LIMIT 1`, [email, MAX_ATTEMPTS]);
    const counted = row && (await db.run(`UPDATE password_resets SET attempts = attempts + 1
        WHERE reset_id = ? AND status = 'issued' AND attempts < ?`, [row.reset_id, MAX_ATTEMPTS])).affectedRows;
    const right = await bcrypt.compare(cleanCode(code), counted ? row.code_hash : unknownHash);      // always the same work
    if (!counted || !right) {
        if (counted) await db.run("UPDATE password_resets SET status = 'cancelled', code_hash = NULL WHERE reset_id = ? AND status = 'issued' AND attempts >= ?", [row.reset_id, MAX_ATTEMPTS]);
        return null;
    }
    return row;
}

// Step "กรอกรหัสยืนยัน": is the code right? Does not use the code up, and a right code gives its try back
async function checkCode(email, code) {
    const row = await tryCode(email, code);
    if (!row) return false;
    await db.run("UPDATE password_resets SET attempts = attempts - 1 WHERE reset_id = ? AND attempts > 0", [row.reset_id]);
    return true;
}

// true when the code was right and the new password is saved
async function resetPassword(email, code, newPassword) {
    const row = await tryCode(email, code);
    if (!row) return false;
    const hash = await bcrypt.hash(newPassword, 10);
    return db.withTransaction(async () => {
        const used = await db.run("UPDATE password_resets SET status = 'used', code_hash = NULL, used_at = CURRENT_TIMESTAMP WHERE reset_id = ? AND status = 'issued' AND code_hash = ?", [row.reset_id, row.code_hash]);
        if (!used.affectedRows) return false;
        await db.run('UPDATE users SET password_hash = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?', [hash, row.user_id]);
        return true;
    });
}

// When the password was last reset, in seconds like the "iat" of a token (null = never)
async function lastResetAt(userId) {
    const seconds = db.getDriver() === 'mysql' ? 'UNIX_TIMESTAMP(MAX(used_at))' : "CAST(strftime('%s', MAX(used_at)) AS INTEGER)";
    const row = await db.get(`SELECT ${seconds} AS at FROM password_resets WHERE user_id = ? AND status = 'used'`, [userId]);
    return row && row.at ? Number(row.at) : null;
}

module.exports = { CONTACT_WAYS, EMAIL_VALID_MINUTES, EMAIL_RESEND_SECONDS, requestReset, openRequests, issueCode, cancelRequest, emailCode, checkCode, resetPassword, lastResetAt, ipAllowed, resetLimits };
