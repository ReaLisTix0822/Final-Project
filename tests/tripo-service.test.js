// Tripo v3 client: request shapes, answer mapping, safe downloads. A fake fetch only: no real API call, no credits.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createTripoClient } = require('../services/tripoService');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'zz-tripo-'));
test.after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
// fetchImpl that records every call and answers from a list (or a function)
function fakeFetch(answers) {
    const calls = [];
    const impl = async (url, init = {}) => {
        calls.push({ url: String(url), init });
        const next = typeof answers === 'function' ? answers(String(url), init) : answers.shift();
        if (next instanceof Error) throw next;
        return next;
    };
    return { calls, impl };
}
const client = (answers, apiKey = 'k-test') => {
    const f = fakeFetch(answers);
    return { f, c: createTripoClient({ apiKey, fetchImpl: f.impl }) };
};
const glb = (size = 64) => { const b = Buffer.alloc(size); b.write('glTF', 0, 'ascii'); return b; };

test('isConfigured follows the key', () => {
    assert.equal(createTripoClient({ apiKey: '' }).isConfigured(), false);
    assert.equal(createTripoClient({ apiKey: 'k-test' }).isConfigured(), true);
});

test('one picture uses image-to-model with the fixed settings and a Bearer key', async () => {
    const { f, c } = client([json(200, { code: 0, data: { task_id: 't-1', status: 'queued' } })]);
    assert.equal(await c.createTask([{ view: 'front', token: 'tok1' }]), 't-1');
    assert.ok(f.calls[0].url.endsWith('/v3/generation/image-to-model'));
    assert.equal(f.calls[0].init.method, 'POST');
    assert.equal(f.calls[0].init.headers.Authorization, 'Bearer k-test');
    assert.deepEqual(JSON.parse(f.calls[0].init.body), { input: 'tok1', model: 'v3.5-20261108', texture: true, pbr: false, texture_quality: 'standard' });
});

test('several pictures use multiview-to-model with view keys, front first', async () => {
    const { f, c } = client([json(200, { code: 0, data: { task_id: 't-2' } })]);
    assert.equal(await c.createTask([{ view: 'back', token: 'b' }, { view: 'front', token: 'a' }]), 't-2');
    assert.ok(f.calls[0].url.endsWith('/v3/generation/multiview-to-model'));
    const body = JSON.parse(f.calls[0].init.body);
    assert.deepEqual(body.inputs, [{ front: 'a' }, { back: 'b' }]);
    assert.equal(body.model, 'v3.5-20261108');
    assert.equal(body.texture_quality, 'standard');
});

test('upload sends multipart field "file" and returns data.file_token', async () => {
    const file = path.join(tmp, 'zz-photo.png');
    fs.writeFileSync(file, Buffer.from([0x89, 0x50, 0x4e, 0x47]));
    const { f, c } = client([json(200, { code: 0, data: { file_token: 'file_abc' } })]);
    assert.equal(await c.uploadImage(file), 'file_abc');
    assert.ok(f.calls[0].url.endsWith('/v3/files'));
    const form = f.calls[0].init.body;
    assert.ok(form instanceof FormData);
    const sent = form.get('file');
    assert.equal(sent.name, 'zz-photo.png');
    assert.equal(sent.type, 'image/png');
    assert.equal(f.calls[0].init.headers['Content-Type'], undefined, 'fetch must set the multipart boundary itself');
});

test('getTask maps success/progress/model_url and treats cancelled, banned, expired as failed', async () => {
    const { c } = client([
        json(200, { code: 0, data: { status: 'running', progress: 40 } }),
        json(200, { code: 0, data: { status: 'queued' } }),
        json(200, { code: 0, data: { status: 'success', progress: 100, output: { model_url: 'https://cdn.example/m.glb' } } }),
        json(200, { code: 0, data: { status: 'failed', error_message: 'bad image' } }),
        json(200, { code: 0, data: { status: 'cancelled' } }),
        json(200, { code: 0, data: { status: 'banned' } }),
        json(200, { code: 0, data: { status: 'expired' } }),
        json(200, { code: 0, data: { status: 'unknown' } })
    ]);
    assert.deepEqual(await c.getTask('t'), { status: 'running', progress: 40, modelUrl: null, error: null });
    assert.deepEqual(await c.getTask('t'), { status: 'queued', progress: null, modelUrl: null, error: null });
    assert.deepEqual(await c.getTask('t'), { status: 'success', progress: 100, modelUrl: 'https://cdn.example/m.glb', error: null });
    const failed = await c.getTask('t');
    assert.equal(failed.status, 'failed');
    assert.match(failed.error, /Tripo/);
    for (let i = 0; i < 3; i++) assert.equal((await c.getTask('t')).status, 'failed');
    assert.equal((await c.getTask('t')).status, 'running');
});

