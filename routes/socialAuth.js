// Sign-in with Google / Facebook / LINE (/api/auth/social). See services/socialLogin.js for live vs mock mode.
// The browser goes start -> provider (or /social-mock.html) -> callback -> back to our page with a one-time code in
// the URL fragment (never sent to a server, never in a log) -> POST /exchange -> the usual token from sendLoginSuccess.
const express = require('express');
const router = express.Router();
const db = require('../config/database');
const social = require('../services/socialLogin');
const { notify } = require('../services/notificationService');
const { isConsentGiven } = require('../services/consent');
const { sendLoginSuccess } = require('./auth');
const { authenticate } = require('../middleware/auth');

const crypto = require('crypto');
const COOKIE = 'tj_social_state';
const DONE_COOKIE = 'tj_social_done';      // ties the one-time code to the browser that came back from the provider
const LINK_COOKIE = 'tj_social_link';      // ties a link ticket to the browser of the member who asked for it
const COOKIE_PATH = '/api/auth/social';
const TICKET_MS = 10 * 60 * 1000;
const TERMS_MESSAGE = 'กรุณาติ๊กรับทราบนโยบายความเป็นส่วนตัว';     // same words as /api/auth/register

const label = provider => social.LABELS[provider] || provider;
const isOn = provider => social.providerMode(provider) !== 'off';

function readCookie(req, name) {
    for (const part of String(req.headers.cookie || '').split(';')) {
        const [key, ...rest] = part.trim().split('=');
        if (key !== name) continue;
        try { return decodeURIComponent(rest.join('=')); } catch { return null; }   // a broken cookie is no cookie
    }
    return null;
}

function cookieFlags(req) {
    const https = req.secure || String(process.env.PUBLIC_BASE_URL || '').startsWith('https://');
    return `HttpOnly; SameSite=Lax; Path=${COOKIE_PATH}${https ? '; Secure' : ''}`;
}

const randomToken = () => crypto.randomBytes(24).toString('base64url');
const sameToken = (a, b) => typeof a === 'string' && typeof b === 'string' && a.length === b.length &&
    crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));

// A link is a way in only while its provider is on, and only in the mode it was made in
// (an id from the mock page cannot be used once the provider is live, and the other way round)
function usableLink(row) {
    const mode = social.providerMode(row.provider);
    return mode !== 'off' && (mode === 'mock') === String(row.provider_user_id).startsWith('mock:');
}

// Why a link cannot be removed (null = it can): the ways in that remain are e-mail + password
// (both needed) or another link that still works. `others` = the account's other links.
function unlinkBlock(me, others) {
    if ((me.email && me.password_hash) || others.some(usableLink)) return null;
    return me.email
        ? 'กรุณาตั้งรหัสผ่านก่อน แล้วจึงยกเลิกการเชื่อมได้ เพื่อให้คุณยังเข้าบัญชีได้'
        : 'นี่เป็นทางเข้าสู่ระบบทางเดียวของบัญชีนี้ (บัญชีไม่มีอีเมล จึงใช้รหัสผ่านไม่ได้) จึงยกเลิกการเชื่อมไม่ได้';
}

// What signing in with this outside account means (see the table in the design document)
async function resolveSignIn(profile) {
    const name = label(profile.provider);
    const linked = await db.get('SELECT * FROM user_social_accounts WHERE provider = ? AND provider_user_id = ?', [profile.provider, profile.providerUserId]);
    if (linked) {
        const user = await db.get('SELECT id, deleted_at FROM users WHERE id = ?', [linked.user_id]);
        if (!user || user.deleted_at) return { type: 'error', message: 'บัญชีนี้ถูกลบแล้ว จึงใช้เข้าสู่ระบบไม่ได้' };
        await db.run('UPDATE user_social_accounts SET last_used_at = CURRENT_TIMESTAMP WHERE id = ?', [linked.id]);
        return { type: 'login', userId: user.id };
    }

    if (profile.email) {
        const existing = await db.get('SELECT id, role, deleted_at FROM users WHERE LOWER(email) = ?', [profile.email]);
        if (existing && !existing.deleted_at) {
            // An e-mail nobody proved gets the same answer whoever owns it (an admin account included)
            if (!profile.emailVerified) {
                return { type: 'error', email: profile.email, message: 'อีเมลนี้มีบัญชีอยู่แล้ว กรุณาเข้าสู่ระบบด้วยรหัสผ่าน' };
            }
            if (existing.role === 'admin') {
                return { type: 'error', message: 'บัญชีผู้ดูแลระบบต้องเข้าสู่ระบบด้วยอีเมลและรหัสผ่านเท่านั้น' };
            }
            await linkAccount(existing.id, profile);
            await notify(existing.id, {
                type: 'account_security',
                title: `มีการเชื่อมบัญชี ${name} กับบัญชีตลาดใจของคุณ`,
                message: 'หากไม่ใช่คุณ กรุณาเปลี่ยนรหัสผ่านและติดต่อผู้ดูแล',
                link: '/profile.html'
            });
            return { type: 'login', userId: existing.id };
        }
    }

    const ticket = social.putTicket({ profile }, TICKET_MS);
    // The e-mail the account will really get: none from the mock page (see /complete)
    const mock = profile.providerUserId.startsWith('mock:');
    return { type: 'signup', ticket, name: profile.name, email: mock ? null : profile.email, mock, provider: profile.provider };
}

