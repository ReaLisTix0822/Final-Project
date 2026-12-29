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

// A sign-in token. It carries the account's session_version: changing the password raises that number, which ends
// every token made before. `user` must be a users row read before the password check.
const signToken = user => {
    if (user.session_version === undefined) throw new Error('signToken needs users.session_version');
    return jwt.sign({ id: user.id, email: user.email, role: user.role, sv: Number(user.session_version) }, JWT_SECRET, { expiresIn: '7d' });
};

// The account a token belongs to, or why it is refused: { user } or { refused: message }. A database error is thrown.
const readSession = async token => {
    let decoded;
    try {
        decoded = jwt.verify(token, JWT_SECRET, { algorithms: ['HS256'] });
    } catch (err) {
        return { refused: 'เซสชันหมดอายุแล้ว กรุณาเข้าสู่ระบบอีกครั้ง' };
    }
    const row = await db.get('SELECT id, email, full_name, role, phone, avatar_url, deleted_at, session_version FROM users WHERE id = ?', [decoded.id]);
    // Closed (soft-deleted) accounts: old tokens stop working at once
    if (!row || row.deleted_at) return { refused: 'ไม่พบบัญชีผู้ใช้งานในระบบ' };
    const { deleted_at, session_version, ...user } = row;
    // Tokens from before this number existed have none: they count as 0
    if (Number(decoded.sv || 0) !== Number(session_version)) return { refused: 'รหัสผ่านถูกเปลี่ยนแล้ว กรุณาเข้าสู่ระบบอีกครั้ง' };
    // "Forgot password" was used: everyone who signed in before that must sign in again
    const resetAt = await lastResetAt(user.id);
    if (resetAt && decoded.iat < resetAt) return { refused: 'รหัสผ่านถูกตั้งใหม่แล้ว กรุณาเข้าสู่ระบบอีกครั้ง' };
    return { user };
};

const bearerToken = req => {
    const header = req.headers.authorization || '';
    return header.startsWith('Bearer ') ? header.split(' ')[1] : null;
};

const authenticate = async (req, res, next) => {
    try {
        const token = bearerToken(req);
        if (token === null) {
            return res.status(401).json({ success: false, message: 'กรุณาเข้าสู่ระบบก่อนทำรายการ' });
        }
        const { user, refused } = await readSession(token);
        if (refused) return res.status(401).json({ success: false, message: refused });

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
        next(err);      // e.g. the database is down: that says nothing about the token, so it is not a 401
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

// For routes that also serve guests: the signed-in user's id, otherwise null. A token that authenticate would refuse
// (password changed, account closed) is a guest here too. Always await it.
const optionalUserId = async req => {
    const token = bearerToken(req);
    if (token === null) return null;
    try {
        return (await readSession(token)).user?.id ?? null;
    } catch (err) {
        console.warn('[Auth] Token not checked, answering as for a guest:', err.message);
        return null;
    }
};

module.exports = { authenticate, authorize, optionalUserId, signToken, JWT_SECRET, SELLER_STATUS_MESSAGES, sellerStatusMessage };
