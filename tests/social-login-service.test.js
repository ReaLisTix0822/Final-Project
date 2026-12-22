// services/socialLogin.js: which providers are on, one-time state / codes / tickets, reading the profile
const test = require('node:test');
const assert = require('node:assert/strict');
const social = require('../services/socialLogin');

const KEYS = ['GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET', 'FACEBOOK_APP_ID', 'FACEBOOK_APP_SECRET', 'LINE_CHANNEL_ID', 'LINE_CHANNEL_SECRET', 'SOCIAL_LOGIN_MOCK', 'PUBLIC_BASE_URL'];
function withEnv(values, fn) {
    const saved = Object.fromEntries(KEYS.map(k => [k, process.env[k]]));
    for (const k of KEYS) delete process.env[k];
    Object.assign(process.env, values);
    const restore = () => { for (const k of KEYS) { if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k]; } };
    let result;
    try { result = fn(); } catch (err) { restore(); throw err; }
    if (result && typeof result.then === 'function') return result.finally(restore);    // async bodies keep the env until they end
    restore();
    return result;
}

test('provider mode: keys = live, no keys = mock unless SOCIAL_LOGIN_MOCK=false', () => {
    withEnv({}, () => {
        assert.equal(social.providerMode('google'), 'mock');
        assert.deepEqual(social.listProviders().map(p => [p.provider, p.mode]), [['google', 'mock'], ['facebook', 'mock'], ['line', 'mock']]);
    });
    withEnv({ SOCIAL_LOGIN_MOCK: 'false', LINE_CHANNEL_ID: '1', LINE_CHANNEL_SECRET: 's' }, () => {
        assert.equal(social.providerMode('google'), 'off');
        assert.equal(social.providerMode('line'), 'live');
        assert.deepEqual(social.listProviders().map(p => p.provider), ['line']);
    });
    withEnv({ GOOGLE_CLIENT_ID: 'only-id' }, () => assert.equal(social.providerMode('google'), 'mock', 'half a key pair is not live'));
    assert.equal(social.providerMode('twitter'), 'off');
});

test('state is used once, only for its provider, for 10 minutes', () => {
    let now = 1_000_000;
    social._clock(() => now);
    try {
        const a = social.createState({ provider: 'google' });
        assert.equal(social.takeState(a.state, 'line'), null, 'wrong provider');
        const b = social.createState({ provider: 'google', linkUserId: 4 });
        const taken = social.takeState(b.state, 'google');
        assert.equal(taken.linkUserId, 4);
        assert.ok(taken.verifier.length >= 43);
        assert.equal(social.takeState(b.state, 'google'), null, 'second use');
        const c = social.createState({ provider: 'line' });
        now += 10 * 60 * 1000 + 1;
        assert.equal(social.takeState(c.state, 'line'), null, 'expired');
    } finally {
        social._clock(Date.now);
    }
});

test('result codes and tickets are used once and expire', () => {
    let now = 5_000_000;
    social._clock(() => now);
    try {
        const code = social.putResult({ type: 'login', userId: 4 });
        assert.deepEqual(social.takeResult(code), { type: 'login', userId: 4 });
        assert.equal(social.takeResult(code), null);
        const late = social.putResult({ type: 'login', userId: 4 });
        now += 2 * 60 * 1000 + 1;
        assert.equal(social.takeResult(late), null);
        const ticket = social.putTicket({ x: 1 }, 1000);
        assert.deepEqual(social.takeTicket(ticket), { x: 1 });
        assert.equal(social.takeTicket(ticket), null);
        assert.equal(social.takeResult(undefined), null);
    } finally {
        social._clock(Date.now);
    }
});

test('authorize URLs: mock page, live Google with PKCE and the right redirect', () => {
    withEnv({}, () => {
        assert.equal(social.authorizeUrl('line', 'st', 'v'), '/social-mock.html?provider=line&state=st');
    });
    withEnv({ GOOGLE_CLIENT_ID: 'gid', GOOGLE_CLIENT_SECRET: 'gs', PUBLIC_BASE_URL: 'https://shop.example' }, () => {
        const url = new URL(social.authorizeUrl('google', 'st', 'verifier-verifier-verifier-verifier-verifier'));
        assert.equal(url.origin, 'https://accounts.google.com');
        assert.equal(url.searchParams.get('client_id'), 'gid');
        assert.equal(url.searchParams.get('redirect_uri'), 'https://shop.example/api/auth/social/google/callback');
        assert.equal(url.searchParams.get('code_challenge_method'), 'S256');
        assert.equal(url.searchParams.get('scope'), 'openid email profile');
        assert.equal(url.searchParams.get('state'), 'st');
    });
    withEnv({}, () => assert.equal(social.redirectUri('line'), 'http://localhost:3000/api/auth/social/line/callback'));
});

