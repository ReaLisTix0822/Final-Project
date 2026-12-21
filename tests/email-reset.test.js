// "Forgot password" by e-mail: a 6-digit code is mailed at once, no admin needed (admins stay the fallback)
const test = require('node:test');
const assert = require('node:assert/strict');
const { startApi } = require('./helpers/api');
const mailer = require('../services/mailer');
const passwordReset = require('../services/passwordReset');

const NEW_PASSWORD = 'new-password-1';
const MESSAGE_OK = res => assert.ok(res.success && /ส่งรหัส/.test(res.message), JSON.stringify(res));

test('e-mail reset: code mailed only to real members, one live code, limits', async t => {
    const api = await startApi();
    t.after(() => api.close());
    const { call, db } = api;
    const sent = [];
    mailer.setSender(async mail => { sent.push(mail); });
    passwordReset.resetLimits();
    t.after(() => { mailer.setSender(null); passwordReset.resetLimits(); });
    const settle = async n => { for (let i = 0; i < 100 && sent.length < n; i++) await new Promise(r => setTimeout(r, 10)); await new Promise(r => setTimeout(r, 30)); };
    const ask = email => call('POST', '/auth/forgot-password/email', { email });
    const age = seconds => db.run(`UPDATE password_resets SET requested_at = datetime(requested_at, '-${seconds} seconds')`);

    assert.equal((await ask('')).code, 400);
    const known = await ask('u4@example.com');
    MESSAGE_OK(known);
    assert.equal(known.resend_after, 60);
    await settle(1);
    assert.equal(sent.length, 1);
    assert.equal(sent[0].to, 'u4@example.com');
    const code = sent[0].text.match(/\b(\d{6})\b/)[1];
    assert.ok(/15 นาที/.test(sent[0].text), 'says how long the code lasts');
    assert.ok(sent[0].html.includes(code));

    const unknown = await ask('nobody@example.com');
    const admin = await ask('u1@example.com');
    await settle(2);
    assert.deepEqual(unknown, known, 'same answer for an unknown e-mail');
    assert.deepEqual(admin, known, 'same answer for an admin');
    assert.equal(sent.length, 1, 'nothing mailed to unknown e-mails or admins');

    const row = await db.get("SELECT status, contact_by, issued_by FROM password_resets WHERE user_id = 4");
    assert.deepEqual([row.status, row.contact_by, row.issued_by], ['issued', 'auto_email', null]);
    assert.equal((await call('GET', '/admin/password-resets', undefined, 1)).data.length, 0, 'admins do not see e-mailed codes as requests');

    MESSAGE_OK(await ask('u4@example.com'));
    await settle(2);
    assert.equal(sent.length, 1, 'no second mail within 60 seconds');

    await age(61);
    await ask('u4@example.com');
    await settle(2);
    assert.equal(sent.length, 2, 'a new code after 60 seconds');
    const newCode = sent[1].text.match(/\b(\d{6})\b/)[1];
    assert.equal((await db.get("SELECT COUNT(*) AS n FROM password_resets WHERE user_id = 4 AND status = 'issued'")).n, 1, 'the old code is replaced');

    // check the code first (step 2), then set the password (step 3)
    const verify = c => call('POST', '/auth/verify-reset-code', { email: 'u4@example.com', code: c });
    if (newCode !== code) assert.equal((await verify(code)).code, 400, 'the replaced code no longer works');
    assert.equal((await verify('000000' === newCode ? '111111' : '000000')).code, 400);
    assert.equal((await verify(newCode)).code, 200);
    assert.equal((await verify(newCode)).code, 200, 'checking does not use the code up');
    const reset = await call('POST', '/auth/reset-password', { email: 'u4@example.com', code: newCode, new_password: NEW_PASSWORD });
    assert.equal(reset.code, 200, JSON.stringify(reset));
    assert.equal((await call('POST', '/auth/login', { email: 'u4@example.com', password: NEW_PASSWORD })).code, 200);
    assert.equal((await verify(newCode)).code, 400, 'used once');

    // at most 5 mails an hour for one account
    passwordReset.resetLimits();   // the per-place limit (10 asks / 10 min) is tested on its own below
    for (let i = 0; i < 6; i++) { await age(61); await ask('u5@example.com'); await settle(sent.length + 1); }   // like a person: one ask after the other
    assert.equal(sent.filter(m => m.to === 'u5@example.com').length, 5);
});

