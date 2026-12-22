// Sign-in with Google / Facebook / LINE.
// A provider is "live" when both of its keys are in .env, otherwise it runs as a mock (our own page social-mock.html,
// nothing leaves the machine) unless SOCIAL_LOGIN_MOCK=false, which hides it. Like services/mailer.js, adding the keys
// switches a provider to the real thing without changing code.
// Everything short-lived (state, one-time result codes, tickets) is kept in memory: the app runs as one server.
// Never log a secret, token, state or code from here.
const crypto = require('crypto');

const PROVIDERS = ['google', 'facebook', 'line'];
const LABELS = { google: 'Google', facebook: 'Facebook', line: 'LINE' };

const STATE_MS = 10 * 60 * 1000;
// At most this many waiting entries per store: someone pressing "start" in a loop cannot fill the memory
const STORE_LIMIT = 5000;
const RESULT_MS = 2 * 60 * 1000;

const KEYS = {
    google: ['GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET'],
    facebook: ['FACEBOOK_APP_ID', 'FACEBOOK_APP_SECRET'],
    line: ['LINE_CHANNEL_ID', 'LINE_CHANNEL_SECRET']
};

const ENDPOINTS = {
    google: {
        authorize: 'https://accounts.google.com/o/oauth2/v2/auth',
        token: 'https://oauth2.googleapis.com/token',
        profile: 'https://openidconnect.googleapis.com/v1/userinfo',
        scope: 'openid email profile',
        pkce: true
    },
    facebook: {
        authorize: 'https://www.facebook.com/v19.0/dialog/oauth',
        token: 'https://graph.facebook.com/v19.0/oauth/access_token',
        profile: 'https://graph.facebook.com/v19.0/me',
        scope: 'email public_profile',
        pkce: false
    },
    line: {
        authorize: 'https://access.line.me/oauth2/v2.1/authorize',
        token: 'https://api.line.me/oauth2/v2.1/token',
        profile: 'https://api.line.me/oauth2/v2.1/verify',
        scope: 'openid profile email',
        pkce: true
    }
};

let now = Date.now;
let fetchImpl = null;
const states = new Map();
const results = new Map();
const tickets = new Map();

function _clock(fn) { now = fn || Date.now; }
function setFetch(fn) { fetchImpl = fn; }
const doFetch = (...args) => (fetchImpl || fetch)(...args);

function providerMode(provider) {
    if (!PROVIDERS.includes(provider)) return 'off';
    if (KEYS[provider].every(k => process.env[k])) return 'live';
    return process.env.SOCIAL_LOGIN_MOCK === 'false' ? 'off' : 'mock';
}

function listProviders() {
    return PROVIDERS.map(provider => ({ provider, label: LABELS[provider], mode: providerMode(provider) }))
        .filter(p => p.mode !== 'off');
}

function redirectUri(provider) {
    const base = String(process.env.PUBLIC_BASE_URL || 'http://localhost:3000').replace(/\/+$/, '');
    return `${base}/api/auth/social/${provider}/callback`;
}

const random = () => crypto.randomBytes(32).toString('base64url');

function prune(map) {
    const t = now();
    for (const [key, entry] of map) if (entry.expires <= t) map.delete(key);
}

function put(map, value, ttlMs) {
    prune(map);
    // A Map keeps insertion order: the first keys are the oldest
    for (const key of map.keys()) {
        if (map.size < STORE_LIMIT) break;
        map.delete(key);
    }
    const key = random();
    map.set(key, { value, expires: now() + ttlMs });
    return key;
}

function take(map, key) {
    if (typeof key !== 'string' || !map.has(key)) return null;
    const entry = map.get(key);
    map.delete(key);
    return entry.expires > now() ? entry.value : null;
}

function createState({ provider, linkUserId = null }) {
    const verifier = random();
    const state = put(states, { provider, verifier, linkUserId }, STATE_MS);
    return { state, verifier };
}

function takeState(state, provider) {
    const entry = take(states, state);
    return entry && entry.provider === provider ? entry : null;
}

const putResult = obj => put(results, obj, RESULT_MS);
const takeResult = code => take(results, code);
const putTicket = (obj, ttlMs = STATE_MS) => put(tickets, obj, ttlMs);
const takeTicket = ticket => take(tickets, ticket);

function authorizeUrl(provider, state, verifier) {
    if (providerMode(provider) === 'mock') {
        return `/social-mock.html?provider=${encodeURIComponent(provider)}&state=${encodeURIComponent(state)}`;
    }
    const e = ENDPOINTS[provider];
    const url = new URL(e.authorize);
    url.searchParams.set('response_type', 'code');
    url.searchParams.set('client_id', process.env[KEYS[provider][0]]);
    url.searchParams.set('redirect_uri', redirectUri(provider));
    url.searchParams.set('scope', provider === 'facebook' ? e.scope.replace(' ', ',') : e.scope);
    url.searchParams.set('state', state);
    if (e.pkce) {
        url.searchParams.set('code_challenge', crypto.createHash('sha256').update(verifier).digest('base64url'));
        url.searchParams.set('code_challenge_method', 'S256');
    }
    return url.toString();
}

