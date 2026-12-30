const express = require('express');
const router = express.Router();
const bcrypt = require('bcryptjs');
const fs = require('fs');
const path = require('path');
const multer = require('multer');
const db = require('../config/database');
const { authenticate, signToken, sellerStatusMessage } = require('../middleware/auth');
const { notify } = require('../services/notificationService');
const { cleanPhone, PHONE_ERROR } = require('../services/phone');
const { documentUpload } = require('../services/storeDocuments');
const { withStoreVideo } = require('../services/storeVideos');
const { isConsentGiven, giveConsent, withdrawConsent, getConsent } = require('../services/consent');
const passwordReset = require('../services/passwordReset');
const { CONTACT_WAYS, requestReset, resetPassword } = passwordReset;
const { deleteStoreDocuments } = require('../services/storeDocuments');
const { validateStoreApplication, createStoreApplication } = require('../services/storeApplication');

// Multer Storage Configuration for User Avatars
const uploadDir = path.join(__dirname, '../public/uploads/avatars');
if (!fs.existsSync(uploadDir)) {
    fs.mkdirSync(uploadDir, { recursive: true });
}

const storage = multer.diskStorage({
    destination: function (req, file, cb) {
        cb(null, uploadDir);
    },
    filename: function (req, file, cb) {
        const ext = path.extname(file.originalname).toLowerCase() || '.jpg';
        const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1E9);
        cb(null, `avatar-${req.user ? req.user.id : 'user'}-${uniqueSuffix}${ext}`);
    }
});

const upload = multer({
    storage: storage,
    limits: { fileSize: 5 * 1024 * 1024 }, // 5MB limit
    fileFilter: function (req, file, cb) {
        const allowed = /jpeg|jpg|png|webp|gif/;
        const ext = path.extname(file.originalname).toLowerCase();
        if (allowed.test(ext) || file.mimetype.startsWith('image/')) {
            cb(null, true);
        } else {
            cb(new Error('รองรับเฉพาะไฟล์รูปภาพ (JPG, PNG, WebP, GIF) เท่านั้น'));
        }
    }
});

// POST /api/auth/register
router.post('/register', documentUpload, async (req, res, next) => {
    try {
        const { email, password, full_name, role } = req.body;

        if (!email || !password || !full_name) {
            return res.status(400).json({ success: false, message: 'กรุณากรอกข้อมูลที่จำเป็นให้ครบถ้วน (อีเมล, รหัสผ่าน, ชื่อ-นามสกุล)' });
        }
        if (!isConsentGiven(req.body.accept_terms)) {
            return res.status(400).json({ success: false, message: 'กรุณาติ๊กรับทราบนโยบายความเป็นส่วนตัว' });
        }

        const phoneDigits = cleanPhone(req.body.phone);
        if (phoneDigits === null) {
            return res.status(400).json({ success: false, message: PHONE_ERROR });
        }

        const existing = await db.get('SELECT id FROM users WHERE email = ?', [email]);
        if (existing) {
            return res.status(400).json({ success: false, message: 'อีเมลนี้ถูกใช้งานในระบบแล้ว' });
        }

        const password_hash = await bcrypt.hash(password, 10);
        const userRole = role === 'seller' ? 'seller' : 'buyer';

        // Store checks (disability group + consent, ID document) are shared with /become-seller
        const checked = userRole === 'seller' ? await validateStoreApplication(req) : null;
        if (checked && checked.error) {
            return res.status(400).json({ success: false, message: checked.error });
        }

        const userResult = await db.run(
            `INSERT INTO users (email, password_hash, full_name, phone, role, avatar_url)
             VALUES (?, ?, ?, ?, ?, ?)`,
            [
                email, 
                password_hash, 
                full_name, 
                phoneDigits,
                userRole,
                '/images/default-avatar.svg'
            ]
        );

        const userId = userResult.insertId;

        // Sellers are not signed in until an admin approves the store
        if (userRole === 'seller') {
            await createStoreApplication(userId, full_name, req, checked, { phone: phoneDigits });
            return res.status(201).json({
                success: true,
                pending: true,
                message: 'ส่งคำขอสมัครเป็นผู้ขายเรียบร้อยแล้ว กรุณารอผู้ดูแลระบบตรวจสอบและอนุมัติก่อนเข้าสู่ระบบ'
            });
        }

        const token = signToken({ id: userId, email, role: userRole, session_version: 0 });
        await recordLogin(req, userId, 'success');
        const user = await db.get('SELECT id, email, full_name, phone, role, avatar_url FROM users WHERE id = ?', [userId]);
        const store = null;

        res.status(201).json({
            success: true,
            message: 'ลงทะเบียนสำเร็จ ยินดีต้อนรับสู่แพลตฟอร์ม',
            token,
            user,
            store
        });
    } catch (err) {
        next(err);
    }
});