function linkAccount(userId, profile) {
    return db.run(`INSERT INTO user_social_accounts (user_id, provider, provider_user_id, email, email_verified, display_name, last_used_at)
                   VALUES (?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)`,
        [userId, profile.provider, profile.providerUserId, profile.email, profile.emailVerified ? 1 : 0, profile.name || null]);
}

async function loginAs(req, res, userId) {
    const user = await db.get('SELECT * FROM users WHERE id = ?', [userId]);
    if (!user || user.deleted_at) return res.status(400).json({ success: false, message: 'ไม่พบบัญชีผู้ใช้' });
    return sendLoginSuccess(req, res, user);
}

// GET /api/auth/social/providers - Which buttons to show, and whether each is live or a mock
router.get('/providers', (req, res) => {
    res.json({ success: true, data: social.listProviders() });
});

// GET /api/auth/social/:provider/start - Sends the browser to the provider (or to the mock page)
router.get('/:provider/start', (req, res) => {
    const { provider } = req.params;
    // A page change, not a fetch: errors go back to a page as a fixed key, the page shows the message
    if (!isOn(provider)) return res.redirect(302, '/login.html#social-error=provider');
    let linkUserId = null;
    if (req.query.link !== undefined) {
        const link = social.takeTicket(String(req.query.link));
        if (!link || link.provider !== provider || !sameToken(readCookie(req, LINK_COOKIE), link.bind)) {
            return res.redirect(302, '/profile.html#social-error=link');
        }
        linkUserId = link.userId;
    }
    const { state, verifier } = social.createState({ provider, linkUserId });
    res.setHeader('Set-Cookie', [`${COOKIE}=${encodeURIComponent(state)}; Max-Age=600; ${cookieFlags(req)}`, `${LINK_COOKIE}=; Max-Age=0; ${cookieFlags(req)}`]);
    res.redirect(302, social.authorizeUrl(provider, state, verifier));
});

// GET /api/auth/social/:provider/callback - Back from the provider: decide, then hand a one-time code to our page
router.get('/:provider/callback', async (req, res) => {
    const { provider } = req.params;
    const bind = randomToken();
    res.setHeader('Set-Cookie', [`${COOKIE}=; Max-Age=0; ${cookieFlags(req)}`, `${DONE_COOKIE}=${bind}; Max-Age=120; ${cookieFlags(req)}`]);
    const state = typeof req.query.state === 'string' ? req.query.state : '';
    let entry = null, result;
    try {
        entry = isOn(provider) && state && readCookie(req, COOKIE) === state ? social.takeState(state, provider) : null;
        if (!entry) {
            result = { type: 'error', message: 'การเข้าสู่ระบบหมดเวลาหรือไม่สมบูรณ์ กรุณากดปุ่มอีกครั้ง' };
        } else if (req.query.error) {
            result = { type: 'error', message: `ยกเลิกการเข้าสู่ระบบด้วย ${label(provider)} แล้ว เลือกวิธีอื่นหรือกดปุ่มอีกครั้งได้` };
        } else {
            const profile = await social.fetchProfile(provider, req.query, entry);
            result = entry.linkUserId ? await resolveLink(entry.linkUserId, profile) : await resolveSignIn(profile);
        }
    } catch (err) {
        if (!err.userMessage) console.warn('[Social] Sign-in failed:', err.message);
        result = { type: 'error', message: err.userMessage || 'เข้าสู่ระบบไม่สำเร็จ กรุณาลองใหม่อีกครั้ง' };
    }
    const page = entry && entry.linkUserId ? '/profile.html#social-link=' : '/login.html#social=';
    res.redirect(302, page + encodeURIComponent(social.putResult({ ...result, bind })));
});