test('e-mail reset: 5 wrong tries end the code, right checks give the try back', async t => {
    const api = await startApi();
    t.after(() => api.close());
    const { call, db } = api;
    const sent = [];
    mailer.setSender(async mail => { sent.push(mail); });
    passwordReset.resetLimits();
    t.after(() => { mailer.setSender(null); passwordReset.resetLimits(); });
    await call('POST', '/auth/forgot-password/email', { email: 'u4@example.com' });
    for (let i = 0; i < 100 && !sent.length; i++) await new Promise(r => setTimeout(r, 10));
    const code = sent[0].text.match(/\b(\d{6})\b/)[1];
    const wrong = code === '123456' ? '654321' : '123456';
    const verify = c => call('POST', '/auth/verify-reset-code', { email: 'u4@example.com', code: c });

    for (let i = 0; i < 4; i++) assert.equal((await verify(wrong)).code, 400);
    assert.equal((await verify(code)).code, 200, 'right after 4 wrong tries');
    assert.equal((await call('POST', '/auth/reset-password', { email: 'u4@example.com', code, new_password: NEW_PASSWORD })).code, 200, 'the check gave its try back');

    await db.run("UPDATE password_resets SET requested_at = datetime(requested_at, '-61 seconds')");
    await call('POST', '/auth/forgot-password/email', { email: 'u4@example.com' });
    for (let i = 0; i < 100 && sent.length < 2; i++) await new Promise(r => setTimeout(r, 10));
    const second = sent[1].text.match(/\b(\d{6})\b/)[1];
    for (let i = 0; i < 5; i++) await verify(second === '123456' ? '654321' : '123456');
    assert.equal((await verify(second)).code, 400, 'locked after 5 wrong tries');

    await db.run("UPDATE password_resets SET requested_at = datetime(requested_at, '-61 seconds')");
    await call('POST', '/auth/forgot-password/email', { email: 'u4@example.com' });
    for (let i = 0; i < 100 && sent.length < 3; i++) await new Promise(r => setTimeout(r, 10));
    await db.run("UPDATE password_resets SET expires_at = datetime('now', '-1 minutes') WHERE status = 'issued'");
    assert.equal((await verify(sent[2].text.match(/\b(\d{6})\b/)[1])).code, 400, 'expired');
});

test('e-mail reset: too many asks from one place get 429', async t => {
    const api = await startApi();
    t.after(() => api.close());
    passwordReset.resetLimits();
    mailer.setSender(async () => {});
    t.after(() => { mailer.setSender(null); passwordReset.resetLimits(); });
    const codes = [];
    for (let i = 0; i < 11; i++) codes.push((await api.call('POST', '/auth/forgot-password/email', { email: `nobody${i}@example.com` })).code);
    assert.deepEqual(codes.slice(0, 10), Array(10).fill(200));
    assert.equal(codes[10], 429);
});

test('mailer: without SMTP settings it only writes the mail to the server log', async t => {
    const saved = { ...process.env };
    t.after(() => { for (const k of ['SMTP_HOST', 'SMTP_USER', 'SMTP_PASS']) { if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k]; } });
    for (const k of ['SMTP_HOST', 'SMTP_USER', 'SMTP_PASS']) delete process.env[k];
    mailer.setSender(null);
    const lines = [];
    const log = console.log;
    console.log = (...args) => lines.push(args.join(' '));
    try {
        assert.equal(mailer.isMock(), true);
        await mailer.send({ to: 'someone@example.com', subject: 'ทดสอบ', text: 'รหัส 123456', html: '<p>123456</p>' });
    } finally {
        console.log = log;
    }
    assert.ok(lines.some(l => /\[mail:mock\]/.test(l) && l.includes('123456')), lines.join('\n'));
    assert.ok(!lines.some(l => l.includes('someone@example.com')), 'the address is masked in the log');
});