test('mock profile: same e-mail = same account id, never verified', async () => {
    await withEnv({}, async () => {
        const a = await social.fetchProfile('google', { mock_name: 'ทดสอบ', mock_email: 'A@Example.com' }, {});
        const b = await social.fetchProfile('google', { mock_name: 'ชื่ออื่น', mock_email: 'a@example.com' }, {});
        assert.equal(a.providerUserId, b.providerUserId);
        assert.match(a.providerUserId, /^mock:/);
        assert.equal(a.emailVerified, false);
        assert.equal(a.email, 'a@example.com');
        const noEmail = await social.fetchProfile('line', { mock_name: 'ไลน์' }, {});
        assert.equal(noEmail.email, null);
        await assert.rejects(social.fetchProfile('line', { mock_name: '  ' }, {}), e => !!e.userMessage);
    });
});

test('live profiles: Google keeps email_verified, Facebook and LINE are never verified', async () => {
    const replies = {
        'https://oauth2.googleapis.com/token': { access_token: 'gat' },
        'https://openidconnect.googleapis.com/v1/userinfo': { sub: 'g1', email: 'u@example.com', email_verified: true, name: 'กูเกิล' },
        'https://graph.facebook.com/v19.0/oauth/access_token': { access_token: 'fat' },
        'https://graph.facebook.com/v19.0/me': { id: 'f1', email: 'u@example.com', name: 'เฟซ' },
        'https://api.line.me/oauth2/v2.1/token': { access_token: 'lat', id_token: 'idt' },
        'https://api.line.me/oauth2/v2.1/verify': { sub: 'l1', email: 'u@example.com', name: 'ไลน์' }
    };
    const calls = [];
    social.setFetch(async (url, init) => {
        calls.push([String(url).split('?')[0], init]);
        const body = replies[String(url).split('?')[0]];
        return { ok: !!body, status: body ? 200 : 400, json: async () => body || { error: 'x' } };
    });
    try {
        await withEnv({ GOOGLE_CLIENT_ID: 'a', GOOGLE_CLIENT_SECRET: 'b', FACEBOOK_APP_ID: 'c', FACEBOOK_APP_SECRET: 'd', LINE_CHANNEL_ID: 'e', LINE_CHANNEL_SECRET: 'f' }, async () => {
            const g = await social.fetchProfile('google', { code: 'c1' }, { verifier: 'v' });
            assert.deepEqual(g, { provider: 'google', providerUserId: 'g1', email: 'u@example.com', emailVerified: true, name: 'กูเกิล' });
            const f = await social.fetchProfile('facebook', { code: 'c2' }, { verifier: 'v' });
            assert.equal(f.emailVerified, false);
            assert.equal(f.providerUserId, 'f1');
            const l = await social.fetchProfile('line', { code: 'c3' }, { verifier: 'v' });
            assert.equal(l.emailVerified, false);
            assert.equal(l.providerUserId, 'l1');
            await assert.rejects(social.fetchProfile('google', {}, { verifier: 'v' }), e => !!e.userMessage, 'no code');
        });
    } finally {
        social.setFetch(null);
    }
    const tokenCall = calls.find(([u]) => u === 'https://oauth2.googleapis.com/token');
    assert.match(String(tokenCall[1].body), /code_verifier=v/);
});

test('memory stores have a size limit: the oldest entries go first', () => {
    const first = social.putResult({ n: 0 });
    for (let i = 1; i <= social.STORE_LIMIT + 10; i++) social.putResult({ n: i });
    assert.ok(social._storeSizes().results <= social.STORE_LIMIT);
    assert.equal(social.takeResult(first), null, 'the oldest code was dropped');
});