// One row per sign-in attempt on a known account (never throws: logging must not block a login)
async function recordLogin(req, userId, status) {
    try {
        const ip = String(req.ip || '').slice(0, 64);
        await db.run('INSERT INTO login_history (user_id, status, ip_address, user_agent) VALUES (?, ?, ?, ?)',
            [userId, status, ip, String(req.headers['user-agent'] || '').slice(0, 255)]);
        if (status === 'success') await db.run('UPDATE users SET last_login_at = CURRENT_TIMESTAMP WHERE id = ?', [userId]);
    } catch (err) {
        console.warn('[Auth] Login history not saved:', err.message);
    }
}

// Shared by /login and /demo-login: seller approval check, token, login history, response
async function sendLoginSuccess(req, res, user) {
    let store = null;
    if (user.role === 'seller') {
        store = await withStoreVideo(await db.get('SELECT * FROM stores WHERE user_id = ?', [user.id]));
        const status = store ? store.verification_status : 'pending';
        if (status !== 'approved') {
            await recordLogin(req, user.id, 'blocked');
            return res.status(403).json({ success: false, verification_status: status, message: sellerStatusMessage(store) });
        }
    }

    const token = signToken(user);
    await recordLogin(req, user.id, 'success');

    res.json({
        success: true,
        message: 'เข้าสู่ระบบสำเร็จ',
        token,
        user: { id: user.id, email: user.email, full_name: user.full_name, phone: user.phone, role: user.role, avatar_url: user.avatar_url, bio: user.bio },
        store
    });
}

// Demo accounts for the 1-click buttons on the login page. Only the KEY is sent from the browser;
// e-mails stay on the server and no password is needed. Works only when DEMO_MODE=true in .env.
const DEMO_ACCOUNTS = {
    admin: 'admin@inclusive-market.org',
    buyer: 'buyer.anurak@gmail.com',
    seller_visual: 'somchai.blindcraft@gmail.com',
    seller_hearing: 'wilai.deafcraft@gmail.com',
    seller_physical: 'ekkachai.woodart@gmail.com',
    seller_organization: 'nattapong.artheart@gmail.com'   // runs an organization store (the intellectual group is closed)
};

// GET /api/auth/demo-accounts - Is 1-click demo login available?
router.get('/demo-accounts', (req, res) => {
    res.json({ success: true, enabled: process.env.DEMO_MODE === 'true', accounts: process.env.DEMO_MODE === 'true' ? Object.keys(DEMO_ACCOUNTS) : [] });
});

// POST /api/auth/demo-login { account: 'admin' | 'buyer' | 'seller_visual' | ... }
router.post('/demo-login', async (req, res, next) => {
    try {
        if (process.env.DEMO_MODE !== 'true') {
            return res.status(404).json({ success: false, message: 'ปิดการเข้าสู่ระบบด่วน (Demo) อยู่' });
        }
        const email = DEMO_ACCOUNTS[String(req.body.account || req.body.role || '')];
        if (!email) return res.status(400).json({ success: false, message: 'ไม่พบบัญชีทดลองนี้' });
        const user = await db.get('SELECT * FROM users WHERE email = ? AND deleted_at IS NULL', [email]);
        if (!user) return res.status(404).json({ success: false, message: 'ไม่พบบัญชีทดลองในฐานข้อมูล' });
        await sendLoginSuccess(req, res, user);
    } catch (err) {
        next(err);
    }
});