// POST /api/auth/social/exchange { code } - Our page swaps the one-time code for the outcome
router.post('/exchange', async (req, res, next) => {
    try {
        const result = social.takeResult(typeof req.body.code === 'string' ? req.body.code : '');
        if (!result) return res.status(400).json({ success: false, message: 'ลิงก์เข้าสู่ระบบหมดอายุแล้ว กรุณากดปุ่มอีกครั้ง' });
        res.setHeader('Set-Cookie', `${DONE_COOKIE}=; Max-Age=0; ${cookieFlags(req)}`);
        // A code opened in a browser other than the one that came back from the provider (a link someone sent)
        if (!sameToken(readCookie(req, DONE_COOKIE), result.bind)) {
            return res.status(400).json({ success: false, message: 'ลิงก์นี้ใช้ได้เฉพาะในเบราว์เซอร์ที่กดปุ่มเข้าสู่ระบบ กรุณากดปุ่มอีกครั้ง' });
        }
        if (result.type === 'login') return loginAs(req, res, result.userId);
        if (result.type === 'signup') {
            return res.json({ success: true, needs_signup: true, ticket: result.ticket, name: result.name || '', email: result.email || null,
                mock: result.mock, provider: result.provider, provider_label: label(result.provider) });
        }
        if (result.type === 'linked') {
            return res.json({ success: true, linked: true, provider: result.provider, message: `เชื่อมบัญชี ${label(result.provider)} เรียบร้อยแล้ว` });
        }
        res.status(400).json({ success: false, message: result.message, ...(result.email ? { email: result.email } : {}) });
    } catch (err) {
        next(err);
    }
});

// POST /api/auth/social/complete { ticket, full_name, accept_terms } - New member confirms name and terms
router.post('/complete', async (req, res, next) => {
    try {
        const fullName = String(req.body.full_name || '').trim();
        if (!fullName || fullName.length > 150) {
            return res.status(400).json({ success: false, field: 'full_name', message: 'กรุณากรอกชื่อ-นามสกุล ไม่เกิน 150 ตัวอักษร' });
        }
        if (!isConsentGiven(req.body.accept_terms)) {
            return res.status(400).json({ success: false, field: 'accept_terms', message: TERMS_MESSAGE });
        }
        const ticket = social.takeTicket(typeof req.body.ticket === 'string' ? req.body.ticket : '');
        if (!ticket || !ticket.profile) {
            return res.status(400).json({ success: false, message: 'หมดเวลายืนยันการสมัคร กรุณากดปุ่มเข้าสู่ระบบอีกครั้ง' });
        }
        const { profile } = ticket;
        // Mock mode never claims an e-mail, and an e-mail taken in the meantime is left out rather than failing
        let email = profile.providerUserId.startsWith('mock:') ? null : profile.email;
        if (email && await db.get('SELECT id FROM users WHERE LOWER(email) = ?', [email])) email = null;

        const created = await db.run(`INSERT INTO users (email, password_hash, full_name, role, avatar_url) VALUES (?, NULL, ?, 'buyer', ?)`,
            [email, fullName, '/images/default-avatar.svg']);
        await linkAccount(created.insertId, profile);
        return loginAs(req, res, created.insertId);
    } catch (err) {
        next(err);
    }
});

// Linking from the profile page: the member is already signed in, so the e-mail does not need to be verified
async function resolveLink(userId, profile) {
    const name = label(profile.provider);
    const owner = await db.get('SELECT user_id FROM user_social_accounts WHERE provider = ? AND provider_user_id = ?', [profile.provider, profile.providerUserId]);
    if (owner && Number(owner.user_id) !== Number(userId)) {
        return { type: 'error', message: `บัญชี ${name} นี้เชื่อมกับบัญชีตลาดใจอื่นอยู่แล้ว` };
    }
    if (owner) return { type: 'linked', provider: profile.provider };
    if (await db.get('SELECT id FROM user_social_accounts WHERE user_id = ? AND provider = ?', [userId, profile.provider])) {
        return { type: 'error', message: `กรุณายกเลิกการเชื่อมบัญชี ${name} เดิมก่อน` };
    }
    await linkAccount(userId, profile);
    await notify(userId, {
        type: 'account_security',
        title: `เชื่อมบัญชี ${name} แล้ว`,
        message: `ต่อไปเข้าสู่ระบบด้วย ${name} ได้ หากไม่ใช่คุณ กรุณายกเลิกการเชื่อมในหน้าโปรไฟล์และเปลี่ยนรหัสผ่าน`,
        link: '/profile.html'
    });
    return { type: 'linked', provider: profile.provider };
}

const ADMIN_MESSAGE = 'บัญชีผู้ดูแลระบบเข้าสู่ระบบด้วยอีเมลและรหัสผ่านเท่านั้น จึงเชื่อมบัญชีอื่นไม่ได้';