function failure(userMessage) {
    const err = new Error(userMessage);
    err.userMessage = userMessage;
    return err;
}

async function getJson(url, init) {
    let res;
    try {
        res = await doFetch(url, init);
    } catch {
        throw failure('ติดต่อผู้ให้บริการไม่ได้ กรุณาลองใหม่อีกครั้ง');
    }
    const body = await res.json().catch(() => null);
    if (!res.ok || !body) throw failure('ผู้ให้บริการไม่ยืนยันการเข้าสู่ระบบ กรุณาลองใหม่อีกครั้ง');
    return body;
}

const form = data => ({
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(data).toString()
});

const cleanEmail = value => {
    const email = String(value || '').trim().toLowerCase();
    return email && email.length <= 191 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : null;
};
const cleanName = value => String(value || '').trim().slice(0, 150);

function mockProfile(provider, query) {
    const name = cleanName(query.mock_name);
    if (!name) throw failure('กรุณากรอกชื่อที่จะแสดง');
    const email = cleanEmail(query.mock_email);
    const key = (email || name).toLowerCase();
    return {
        provider,
        providerUserId: 'mock:' + crypto.createHash('sha256').update(key).digest('hex').slice(0, 32),
        email,
        emailVerified: false,       // mock mode can never prove who owns an e-mail
        name
    };
}

// (provider, callback query, state entry) -> { provider, providerUserId, email, emailVerified, name }
async function fetchProfile(provider, query, entry) {
    if (providerMode(provider) === 'mock') return mockProfile(provider, query);
    if (!query.code) throw failure('ไม่ได้รับการยืนยันจากผู้ให้บริการ กรุณาลองใหม่อีกครั้ง');
    const [idKey, secretKey] = KEYS[provider];
    const e = ENDPOINTS[provider];
    const base = { client_id: process.env[idKey], redirect_uri: redirectUri(provider), code: query.code };

    if (provider === 'google') {
        const token = await getJson(e.token, form({ ...base, client_secret: process.env[secretKey], grant_type: 'authorization_code', code_verifier: entry.verifier }));
        const p = await getJson(e.profile, { headers: { Authorization: `Bearer ${token.access_token}` } });
        if (!p.sub) throw failure('ผู้ให้บริการไม่ส่งข้อมูลบัญชีมา กรุณาลองใหม่อีกครั้ง');
        return { provider, providerUserId: String(p.sub), email: cleanEmail(p.email), emailVerified: p.email_verified === true, name: cleanName(p.name) };
    }
    if (provider === 'facebook') {
        const tokenUrl = new URL(e.token);
        for (const [k, v] of Object.entries({ ...base, client_secret: process.env[secretKey] })) tokenUrl.searchParams.set(k, v);
        const token = await getJson(tokenUrl.toString());
        const profileUrl = new URL(e.profile);
        profileUrl.searchParams.set('fields', 'id,name,email');
        profileUrl.searchParams.set('access_token', token.access_token);
        const p = await getJson(profileUrl.toString());
        if (!p.id) throw failure('ผู้ให้บริการไม่ส่งข้อมูลบัญชีมา กรุณาลองใหม่อีกครั้ง');
        return { provider, providerUserId: String(p.id), email: cleanEmail(p.email), emailVerified: false, name: cleanName(p.name) };
    }
    // LINE: the id_token is checked by LINE's own verify endpoint
    const token = await getJson(e.token, form({ ...base, client_secret: process.env[secretKey], grant_type: 'authorization_code', code_verifier: entry.verifier }));
    if (!token.id_token) throw failure('ผู้ให้บริการไม่ส่งข้อมูลบัญชีมา กรุณาลองใหม่อีกครั้ง');
    const p = await getJson(e.profile, form({ id_token: token.id_token, client_id: process.env[idKey] }));
    if (!p.sub) throw failure('ผู้ให้บริการไม่ส่งข้อมูลบัญชีมา กรุณาลองใหม่อีกครั้ง');
    return { provider, providerUserId: String(p.sub), email: cleanEmail(p.email), emailVerified: false, name: cleanName(p.name) };
}

module.exports = {
    PROVIDERS, LABELS, providerMode, listProviders, redirectUri,
    createState, takeState, authorizeUrl, fetchProfile,
    putResult, takeResult, putTicket, takeTicket,
    setFetch, _clock, STORE_LIMIT,
    _storeSizes: () => ({ states: states.size, results: results.size, tickets: tickets.size })
};