// POST /api/auth/login
router.post('/login', async (req, res, next) => {
    try {
        const { email, password } = req.body;
        if (!email || !password) {
            return res.status(400).json({ success: false, message: 'กรุณากรอกอีเมลและรหัสผ่าน' });
        }

        const user = await db.get('SELECT * FROM users WHERE email = ?', [email]);
        if (!user || user.deleted_at) {
            return res.status(401).json({ success: false, message: 'อีเมลหรือรหัสผ่านไม่ถูกต้อง' });
        }

        // Members who signed up with Google / Facebook / LINE have no password until they set one
        const isValid = !!user.password_hash && await bcrypt.compare(password, user.password_hash);
        if (!isValid) {
            await recordLogin(req, user.id, 'wrong_password');
            return res.status(401).json({ success: false, message: 'อีเมลหรือรหัสผ่านไม่ถูกต้อง' });
        }

        await sendLoginSuccess(req, res, user);
    } catch (err) {
        next(err);
    }
});

// POST /api/auth/forgot-password { email, contact_by: 'call' | 'sms' | 'email' } - Asks an admin for a one-time code.
// The answer is always the same, so it does not show which e-mails have an account.
router.post('/forgot-password', async (req, res, next) => {
    try {
        const email = typeof req.body.email === 'string' ? req.body.email.trim() : '';
        if (!email || email.length > 191) return res.status(400).json({ success: false, message: 'กรุณากรอกอีเมลที่ใช้สมัคร' });
        const contactBy = req.body.contact_by ?? 'call';
        if (!CONTACT_WAYS.includes(contactBy)) return res.status(400).json({ success: false, message: 'กรุณาเลือกวิธีติดต่อกลับ' });
        await requestReset(email, contactBy);
        res.json({ success: true, message: 'รับคำขอแล้ว ถ้าอีเมลนี้มีบัญชีอยู่ ผู้ดูแลระบบจะติดต่อกลับตามช่องทางที่เลือก เพื่อยืนยันตัวตนและแจ้งรหัส' });
    } catch (err) {
        next(err);
    }
});

// POST /api/auth/forgot-password/email { email } - Mails a 6-digit code at once (the usual way, no admin needed).
// The answer is the same for every e-mail and is sent before the mail goes out, so neither the words nor the timing
// show which e-mails have an account.
router.post('/forgot-password/email', async (req, res, next) => {
    try {
        const email = typeof req.body.email === 'string' ? req.body.email.trim() : '';
        if (!email || email.length > 191) return res.status(400).json({ success: false, message: 'กรุณากรอกอีเมลที่ใช้สมัคร' });
        if (!passwordReset.ipAllowed(req.ip)) return res.status(429).json({ success: false, message: 'ขอรหัสบ่อยเกินไป กรุณารอสักครู่แล้วลองใหม่' });
        res.json({
            success: true,
            message: `ถ้ามีบัญชีที่ใช้อีเมลนี้ เราส่งรหัส 6 หลักไปให้แล้ว ใช้ได้ ${passwordReset.EMAIL_VALID_MINUTES} นาที ถ้าไม่เห็นอีเมล ให้ดูในโฟลเดอร์จดหมายขยะ`,
            resend_after: passwordReset.EMAIL_RESEND_SECONDS
        });
        passwordReset.emailCode(email).catch(err => console.warn('[Mail] Code not sent:', err.message));
    } catch (err) {
        next(err);
    }
});

// POST /api/auth/verify-reset-code { email, code } - Step 2 of the page: tells whether the code is right, does not use it up
router.post('/verify-reset-code', async (req, res, next) => {
    try {
        const { email, code } = req.body;
        if (![email, code].every(value => typeof value === 'string' && value.trim())) {
            return res.status(400).json({ success: false, message: 'กรุณากรอกรหัส 6 หลักที่ได้รับทางอีเมล' });
        }
        if (!await passwordReset.checkCode(email.trim(), code)) {
            return res.status(400).json({ success: false, message: 'รหัสไม่ถูกต้องหรือหมดอายุแล้ว ถ้ากรอกผิดครบ 5 ครั้งต้องขอรหัสใหม่' });
        }
        res.json({ success: true, message: 'รหัสถูกต้อง ตั้งรหัสผ่านใหม่ได้เลย' });
    } catch (err) {
        next(err);
    }
});