test('getBalance returns data.balance, and null when Tripo answers an error', async () => {
    const { f, c } = client([json(200, { code: 0, data: { balance: 160.5, frozen: 40 } }), json(401, { code: 1002, message: 'invalid key' })]);
    assert.equal(await c.getBalance(), 160.5);
    assert.ok(f.calls[0].url.endsWith('/v3/account/balance'));
    assert.equal(await c.getBalance(), null);
    assert.equal(await createTripoClient({ apiKey: '' }).getBalance(), null);
});

test('insufficient credits and rate limits become clear Thai messages', async () => {
    const { c } = client([json(403, { code: 2010, message: 'insufficient credits' }), json(429, { code: 2000, message: 'too many' })]);
    await assert.rejects(c.createTask([{ view: 'front', token: 'x' }]), err => /เครดิต Tripo ไม่พอ/.test(err.message) && err.code === 2010);
    await assert.rejects(c.createTask([{ view: 'front', token: 'x' }]), /ลองใหม่/);
});

test('downloadModel stores a real glTF file', async () => {
    const dest = path.join(tmp, 'zz-ok.glb');
    const { c } = client([new Response(glb(128), { status: 200 })]);
    await c.downloadModel('https://cdn.example/m.glb', dest);
    assert.equal(fs.readFileSync(dest).subarray(0, 4).toString(), 'glTF');
});

test('downloadModel refuses a file that is not glTF and leaves no file behind', async () => {
    const dest = path.join(tmp, 'zz-html.glb');
    const { c } = client([new Response('<html>expired</html>', { status: 200 })]);
    await assert.rejects(c.downloadModel('https://cdn.example/m.glb', dest), err => err.kind === 'invalid');
    assert.equal(fs.existsSync(dest), false);
});

test('downloadModel refuses a file over the limit (kind invalid) and a dropped connection is kind network', async () => {
    const big = path.join(tmp, 'zz-big.glb');
    const { c } = client([new Response(glb(2048), { status: 200 }), new TypeError('fetch failed'), new Response('gone', { status: 403 })]);
    await assert.rejects(c.downloadModel('https://cdn.example/m.glb', big, 1024), err => err.kind === 'invalid');
    assert.equal(fs.existsSync(big), false);
    await assert.rejects(c.downloadModel('https://cdn.example/m.glb', big), err => err.kind === 'network');
    await assert.rejects(c.downloadModel('https://cdn.example/m.glb', big), err => err.kind === 'network', 'an expired signed link is retried on the next tick');
    assert.equal(fs.existsSync(big), false);
});

test('no error message ever contains the API key', async () => {
    const key = 'k-secret-123';
    const echo = () => json(401, { code: 1002, message: `bad key ${key}`, suggestion: `check ${key}` });
    const { c } = client(echo, key);
    const messages = [];
    for (const run of [() => c.createTask([{ view: 'front', token: 'x' }]), () => c.getTask('t'), () => c.uploadImage(__filename)]) {
        try { await run(); } catch (err) { messages.push(err.message + ' ' + (err.stack || '')); }
    }
    assert.equal(messages.length, 3);
    for (const m of messages) assert.ok(!m.includes(key), m);
});

test('every Tripo request carries a time limit (a stalled upload cannot hang forever)', async () => {
    const photo = path.join(tmp, 'zz-signal.jpg');
    fs.writeFileSync(photo, 'jpg');
    const { f, c } = client(url => url.endsWith('/files') ? json(200, { code: 0, data: { file_token: 't1' } })
        : url.includes('/tasks/') ? json(200, { code: 0, data: { status: 'running' } })
        : json(200, { code: 0, data: { task_id: 'x' } }));
    await c.uploadImage(photo);
    await c.createTask([{ view: 'front', token: 't1' }]);
    await c.getTask('x');
    assert.equal(f.calls.length, 3);
    for (const call of f.calls) assert.ok(call.init.signal instanceof AbortSignal, call.url);
});

test('a download with no content-length stops as soon as it passes maxBytes', async () => {
    let pulled = 0;
    const body = new ReadableStream({ pull(c) { pulled++; if (pulled > 100) c.close(); else c.enqueue(new Uint8Array(1024)); } });
    const { c } = client([new Response(body, { status: 200 })]);
    const dest = path.join(tmp, 'zz-big.glb');
    await assert.rejects(c.downloadModel('https://cdn.example/zz', dest, 4096), e => e.kind === 'invalid');
    assert.ok(pulled < 20, `read ${pulled} chunks`);
    assert.ok(!fs.existsSync(dest) && !fs.existsSync(dest + '.part'));
});

test('every error the client makes is marked tripo: true (a 502 page, a missing task id), and a disk error is not', async () => {
    const page = new Response('<html>Bad gateway</html>', { status: 502, headers: { 'Content-Type': 'text/html' } });
    const { c } = client([page, json(200, { code: 0, data: {} })]);
    await assert.rejects(c.createTask([{ view: 'front', token: 'a' }]), e => e.tripo === true && e.httpStatus === 502);
    await assert.rejects(c.createTask([{ view: 'front', token: 'a' }]), e => e.tripo === true);
    await assert.rejects(c.uploadImage(path.join(tmp, 'zz-missing.png')), e => e.code === 'ENOENT' && !e.tripo);
});
