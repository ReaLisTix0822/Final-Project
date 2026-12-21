const jwt = require('jsonwebtoken');
const crypto = require('crypto');
const db = require('../config/database');
const { lastResetAt } = require('../services/passwordReset');

// ===== JWT_SECRET =====
// ห้ามมีค่าสำรองที่เขียนไว้ในโค้ด: ถ้าไม่ตั้งค่า / ตั้งสั้นไป / ใช้ค่าตัวอย่าง
//   - production: ไม่ยอมเริ่มเซิร์ฟเวอร์
//   - development: เตือน แล้วใช้ค่าสุ่มชั่วคราว (หมดอายุเมื่อรีสตาร์ท ต้องล็อกอินใหม่)
const JWT_MIN_SECRET_LENGTH = 32;
const KNOWN_INSECURE_SECRETS = new Set([
    'super_secret_jwt_inclusive_marketplace_key_2026'   // ค่าเดิมที่หลุดอยู่ใน repo / .env.example
]);

const getJwtSecret = () => {
    const secret = (process.env.JWT_SECRET || '').trim();

    let problem = null;
    if (!secret) {
        problem = 'ยังไม่ได้ตั้งค่า JWT_SECRET';
    } else if (KNOWN_INSECURE_SECRETS.has(secret)) {
        problem = 'JWT_SECRET เป็นค่าตัวอย่างที่เปิดเผยอยู่ใน repo';
    } else if (secret.length < JWT_MIN_SECRET_LENGTH) {
        problem = `JWT_SECRET สั้นเกินไป (ต้องอย่างน้อย ${JWT_MIN_SECRET_LENGTH} ตัวอักษร)`;
    }

    if (!problem) return secret;

    if (process.env.NODE_ENV === 'production') {
        throw new Error(
            `${problem} — เซิร์ฟเวอร์ไม่ยอมเริ่มในโหมด production\n` +
            'สร้างค่าสุ่มด้วย: node -e "console.log(require(\'crypto\').randomBytes(48).toString(\'hex\'))"\n' +
            'แล้วใส่ใน .env เป็น JWT_SECRET=<ค่าที่ได้>'
        );
    }

    console.warn(`⚠️  ${problem} — ใช้ค่าสุ่มชั่วคราวแทน (รีสตาร์ทแล้วต้องล็อกอินใหม่)`);
    return crypto.randomBytes(48).toString('hex');
};

const JWT_SECRET = getJwtSecret();

const SELLER_STATUS_MESSAGES = {
    pending: 'บัญชีผู้ขายของคุณอยู่ระหว่างรอผู้ดูแลระบบตรวจสอบและอนุมัติ จึงยังเข้าสู่ระบบไม่ได้',
    rejected: 'บัญชีผู้ขายของคุณไม่ผ่านการอนุมัติหรือถูกระงับ กรุณาติดต่อผู้ดูแลระบบ'
};

// Message for a seller whose store is not approved (includes the admin's reason when rejected)
const sellerStatusMessage = store => {
    const status = store ? store.verification_status : 'pending';
    const base = SELLER_STATUS_MESSAGES[status] || SELLER_STATUS_MESSAGES.pending;
    return status === 'rejected' && store.rejection_reason ? `${base} (เหตุผล: ${store.rejection_reason})` : base;
};

const authenticate = async (req, res, next) => {
    try {
        const authHeader = req.headers.authorization;
        if (!authHeader || !authHeader.startsWith('Bearer ')) {
            return res.status(401).json({ success: false, message: 'กรุณาเข้าสู่ระบบก่อนทำรายการ' });
        }

        const token = authHeader.split(' ')[1];
        const decoded = jwt.verify(token, JWT_SECRET, { algorithms: ['HS256'] });

        const user = await db.get('SELECT id, email, full_name, role, phone, avatar_url, deleted_at FROM users WHERE id = ?', [decoded.id]);
        // Closed (soft-deleted) accounts: old tokens stop working at once
        if (!user || user.deleted_at) {
            return res.status(401).json({ success: false, message: 'ไม่พบบัญชีผู้ใช้งานในระบบ' });
        }
        delete user.deleted_at;
        // "Forgot password" was used: everyone who signed in before that must sign in again
        const resetAt = await lastResetAt(user.id);
        if (resetAt && decoded.iat < resetAt) {
            return res.status(401).json({ success: false, message: 'รหัสผ่านถูกตั้งใหม่แล้ว กรุณาเข้าสู่ระบบอีกครั้ง' });
        }

        req.user = user;

        // If seller, attach store details
        if (user.role === 'seller') {
            const store = await db.get('SELECT * FROM stores WHERE user_id = ?', [user.id]);
            req.store = store || null;
            // Stores waiting for (or refused) admin approval cannot use the account yet
            const status = store ? store.verification_status : 'pending';
            if (status !== 'approved') {
                return res.status(403).json({ success: false, verification_status: status, message: sellerStatusMessage(store) });
            }
        }

        next();
    } catch (err) {
        return res.status(401).json({ success: false, message: 'เซสชันหมดอายุหรือโทเคนไม่ถูกต้อง', error: err.message });
    }
};

const authorize = (...roles) => {
    return (req, res, next) => {
        if (!req.user || !roles.includes(req.user.role)) {
            return res.status(403).json({ 
                success: false, 
                message: `คุณไม่มีสิทธิ์เข้าถึงส่วนนี้ (ต้องการสิทธิ์: ${roles.join(', ')})` 
            });
        }
        next();
    };
};

// For routes that also serve guests: the user id from a valid token, otherwise null
const optionalUserId = req => {
    const header = req.headers.authorization || '';
    if (!header.startsWith('Bearer ')) return null;
    try {
        return jwt.verify(header.split(' ')[1], JWT_SECRET, { algorithms: ['HS256'] }).id || null;
    } catch (e) {
        return null;
    }
};

module.exports = { authenticate, authorize, optionalUserId, JWT_SECRET, SELLER_STATUS_MESSAGES, sellerStatusMessage };