// POST /api/auth/reset-password { email, code, new_password }
router.post('/reset-password', async (req, res, next) => {
    try {
        const { email, code, new_password } = req.body;
        if (![email, code, new_password].every(value => typeof value === 'string' && value.trim())) {
            return res.status(400).json({ success: false, message: 'กรุณากรอกอีเมล รหัส และรหัสผ่านใหม่ให้ครบ' });
        }
        if (new_password.length < 8 || Buffer.byteLength(new_password) > 72) {
            return res.status(400).json({ success: false, message: 'รหัสผ่านใหม่ต้องมีอย่างน้อย 8 ตัวอักษร และไม่ยาวเกินไป (ภาษาอังกฤษไม่เกิน 72 ตัว)' });
        }
        if (!await resetPassword(email.trim(), code, new_password)) {
            return res.status(400).json({ success: false, message: 'รหัสไม่ถูกต้องหรือหมดอายุแล้ว ถ้ากรอกผิดครบ 5 ครั้งต้องส่งคำขอใหม่' });
        }
        res.json({ success: true, message: 'ตั้งรหัสผ่านใหม่เรียบร้อยแล้ว เข้าสู่ระบบด้วยรหัสผ่านใหม่ได้เลย' });
    } catch (err) {
        next(err);
    }
});

// GET /api/auth/me
router.get('/me', authenticate, async (req, res, next) => {
    try {
        const row = await db.get('SELECT password_hash FROM users WHERE id = ?', [req.user.id]);
        const user = { ...req.user, has_password: !!(row && row.password_hash) };
        // A buyer who applied to open a store sees how it is going (role stays buyer until an admin approves)
        if (user.role === 'buyer') {
            const application = await db.get('SELECT store_name, verification_status, rejection_reason FROM stores WHERE user_id = ?', [user.id]);
            user.store_application = application
                ? { status: application.verification_status, rejection_reason: application.rejection_reason || null, store_name: application.store_name }
                : null;
        }
        res.json({
            success: true,
            user,
            store: req.store || null
        });
    } catch (err) {
        next(err);
    }
});

// POST /api/auth/become-seller (multipart, same store fields as sign-up) - A signed-in buyer applies to open a store.
// The role stays 'buyer' until an admin approves (PUT /api/admin/stores/:id/verify), so the cart and orders keep working.
router.post('/become-seller', authenticate, documentUpload, async (req, res, next) => {
    try {
        if (req.user.role !== 'buyer') {
            return res.status(403).json({ success: false, message: req.user.role === 'seller' ? 'บัญชีนี้เป็นผู้ขายอยู่แล้ว' : 'บัญชีผู้ดูแลระบบเปิดร้านไม่ได้' });
        }
        const store = await db.get('SELECT id, verification_status FROM stores WHERE user_id = ?', [req.user.id]);
        if (store && store.verification_status !== 'rejected') {
            return res.status(409).json({ success: false, message: 'คุณส่งคำขอเปิดร้านไว้แล้ว กำลังรอผู้ดูแลตรวจสอบ' });
        }
        let phone = req.user.phone || null;
        if (!phone && req.body.phone !== undefined) {
            phone = cleanPhone(req.body.phone);
            if (phone === null) return res.status(400).json({ success: false, message: PHONE_ERROR });
            if (phone) await db.run('UPDATE users SET phone = ? WHERE id = ?', [phone, req.user.id]);
        }
        const checked = await validateStoreApplication(req);
        if (checked.error) return res.status(400).json({ success: false, message: checked.error });
        await createStoreApplication(req.user.id, req.user.full_name, req, checked, { existingStoreId: store ? store.id : null, phone: phone || null });
        res.status(201).json({
            success: true,
            pending: true,
            message: 'ส่งคำขอเปิดร้านเรียบร้อยแล้ว ระหว่างรอผู้ดูแลตรวจสอบ คุณยังซื้อสินค้าได้ตามปกติ'
        });
    } catch (err) {
        next(err);
    }
});