// GET /api/auth/social/linked - The profile page list: each provider that is on, and what is linked to it
router.get('/linked', authenticate, async (req, res, next) => {
    try {
        if (req.user.role === 'admin') return res.status(403).json({ success: false, message: ADMIN_MESSAGE });
        const [rows, me] = await Promise.all([
            db.all('SELECT provider, provider_user_id, email, display_name, created_at FROM user_social_accounts WHERE user_id = ?', [req.user.id]),
            db.get('SELECT email, password_hash FROM users WHERE id = ?', [req.user.id])
        ]);
        const mockBorn = rows.some(r => String(r.provider_user_id).startsWith('mock:'));
        const providers = social.PROVIDERS.map(provider => {
            const row = rows.find(r => r.provider === provider);
            const mode = social.providerMode(provider);
            const note = row ? unlinkBlock(me, rows.filter(r => r !== row)) : null;
            return { provider, label: label(provider), mode,
                can_link: !row && mode !== 'off' && (mode === 'live' || mockBorn),
                linked: row ? { email: row.email || null, display_name: row.display_name || null, created_at: row.created_at,
                    usable: usableLink(row), can_unlink: !note, unlink_note: note } : null };
        }).filter(p => p.mode !== 'off' || p.linked);
        res.json({ success: true, data: { has_password: !!me.password_hash, has_email: !!me.email, providers } });
    } catch (err) {
        next(err);
    }
});

// POST /api/auth/social/:provider/link - A one-time link for the browser (a page change cannot carry the token)
router.post('/:provider/link', authenticate, async (req, res, next) => {
    try {
        const { provider } = req.params;
        if (!isOn(provider)) return res.status(404).json({ success: false, message: 'ไม่รองรับการเชื่อมบัญชีด้วยช่องทางนี้' });
        if (req.user.role === 'admin') return res.status(403).json({ success: false, message: ADMIN_MESSAGE });
        if (await db.get('SELECT id FROM user_social_accounts WHERE user_id = ? AND provider = ?', [req.user.id, provider])) {
            return res.status(409).json({ success: false, message: `กรุณายกเลิกการเชื่อมบัญชี ${label(provider)} เดิมก่อน` });
        }
        // The mock page signs in anyone who types the same name: only an account made with a mock button
        // (already a shared test account) may add another mock link, never a real account
        if (social.providerMode(provider) === 'mock' &&
            !await db.get("SELECT id FROM user_social_accounts WHERE user_id = ? AND provider_user_id LIKE 'mock:%'", [req.user.id])) {
            return res.status(409).json({ success: false, message: `${label(provider)} ยังเป็นโหมดจำลอง จึงเชื่อมกับบัญชีจริงไม่ได้ เชื่อมได้เมื่อผู้ดูแลเปิดใช้ ${label(provider)} จริงแล้ว` });
        }
        const bind = randomToken();
        const ticket = social.putTicket({ provider, userId: req.user.id, bind }, 2 * 60 * 1000);
        res.setHeader('Set-Cookie', `${LINK_COOKIE}=${bind}; Max-Age=120; ${cookieFlags(req)}`);
        res.json({ success: true, url: `/api/auth/social/${provider}/start?link=${encodeURIComponent(ticket)}` });
    } catch (err) {
        next(err);
    }
});

// One unlink at a time per account (the app runs as one server): two requests at the same moment
// would each see the other link as "another way in" and remove both
const unlinking = new Map();
function oneAtATime(userId, work) {
    const run = (unlinking.get(userId) || Promise.resolve()).then(work, work);
    const tail = run.catch(() => {});
    unlinking.set(userId, tail);
    tail.then(() => { if (unlinking.get(userId) === tail) unlinking.delete(userId); });
    return run;
}

// DELETE /api/auth/social/linked/:provider - Never removes the last way into the account
router.delete('/linked/:provider', authenticate, (req, res, next) => oneAtATime(req.user.id, async () => {
    try {
        const { provider } = req.params;
        const row = await db.get('SELECT id FROM user_social_accounts WHERE user_id = ? AND provider = ?', [req.user.id, provider]);
        if (!row) return res.status(404).json({ success: false, message: 'ไม่ได้เชื่อมบัญชีนี้ไว้' });
        const me = await db.get('SELECT email, password_hash FROM users WHERE id = ?', [req.user.id]);
        const others = await db.all('SELECT provider, provider_user_id FROM user_social_accounts WHERE user_id = ? AND id <> ?', [req.user.id, row.id]);
        const blocked = unlinkBlock(me, others);
        if (blocked) return res.status(409).json({ success: false, message: blocked });
        await db.run('DELETE FROM user_social_accounts WHERE id = ?', [row.id]);
        res.json({ success: true, message: `ยกเลิกการเชื่อมบัญชี ${label(provider)} แล้ว` });
    } catch (err) {
        next(err);
    }
}));

module.exports = router;