// POST /api/auth/upload-avatar
router.post('/upload-avatar', authenticate, upload.single('avatar'), async (req, res, next) => {
    try {
        if (!req.file) {
            return res.status(400).json({ success: false, message: 'กรุณาเลือกไฟล์รูปภาพที่ต้องการอัปโหลด' });
        }

        const avatarUrl = `/uploads/avatars/${req.file.filename}`;

        await db.run(
            'UPDATE users SET avatar_url = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?',
            [avatarUrl, req.user.id]
        );

        const updatedUser = await db.get(
            'SELECT id, email, full_name, phone, role, avatar_url, bio FROM users WHERE id = ?',
            [req.user.id]
        );

        let store = null;
        if (updatedUser.role === 'seller') {
            store = await withStoreVideo(await db.get('SELECT * FROM stores WHERE user_id = ?', [updatedUser.id]));
        }

        res.json({
            success: true,
            message: 'อัปโหลดรูปภาพโปรไฟล์เรียบร้อยแล้ว',
            avatar_url: avatarUrl,
            user: updatedUser,
            store
        });
    } catch (err) {
        next(err);
    }
});

// PUT /api/auth/profile (Supports both JSON and Multipart FormData)
router.put('/profile', authenticate, upload.single('avatar'), async (req, res, next) => {
    try {
        const { full_name, phone, bio } = req.body;
        let avatar_url = req.body.avatar_url;

        if (req.file) {
            avatar_url = `/uploads/avatars/${req.file.filename}`;
        }

        const phoneDigits = cleanPhone(phone);
        if (phoneDigits === null) {
            return res.status(400).json({ success: false, message: PHONE_ERROR });
        }
        if (!full_name || full_name.trim() === '') {
            return res.status(400).json({ success: false, message: 'กรุณากรอกชื่อ-นามสกุล' });
        }

        await db.run(
            `UPDATE users SET 
                full_name = ?, 
                phone = ?, 
                bio = ?, 
                avatar_url = ?, 
                updated_at = CURRENT_TIMESTAMP 
             WHERE id = ?`,
            [
                full_name.trim(),
                phoneDigits,
                bio || '',
                avatar_url || req.user.avatar_url || '/images/default-avatar.svg',
                req.user.id
            ]
        );

        const updatedUser = await db.get(
            'SELECT id, email, full_name, phone, role, avatar_url, bio FROM users WHERE id = ?',
            [req.user.id]
        );

        let store = null;
        if (updatedUser.role === 'seller') {
            store = await withStoreVideo(await db.get('SELECT * FROM stores WHERE user_id = ?', [updatedUser.id]));
        }

        res.json({
            success: true,
            message: 'บันทึกข้อมูลโปรไฟล์เรียบร้อยแล้ว',
            user: updatedUser,
            store
        });
    } catch (err) {
        next(err);
    }
});

// PUT /api/auth/password
router.put('/password', authenticate, async (req, res, next) => {
    try {
        const { current_password, new_password } = req.body;
        const user = await db.get('SELECT email, password_hash FROM users WHERE id = ?', [req.user.id]);
        if (!user) {
            return res.status(404).json({ success: false, message: 'ไม่พบบัญชีผู้ใช้' });
        }
        // Signed up with Google / Facebook / LINE: the first password is set without a current one
        const firstPassword = !user.password_hash;
        // Signing in with a password needs the e-mail: without one a password could never be used
        if (firstPassword && !user.email) {
            return res.status(400).json({ success: false, message: 'บัญชีนี้ไม่มีอีเมล จึงเข้าสู่ระบบด้วยรหัสผ่านไม่ได้ ใช้ปุ่มที่เชื่อมไว้เข้าสู่ระบบแทน' });
        }
        if ((!firstPassword && !current_password) || !new_password) {
            return res.status(400).json({ success: false, message: firstPassword ? 'กรุณากรอกรหัสผ่านใหม่' : 'กรุณากรอกรหัสผ่านปัจจุบันและรหัสผ่านใหม่' });
        }

        if (String(new_password).length < 8) {
            return res.status(400).json({ success: false, message: 'รหัสผ่านใหม่ต้องมีความยาวอย่างน้อย 8 ตัวอักษร' });
        }

        if (!firstPassword && !await bcrypt.compare(String(current_password), user.password_hash)) {
            return res.status(400).json({ success: false, message: 'รหัสผ่านปัจจุบันไม่ถูกต้อง' });
        }

        const newHash = await bcrypt.hash(new_password, 10);
        // A change ends every sign-in made before it, on all devices. This one gets a new token and stays.
        // A first password (Google / Facebook / LINE account) replaces nothing, so nobody is signed out.
        await db.run(`UPDATE users SET password_hash = ?, ${firstPassword ? '' : 'session_version = session_version + 1, '}updated_at = CURRENT_TIMESTAMP WHERE id = ?`, [newHash, req.user.id]);
        if (firstPassword) {
            return res.json({ success: true, message: 'ตั้งรหัสผ่านเรียบร้อยแล้ว ต่อไปเข้าสู่ระบบด้วยอีเมลและรหัสผ่านนี้ได้ด้วย' });
        }
        res.json({
            success: true,
            message: 'เปลี่ยนรหัสผ่านแล้ว อุปกรณ์อื่นที่เข้าสู่ระบบไว้จะต้องเข้าสู่ระบบใหม่',
            token: signToken(await db.get('SELECT id, email, role, session_version FROM users WHERE id = ?', [req.user.id]))
        });
    } catch (err) {
        next(err);
    }
});

// ==============================================================================
// PRIVACY (PDPA): the owner's own data, consent for disability data, closing the account
// ==============================================================================

// GET /api/auth/privacy - What we keep about the signed-in user (right of access)
router.get('/privacy', authenticate, async (req, res, next) => {
    try {
        const userId = req.user.id;
        const [user, consent, store, preferences, addressCount, documents, socialAccounts] = await Promise.all([
            db.get('SELECT id, email, full_name, phone, role, bio, created_at, last_login_at FROM users WHERE id = ?', [userId]),
            getConsent(userId),
            db.get(`SELECT s.id, s.store_name, s.disability_type, COALESCE(dt.label, dt.name) as disability_label
                    FROM stores s LEFT JOIN disability_types dt ON dt.code = s.disability_type WHERE s.user_id = ?`, [userId]),
            db.all(`SELECT COALESCE(dt.label, dt.name) as label FROM matching_preferences mp
                    JOIN disability_types dt ON dt.id = mp.type_id WHERE mp.user_id = ?`, [userId]),
            db.get('SELECT COUNT(*) as total FROM addresses WHERE user_id = ?', [userId]),
            db.all(`SELECT d.id, d.doc_type, d.original_name, d.created_at FROM store_documents d
                    JOIN stores s ON s.id = d.store_id WHERE s.user_id = ? ORDER BY d.id`, [userId]),
            db.all('SELECT provider, email, display_name, created_at FROM user_social_accounts WHERE user_id = ? ORDER BY id', [userId])
        ]);
        res.json({
            success: true,
            data: {
                user,
                ...consent,
                store_disability: store ? { code: store.disability_type, label: store.disability_label } : null,
                matching_disability_preferences: preferences.map(p => p.label),
                address_count: Number(addressCount?.total || 0),
                documents,
                social_accounts: socialAccounts
            }
        });
    } catch (err) {
        next(err);
    }
});

// POST /api/auth/consent - Give explicit consent to keep disability data
router.post('/consent', authenticate, async (req, res, next) => {
    try {
        if (!isConsentGiven(req.body.disability_consent)) {
            return res.status(400).json({ success: false, message: 'กรุณาติ๊กช่องยินยอมก่อนบันทึก' });
        }
        await giveConsent(req.user.id);
        res.json({ success: true, message: 'บันทึกความยินยอมเรียบร้อยแล้ว', data: await getConsent(req.user.id) });
    } catch (err) {
        next(err);
    }
});

// DELETE /api/auth/consent - Withdraw consent: disability type and matching preferences are deleted
router.delete('/consent', authenticate, async (req, res, next) => {
    try {
        await withdrawConsent(req.user.id);
        res.json({
            success: true,
            message: 'ถอนความยินยอมแล้ว ระบบลบข้อมูลประเภทความพิการของคุณเรียบร้อย',
            data: await getConsent(req.user.id)
        });
    } catch (err) {
        next(err);
    }
});

// DELETE /api/auth/account - Close the account (soft delete). The row stays because orders
// still point to it, but name, e-mail, phone, addresses and disability data are erased.
router.delete('/account', authenticate, async (req, res, next) => {
    try {
        const userId = req.user.id;
        if (req.user.role === 'admin') {
            return res.status(403).json({ success: false, message: 'บัญชีผู้ดูแลระบบลบด้วยตนเองไม่ได้ กรุณาติดต่อผู้ดูแลระบบคนอื่น' });
        }
        const account = await db.get('SELECT password_hash FROM users WHERE id = ?', [userId]);
        if (!account.password_hash) {
            // No password (signed up with Google / Facebook / LINE): typing the words confirms instead
            if (String(req.body.confirm_text || '').trim() !== 'ลบบัญชี') {
                return res.status(400).json({ success: false, message: 'กรุณาพิมพ์คำว่า ลบบัญชี เพื่อยืนยัน' });
            }
        } else if (!req.body.password || !await bcrypt.compare(String(req.body.password), account.password_hash)) {
            return res.status(400).json({ success: false, message: 'รหัสผ่านไม่ถูกต้อง กรุณากรอกรหัสผ่านปัจจุบันเพื่อยืนยันการลบบัญชี' });
        }
        // Orders that are still on their way need both sides to finish them
        const openOrders = await db.get(`SELECT COUNT(*) as total FROM orders o LEFT JOIN stores s ON s.id = o.store_id
            WHERE (o.buyer_id = ? OR s.user_id = ?) AND o.status IN ('pending', 'paid', 'processing', 'preparing', 'shipped')`, [userId, userId]);
        if (Number(openOrders.total) > 0) {
            return res.status(409).json({ success: false, message: `ยังมีคำสั่งซื้อที่ยังไม่เสร็จสิ้น ${openOrders.total} รายการ กรุณารอให้จัดส่งเสร็จหรือยกเลิกก่อนลบบัญชี` });
        }

        await withdrawConsent(userId);
        const store = await db.get('SELECT id FROM stores WHERE user_id = ?', [userId]);
        if (store) {
            await deleteStoreDocuments(store.id);
            await db.run("UPDATE stores SET phone = NULL, address = NULL, verification_status = 'closed' WHERE id = ?", [store.id]);
            await db.run('UPDATE products SET is_active = 0 WHERE store_id = ?', [store.id]);
        }
        for (const table of ['addresses', 'cart_items', 'favorites', 'notifications', 'login_history', 'matching_preferences', 'accessibility_settings', 'password_resets', 'product_questions',
                           'review_votes', 'notification_preferences', 'push_subscriptions', 'user_social_accounts']) {
            await db.run(`DELETE FROM ${table} WHERE user_id = ?`, [userId]);
        }
        // Reports about the website stay, without who sent them
        await db.run('UPDATE accessibility_feedback SET user_id = NULL WHERE user_id = ?', [userId]);
        // Finished orders stay for the accounts, without the buyer's name, phone and address
        await db.run(`UPDATE orders SET shipping_name = 'ผู้ใช้ที่ลบบัญชีแล้ว', shipping_phone = '-',
                      shipping_address = '(ลบตามคำขอของเจ้าของข้อมูล)' WHERE buyer_id = ?`, [userId]);
        await db.run('DELETE FROM follows WHERE buyer_id = ?', [userId]);
        await db.run('UPDATE search_history SET user_id = NULL WHERE user_id = ?', [userId]);
        await db.run('UPDATE chatbot_logs SET user_id = NULL WHERE user_id = ?', [userId]);
        await db.run('UPDATE bot_sessions SET user_id = NULL WHERE user_id = ?', [userId]);
        // Unusable password: nobody can sign in to this row again
        const lockedHash = await bcrypt.hash(require('crypto').randomBytes(32).toString('hex'), 10);
        await db.run(`UPDATE users SET full_name = 'ผู้ใช้ที่ลบบัญชีแล้ว', email = ?, phone = NULL, bio = NULL,
                      avatar_url = '/images/default-avatar.svg', password_hash = ?, deleted_at = CURRENT_TIMESTAMP
                      WHERE id = ?`, [`deleted-${userId}@deleted.taladjai.invalid`, lockedHash, userId]);

        res.json({ success: true, message: 'ลบบัญชีและข้อมูลส่วนบุคคลของคุณเรียบร้อยแล้ว' });
    } catch (err) {
        next(err);
    }
});

// routes/socialAuth.js ends a Google / Facebook / LINE sign-in the same way as /login
router.sendLoginSuccess = sendLoginSuccess;

module.exports = router;

