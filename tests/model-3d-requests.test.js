// 3D model requests: a seller asks, an admin generates with Tripo (a fake client here, never the real API), publishes or rejects
const test = require('node:test');
const assert = require('node:assert/strict');
const { startApi } = require('./helpers/api');

let api;
test.before(async () => { api = await startApi(); });
test.after(async () => { await api.close(); });

test('schema: model_3d_requests has every column and cascades with its product', async () => {
    const cols = (await api.db.all('PRAGMA table_info(model_3d_requests)')).map(c => c.name);
    for (const c of ['product_id', 'requested_by', 'image_urls', 'view_labels', 'seller_note', 'status', 'tripo_task_id', 'progress', 'model_url', 'reject_reason', 'admin_note', 'handled_by', 'generation_started_at', 'created_at', 'updated_at']) {
        assert.ok(cols.includes(c), c);
    }
    await api.db.run("INSERT INTO model_3d_requests (product_id, requested_by, image_urls, view_labels) VALUES (2, 2, '[]', '[]')");
    assert.equal((await api.db.get('SELECT status FROM model_3d_requests WHERE product_id = 2')).status, 'pending');
    await api.db.run('PRAGMA foreign_keys = ON');
    await api.db.run('DELETE FROM products WHERE id = 2');
    assert.equal(await api.count('model_3d_requests'), 0);
});

// ---------- Seller requests (Task 3) ----------
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const model3d = require('../services/model3dRequests');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'zz-model3d-'));
const publicDir = path.join(tmp, 'public');
const modelsDir = path.join(publicDir, 'uploads', 'models');
fs.mkdirSync(path.join(publicDir, 'uploads', 'products'), { recursive: true });
fs.mkdirSync(modelsDir, { recursive: true });
const photo = name => { fs.writeFileSync(path.join(publicDir, 'uploads', 'products', name), Buffer.from('zz-photo')); return `/uploads/products/${name}`; };
test.after(() => fs.rmSync(tmp, { recursive: true, force: true }));

// A fake Tripo client: counts calls, answers from what the test sets
function fakeTripo(overrides = {}) {
    const fake = {
        calls: { upload: 0, create: 0, get: 0, download: 0 },
        task: { status: 'running', progress: 40, modelUrl: null, error: null },
        isConfigured: () => true,
        async uploadImage() { fake.calls.upload++; return 'tok-' + fake.calls.upload; },
        async createTask() { fake.calls.create++; await new Promise(r => setTimeout(r, 20)); return 'task-' + fake.calls.create; },
        async getTask() { fake.calls.get++; return { ...fake.task }; },
        async getBalance() { return 160; },
        async downloadModel(url, dest) { fake.calls.download++; const b = Buffer.alloc(32); b.write('glTF'); fs.writeFileSync(dest, b); },
        ...overrides
    };
    return fake;
}
let clock = Date.parse('2026-12-23T05:00:00Z');
const now = () => clock;
model3d.configure({ client: fakeTripo(), publicDir, modelsDir, now });

const A = photo('zz-a.jpg');
const B = photo('zz-b.png');
const C = photo('zz-c.webp');
const front = [{ url: A, view: 'front' }];
const reset = async () => {
    await api.db.run('DELETE FROM model_3d_requests');
    await api.db.run('DELETE FROM notifications');
    await api.db.run("UPDATE products SET image_url = ?, model_3d_url = NULL WHERE id = 1", [A]);
    await api.db.run('DELETE FROM product_images WHERE product_id = 1');
    await api.db.run('INSERT INTO product_images (product_id, image_url, alt_text, sort_order) VALUES (1, ?, ?, 0), (1, ?, ?, 1), (1, ?, ?, 2)', [A, 'a', B, 'b', C, 'c']);
};

test('seller sees the pictures that can be used, main picture first', async () => {
    await reset();
    const res = await api.call('GET', '/model3d/products/1', undefined, 2);
    assert.equal(res.code, 200);
    assert.equal(res.data.request, null);
    assert.deepEqual(res.data.images.map(i => i.url), [A, B, C]);
});

test('seller asks for a model with one picture: pending, admins notified, no task id in the answer', async () => {
    await reset();
    const res = await api.call('POST', '/model3d/products/1/requests', { images: front, note: 'ช่วยด้วยครับ' }, 2);
    assert.equal(res.code, 201, res.message);
    assert.equal(res.data.request.status, 'pending');
    assert.deepEqual(res.data.request.image_urls, [A]);
    assert.deepEqual(res.data.request.view_labels, ['front']);
    assert.equal(res.data.request.seller_note, 'ช่วยด้วยครับ');
    assert.ok(!('tripo_task_id' in res.data.request));
    const note = await api.db.get("SELECT user_id, link FROM notifications WHERE type = 'model3d_request'");
    assert.equal(note.user_id, 1);
    assert.equal(note.link, '/admin-3d-models.html');
});

test('admin_note reaches the admin list only, never the seller', async () => {
    await reset();
    await api.db.run("INSERT INTO model_3d_requests (product_id, requested_by, image_urls, view_labels, status, reject_reason, admin_note) VALUES (1, 2, ?, '[\"front\"]', 'failed', 'สำหรับผู้ขาย', 'zz-admin-only')", [JSON.stringify([A])]);
    const seller = await api.call('GET', '/model3d/products/1', undefined, 2);
    assert.equal(seller.code, 200);
    assert.ok(!('admin_note' in seller.data.request));
    assert.ok(!JSON.stringify(seller.data).includes('zz-admin-only'));
    const admin = await api.call('GET', '/model3d/admin/requests', undefined, 1);
    assert.equal(admin.code, 200);
    assert.equal(admin.data.find(r => r.product_id === 1).admin_note, 'zz-admin-only');
});

test('only the owner of an approved store may ask', async () => {
    await reset();
    assert.equal((await api.call('POST', '/model3d/products/1/requests', { images: front }, 3)).code, 403);
    assert.equal((await api.call('POST', '/model3d/products/1/requests', { images: front }, 4)).code, 403);
    assert.equal((await api.call('POST', '/model3d/products/4/requests', { images: front }, 6)).code, 403);
    assert.equal((await api.call('POST', '/model3d/products/1/requests', { images: front })).code, 401);
    assert.equal((await api.call('GET', '/model3d/products/1', undefined, 3)).code, 403);
    assert.equal((await api.call('POST', '/model3d/products/999/requests', { images: front }, 2)).code, 404);
    assert.equal(await api.count('model_3d_requests'), 0);
});

test('pictures must be the product\'s own uploads, 1-4, front first, views unique', async () => {
    await reset();
    const other = photo('zz-other.jpg');
    const gif = photo('zz-anim.gif');
    await api.db.run('INSERT INTO product_images (product_id, image_url, alt_text, sort_order) VALUES (1, ?, ?, 3)', [gif, 'gif']);   // its own, but a GIF
    const bad = [
        [],
        [{ url: '/images/x.webp', view: 'front' }],
        [{ url: 'https://evil.example/x.jpg', view: 'front' }],
        [{ url: '/uploads/products/../../server.js', view: 'front' }],
        [{ url: other, view: 'front' }],                                  // another product's upload
        [{ url: gif, view: 'front' }],
        [{ url: A, view: 'left' }],
        [{ url: A, view: 'front' }, { url: B, view: 'back' }, { url: C, view: 'back' }],
        [{ url: A, view: 'front' }, { url: B, view: 'top' }],
        [{ url: A, view: 'front' }, { url: A, view: 'left' }],
        [{ url: A, view: 'front' }, { url: B, view: 'left' }, { url: C, view: 'back' }, { url: A, view: 'right' }, { url: B, view: 'right' }]
    ];
    for (const images of bad) {
        const res = await api.call('POST', '/model3d/products/1/requests', { images }, 2);
        assert.equal(res.code, 400, JSON.stringify(images));
    }
    assert.equal((await api.call('POST', '/model3d/products/1/requests', { images: front, note: 'ก'.repeat(301) }, 2)).code, 400);
    assert.equal(await api.count('model_3d_requests'), 0);
    const ok = await api.call('POST', '/model3d/products/1/requests', { images: [{ url: B, view: 'back' }, { url: A, view: 'front' }, { url: C, view: 'left' }] }, 2);
    assert.equal(ok.code, 201, ok.message);
    assert.deepEqual(ok.data.request.view_labels, ['front', 'left', 'back']);
    assert.deepEqual(ok.data.request.image_urls, [A, C, B]);
});

test('one open request per product; a finished one allows a new request', async () => {
    await reset();
    const first = await api.call('POST', '/model3d/products/1/requests', { images: front }, 2);
    assert.equal((await api.call('POST', '/model3d/products/1/requests', { images: front }, 2)).code, 409);
    assert.equal((await api.call('PUT', `/model3d/requests/${first.data.request.id}/cancel`, {}, 2)).code, 200);
    assert.equal((await api.call('POST', '/model3d/products/1/requests', { images: front }, 2)).code, 201);
    const latest = await api.call('GET', '/model3d/products/1', undefined, 2);
    assert.equal(latest.data.request.status, 'pending');
});

test('M8: two requests sent at the same moment make one request, the other gets 409', async () => {
    await reset();
    const [a, b] = await Promise.all([1, 2].map(() => api.call('POST', '/model3d/products/1/requests', { images: front }, 2)));
    assert.deepEqual([a.code, b.code].sort(), [201, 409]);
    assert.equal(await api.count('model_3d_requests'), 1);
});

test('cancel works only while pending, and only for the owner', async () => {
    await reset();
    const r = (await api.call('POST', '/model3d/products/1/requests', { images: front }, 2)).data.request;
    assert.equal((await api.call('PUT', `/model3d/requests/${r.id}/cancel`, {}, 3)).code, 403);
    await api.db.run("UPDATE model_3d_requests SET status = 'generating' WHERE id = ?", [r.id]);
    assert.equal((await api.call('PUT', `/model3d/requests/${r.id}/cancel`, {}, 2)).code, 409);
    await api.db.run("UPDATE model_3d_requests SET status = 'pending' WHERE id = ?", [r.id]);
    const res = await api.call('PUT', `/model3d/requests/${r.id}/cancel`, {}, 2);
    assert.equal(res.code, 200);
    assert.equal(res.data.request.status, 'cancelled');
});

test('seller removes a published model: url cleared, product_3d_models row gone, file deleted', async () => {
    await reset();
    const file = path.join(modelsDir, 'zz-model-1.glb');
    fs.writeFileSync(file, 'glTF');
    await api.db.run("UPDATE products SET model_3d_url = '/uploads/models/zz-model-1.glb' WHERE id = 1");
    await api.db.run("INSERT INTO product_3d_models (product_id, model_url, status, source_image_count) VALUES (1, '/uploads/models/zz-model-1.glb', 'completed', 1)");
    await api.db.run("INSERT INTO model_3d_requests (product_id, requested_by, image_urls, view_labels, status, model_url) VALUES (1, 2, ?, ?, 'published', '/uploads/models/zz-model-1.glb')", [JSON.stringify([A]), JSON.stringify(['front'])]);
    assert.equal((await api.call('DELETE', '/model3d/products/1/model', undefined, 3)).code, 403);
    const res = await api.call('DELETE', '/model3d/products/1/model', undefined, 2);
    assert.equal(res.code, 200, res.message);
    assert.equal((await api.db.get('SELECT model_3d_url FROM products WHERE id = 1')).model_3d_url, null);
    assert.ok(!(await api.db.get('SELECT id FROM product_3d_models WHERE product_id = 1')));
    assert.equal(fs.existsSync(file), false);
});

// ---------- Admin: generate, follow, publish, reject (Task 4) ----------
const ask = async (images = front) => (await api.call('POST', '/model3d/products/1/requests', { images }, 2)).data.request;
const row = id => api.db.get('SELECT * FROM model_3d_requests WHERE id = ?', [id]);
const modelFiles = () => fs.readdirSync(modelsDir).filter(f => f.startsWith('model-'));
const clearModels = () => { for (const f of fs.readdirSync(modelsDir)) fs.rmSync(path.join(modelsDir, f), { force: true }); };
const generate = id => api.call('POST', `/model3d/admin/requests/${id}/generate`, {}, 1);
async function generating(fake) {
    model3d.configure({ client: fake });
    const r = await ask();
    assert.equal((await generate(r.id)).code, 202);
    return r;
}

test('admin generates: one Tripo call even when pressed twice at once', async () => {
    await reset(); clearModels();
    const fake = fakeTripo();
    model3d.configure({ client: fake });
    const r = await ask();
    const codes = (await Promise.all([generate(r.id), generate(r.id)])).map(x => x.code).sort();
    assert.deepEqual(codes, [202, 409]);
    assert.equal(fake.calls.create, 1);
    const saved = await row(r.id);
    assert.equal(saved.status, 'generating');
    assert.equal(saved.tripo_task_id, 'task-1');
    assert.equal(saved.handled_by, 1);
    assert.ok(await api.db.get("SELECT action_id FROM admin_actions WHERE action = 'product_model3d_generate' AND target_id = 1"));
});

test('generate without a key answers 503 and the request stays pending', async () => {
    await reset();
    const fake = fakeTripo({ isConfigured: () => false });
    model3d.configure({ client: fake });
    const r = await ask();
    const res = await generate(r.id);
    assert.equal(res.code, 503);
    assert.match(res.message, /TRIPO_API_KEY/);
    assert.equal((await row(r.id)).status, 'pending');
    assert.equal(fake.calls.upload, 0);
});

test('a picture deleted after the request fails without calling Tripo', async () => {
    await reset();
    const gone = photo('zz-gone.jpg');
    await api.db.run('UPDATE products SET image_url = ? WHERE id = 1', [gone]);
    const fake = fakeTripo();
    model3d.configure({ client: fake });
    const r = await ask([{ url: gone, view: 'front' }]);
    fs.rmSync(path.join(publicDir, gone));
    const res = await generate(r.id);
    assert.equal(res.code, 409);
    const saved = await row(r.id);
    assert.equal(saved.status, 'failed');
    assert.match(saved.reject_reason, /ไม่พบไฟล์รูป/);
    assert.equal(fake.calls.upload, 0);
    assert.equal(fake.calls.create, 0);
});

test('Tripo refusing the task (no credits) marks it failed with the Thai reason, and the seller is told', async () => {
    await reset();
    const fake = fakeTripo({ async createTask() { throw Object.assign(new Error('เครดิต Tripo ไม่พอ กรุณาเติมเครดิตก่อน แล้วค่อยสร้างใหม่'), { code: 2010, tripo: true }); } });
    model3d.configure({ client: fake });
    const r = await ask();
    const res = await generate(r.id);
    assert.equal(res.code, 502);
    assert.match(res.message, /เครดิต Tripo ไม่พอ/);
    assert.equal((await row(r.id)).status, 'failed');
    assert.ok(await api.db.get("SELECT id FROM notifications WHERE user_id = 2 AND type = 'model3d_update'"));
});

const SELLER_FAIL = 'สร้างโมเดล 3 มิติไม่สำเร็จ ผู้ดูแลได้รับแจ้งแล้ว ยกเลิกคำขอแล้วส่งใหม่ได้';

test('M1: Tripo refusing (no credits) shows the seller a plain message, the admin the real cause', async () => {
    await reset();
    model3d.configure({ client: fakeTripo({ async createTask() { throw Object.assign(new Error('เครดิต Tripo ไม่พอ กรุณาเติมเครดิตก่อน แล้วค่อยสร้างใหม่'), { code: 2010, httpStatus: 403, tripo: true }); } }) });
    const r = await ask();
    assert.equal((await generate(r.id)).code, 502);
    const saved = await row(r.id);
    assert.equal(saved.reject_reason, SELLER_FAIL);
    assert.match(saved.admin_note, /เครดิต Tripo ไม่พอ/);
    const note = await api.db.get("SELECT message FROM notifications WHERE user_id = 2 AND type = 'model3d_update' ORDER BY id DESC LIMIT 1");
    assert.ok(note && !note.message.includes('เครดิต'), note && note.message);
    const seller = await api.call('GET', '/model3d/products/1', undefined, 2);
    assert.equal(seller.data.request.reject_reason, SELLER_FAIL);
    model3d.configure({ client: fakeTripo() });
});

test('M2: a network error while starting the task warns the admin that credits may be spent', async () => {
    await reset();
    model3d.configure({ client: fakeTripo({ async createTask() { throw Object.assign(new Error('ติดต่อ Tripo ไม่ได้ กรุณาลองใหม่อีกครั้ง'), { kind: 'network', tripo: true }); } }) });
    const r = await ask();
    const res = await generate(r.id);
    assert.equal(res.code, 502);
    const M2 = 'ติดต่อ Tripo ไม่ได้ระหว่างส่งงาน งานอาจเริ่มและหักเครดิตไปแล้ว ตรวจยอดเครดิตก่อนลองใหม่';
    assert.equal((await row(r.id)).admin_note, M2);
    assert.equal(res.message, M2);
    model3d.configure({ client: fakeTripo() });
});

test('M3: a server error (no kind/code) never puts its text or a path in reject_reason or admin_note', async () => {
    await reset();
    model3d.configure({ client: fakeTripo({ async uploadImage() { throw Object.assign(new Error(`ENOENT: no such file or directory, open '${publicDir}/uploads/products/zz-a.jpg'`), { code: 'ENOENT', errno: -2 }); } }) });
    const r = await ask();
    const res = await generate(r.id);
    assert.equal(res.code, 502);
    const saved = await row(r.id);
    assert.equal(saved.admin_note, 'เกิดข้อผิดพลาดในเซิร์ฟเวอร์ระหว่างส่งงาน');
    for (const text of [saved.reject_reason, saved.admin_note, res.message]) {
        assert.ok(!text.includes(publicDir) && !text.includes('ENOENT'), text);
    }
    model3d.configure({ client: fakeTripo() });
});

test('I1: a disk error while saving the model never puts a server path in admin_note', async () => {
    await reset(); clearModels();
    const fake = fakeTripo({ async downloadModel(url, dest) { throw Object.assign(new Error(`EACCES: permission denied, open '${dest}.part'`), { code: 'EACCES' }); } });
    const r = await generating(fake);
    fake.task = { status: 'success', progress: 100, modelUrl: 'https://cdn.example/m.glb', error: null };
    await model3d.tick();
    const saved = await row(r.id);
    assert.equal(saved.status, 'failed');
    assert.ok(!saved.admin_note.includes(modelsDir) && !saved.admin_note.includes('EACCES'), saved.admin_note);
    model3d.configure({ client: fakeTripo() });
});

test('I2: a Tripo error with only an HTTP status (502 page) is reported as Tripo\'s, not as our server\'s', async () => {
    await reset();
    model3d.configure({ client: fakeTripo({ async createTask() { throw Object.assign(new Error('Tripo ตอบกลับผิดพลาด (รหัส 502)'), { httpStatus: 502, tripo: true }); } }) });
    const r = await ask();
    const res = await generate(r.id);
    assert.equal(res.code, 502);
    assert.equal((await row(r.id)).admin_note, 'Tripo ตอบกลับผิดพลาด (รหัส 502)');
    model3d.configure({ client: fakeTripo() });
});

test('tick follows a task to ready and stores a real glb under modelsDir', async () => {
    await reset(); clearModels();
    const fake = fakeTripo();
    const r = await generating(fake);
    await model3d.tick();
    let saved = await row(r.id);
    assert.equal(saved.status, 'generating');
    assert.equal(Number(saved.progress), 40);
    clock += 30 * 1000;
    const seller = await api.call('GET', '/model3d/products/1', undefined, 2);
    assert.equal(seller.data.request.elapsed_seconds, 30);
    assert.equal(seller.data.request.progress, 40);
    fake.task = { status: 'success', progress: 100, modelUrl: 'https://cdn.example/m.glb', error: null };
    await model3d.tick();
    saved = await row(r.id);
    assert.equal(saved.status, 'ready');
    assert.equal(Number(saved.progress), 100);
    assert.match(saved.model_url, new RegExp(`^/uploads/models/model-${r.id}-\\d+\\.glb$`));
    assert.equal(fs.readFileSync(path.join(modelsDir, path.basename(saved.model_url))).subarray(0, 4).toString(), 'glTF');
});

test('tick: success without model_url, or a non-glTF file → failed and no file left', async () => {
    await reset(); clearModels();
    let fake = fakeTripo();
    let r = await generating(fake);
    fake.task = { status: 'success', progress: 100, modelUrl: null, error: null };
    await model3d.tick();
    assert.equal((await row(r.id)).status, 'failed');

    await reset();
    fake = fakeTripo({ async downloadModel() { throw Object.assign(new Error('ไฟล์ที่ได้จาก Tripo ไม่ใช่โมเดล GLB'), { kind: 'invalid', tripo: true }); } });
    r = await generating(fake);
    fake.task = { status: 'success', progress: 100, modelUrl: 'https://cdn.example/x', error: null };
    await model3d.tick();
    const saved = await row(r.id);
    assert.equal(saved.status, 'failed');
    assert.match(saved.admin_note, /GLB/);
    assert.deepEqual(modelFiles(), []);
});

test('tick: Tripo failing the task marks it failed and tells the seller', async () => {
    await reset();
    const fake = fakeTripo();
    const r = await generating(fake);
    fake.task = { status: 'failed', progress: null, modelUrl: null, error: 'Tripo สร้างโมเดลจากรูปนี้ไม่สำเร็จ' };
    await model3d.tick();
    assert.equal((await row(r.id)).status, 'failed');
    assert.ok(await api.db.get("SELECT id FROM notifications WHERE user_id = 2 AND type = 'model3d_update'"));
});

test('tick: a network error while downloading retries on the next tick', async () => {
    await reset(); clearModels();
    let attempts = 0;
    const fake = fakeTripo({
        async downloadModel(url, dest) {
            attempts++;
            if (attempts === 1) throw Object.assign(new Error('net'), { kind: 'network', tripo: true });
            const b = Buffer.alloc(32); b.write('glTF'); fs.writeFileSync(dest, b);
        }
    });
    const r = await generating(fake);
    fake.task = { status: 'success', progress: 100, modelUrl: 'https://cdn.example/m.glb', error: null };
    await model3d.tick();
    assert.equal((await row(r.id)).status, 'generating');
    await model3d.tick();
    assert.equal((await row(r.id)).status, 'ready');
    assert.equal(attempts, 2);
});

test('tick: 15 minutes → failed, and generating without a task id for 2 minutes → failed', async () => {
    await reset();
    const fake = fakeTripo();
    const r = await generating(fake);
    clock += 16 * 60 * 1000;
    await model3d.tick();
    let saved = await row(r.id);
    assert.equal(saved.status, 'failed');
    assert.match(saved.admin_note, /นานเกินกำหนด/);

    await reset();
    const asked = fake.calls.get;
    const created = await api.db.run("INSERT INTO model_3d_requests (product_id, requested_by, image_urls, view_labels, status, generation_started_at) VALUES (1, 2, ?, ?, 'generating', ?)",
        [JSON.stringify([A]), JSON.stringify(['front']), model3d.toSqlDate(clock - 60 * 1000)]);
    await model3d.tick();
    assert.equal((await row(created.insertId)).status, 'generating', 'one minute without a task id: still starting');
    clock += 2 * 60 * 1000;
    await model3d.tick();
    saved = await row(created.insertId);
    assert.equal(saved.status, 'failed');
    assert.equal(fake.calls.get, asked, 'no task id: Tripo is never asked');
});

test('tick survives a product deleted during generation and writes no file', async () => {
    await reset(); clearModels();
    await api.db.run("INSERT INTO products (id, store_id, category_id, name, description, price, stock, image_url) VALUES (9, 1, 1, 'zz-temp', 'x', 10, 1, ?)", [A]);
    const fake = fakeTripo({
        async getTask() {
            await api.db.run('PRAGMA foreign_keys = ON');
            await api.db.run('DELETE FROM products WHERE id = 9');
            return { status: 'success', progress: 100, modelUrl: 'https://cdn.example/m.glb', error: null };
        }
    });
    model3d.configure({ client: fake });
    const r = (await api.call('POST', '/model3d/products/9/requests', { images: front }, 2)).data.request;
    assert.equal((await generate(r.id)).code, 202);
    await model3d.tick();
    assert.ok(!(await row(r.id)));
    assert.deepEqual(modelFiles(), []);
});

test('tick picks up a task again after a restart (fresh configure, same rows)', async () => {
    await reset(); clearModels();
    const r = await generating(fakeTripo());
    const afterRestart = fakeTripo();
    afterRestart.task = { status: 'success', progress: 100, modelUrl: 'https://cdn.example/m.glb', error: null };
    model3d.configure({ client: afterRestart });
    await model3d.tick();
    assert.equal((await row(r.id)).status, 'ready');
    assert.equal(afterRestart.calls.get, 1);
});

test('publish puts the model on the product page data; reject needs a reason; seller is notified each time', async () => {
    await reset(); clearModels();
    const fake = fakeTripo();
    const r = await generating(fake);
    assert.equal((await api.call('PUT', `/model3d/admin/requests/${r.id}/publish`, {}, 1)).code, 409, 'not ready yet');
    fake.task = { status: 'success', progress: 100, modelUrl: 'https://cdn.example/m.glb', error: null };
    await model3d.tick();
    const ready = await row(r.id);
    const res = await api.call('PUT', `/model3d/admin/requests/${r.id}/publish`, {}, 1);
    assert.equal(res.code, 200, res.message);
    assert.equal((await row(r.id)).status, 'published');
    const page = await api.call('GET', '/products/1');
    assert.equal(page.data.model_3d_url, ready.model_url);
    assert.equal(page.data.model_3d.status, 'completed');
    assert.equal((await api.db.get('SELECT tripo_task_id FROM product_3d_models WHERE product_id = 1')).tripo_task_id, 'task-1');
    assert.ok(await api.db.get("SELECT id FROM notifications WHERE user_id = 2 AND type = 'model3d_update' AND link = '/product-add.html?id=1'"));

    const second = await ask();
    assert.equal((await api.call('PUT', `/model3d/admin/requests/${second.id}/reject`, { reason: ' ' }, 1)).code, 400);
    assert.equal((await api.call('PUT', `/model3d/admin/requests/${second.id}/reject`, { reason: 'ก'.repeat(301) }, 1)).code, 400);
    const rejected = await api.call('PUT', `/model3d/admin/requests/${second.id}/reject`, { reason: 'รูปไม่ชัด' }, 1);
    assert.equal(rejected.code, 200);
    const saved = await row(second.id);
    assert.equal(saved.status, 'rejected');
    assert.equal(saved.reject_reason, 'รูปไม่ชัด');
    assert.equal((await api.call('PUT', `/model3d/admin/requests/${second.id}/reject`, { reason: 'อีกครั้ง' }, 1)).code, 409);
});

// A request at 'ready' with its first model F1 on disk
async function readyWith(fake) {
    const r = await generating(fake);
    fake.task = { status: 'success', progress: 100, modelUrl: 'https://cdn.example/m.glb', error: null };
    await model3d.tick();
    const first = (await row(r.id)).model_url;
    assert.ok(first);
    clock += 60 * 1000;   // the next file gets another name
    return { r, first, file: path.join(modelsDir, path.basename(first)) };
}
const sellerNotices = async () => Number((await api.db.get("SELECT COUNT(*) AS n FROM notifications WHERE user_id = 2 AND type = 'model3d_update'")).n);

test('M6: generate again from ready keeps the old file until the new one arrives, then deletes it', async () => {
    await reset(); clearModels();
    const fake = fakeTripo();
    const { r, first, file } = await readyWith(fake);
    fake.task = { status: 'running', progress: 10, modelUrl: null, error: null };
    assert.equal((await generate(r.id)).code, 202);
    let saved = await row(r.id);
    assert.equal(saved.status, 'generating');
    assert.equal(saved.model_url, first);
    assert.ok(fs.existsSync(file));
    fake.task = { status: 'success', progress: 100, modelUrl: 'https://cdn.example/m2.glb', error: null };
    await model3d.tick();
    saved = await row(r.id);
    assert.equal(saved.status, 'ready');
    assert.notEqual(saved.model_url, first);
    assert.equal(saved.admin_note, null);
    assert.ok(!fs.existsSync(file));
    assert.ok(fs.existsSync(path.join(modelsDir, path.basename(saved.model_url))));
});

test('M6: a failed regenerate goes back to ready with the old model and an admin note, seller not told', async () => {
    await reset(); clearModels();
    const fake = fakeTripo();
    const { r, first, file } = await readyWith(fake);
    const before = await sellerNotices();
    assert.equal((await generate(r.id)).code, 202);
    fake.task = { status: 'failed', progress: null, modelUrl: null, error: 'zz-boom' };
    await model3d.tick();
    const saved = await row(r.id);
    assert.equal(saved.status, 'ready');
    assert.equal(saved.model_url, first);
    assert.equal(saved.admin_note, 'สร้างใหม่ไม่สำเร็จ: zz-boom ยังใช้โมเดลเดิมได้');
    assert.ok(fs.existsSync(file));
    assert.equal(await sellerNotices(), before);
    assert.equal((await api.call('PUT', `/model3d/admin/requests/${r.id}/publish`, {}, 1)).code, 200);
});

test('M6: a regenerate refused by Tripo at once also goes back to ready with the old model', async () => {
    await reset(); clearModels();
    const fake = fakeTripo();
    const { r, first } = await readyWith(fake);
    fake.createTask = async () => { throw Object.assign(new Error('เครดิต Tripo ไม่พอ กรุณาเติมเครดิตก่อน แล้วค่อยสร้างใหม่'), { code: 2010, tripo: true }); };
    assert.equal((await generate(r.id)).code, 502);
    const saved = await row(r.id);
    assert.equal(saved.status, 'ready');
    assert.equal(saved.model_url, first);
    assert.match(saved.admin_note, /^สร้างใหม่ไม่สำเร็จ: เครดิต Tripo ไม่พอ/);
});

test('M6: regenerate interrupted by a restart (no task id, 2 minutes) returns to ready with the old model', async () => {
    await reset(); clearModels();
    const fake = fakeTripo();
    const { r, first } = await readyWith(fake);
    await api.db.run("UPDATE model_3d_requests SET status = 'generating', tripo_task_id = NULL, generation_started_at = ? WHERE id = ?", [model3d.toSqlDate(clock - 3 * 60 * 1000), r.id]);
    await model3d.tick();
    const saved = await row(r.id);
    assert.equal(saved.status, 'ready');
    assert.equal(saved.model_url, first);
});

test('M6: the seller removing the product model while a regenerate runs never deletes the file the request still holds', async () => {
    await reset(); clearModels();
    const fake = fakeTripo();
    const { r, first, file } = await readyWith(fake);
    fake.task = { status: 'running', progress: 10, modelUrl: null, error: null };
    assert.equal((await generate(r.id)).code, 202);
    await api.db.run('UPDATE products SET model_3d_url = ? WHERE id = 1', [first]);   // the seller pasted the link of the model under review
    assert.equal((await api.call('DELETE', '/model3d/products/1/model', undefined, 2)).code, 200);
    assert.ok(fs.existsSync(file));
});

test('M7: deleting a product (seller or admin) deletes its model files, but not one another product uses', async () => {
    await reset(); clearModels();
    const glbFile = name => { const b = Buffer.alloc(32); b.write('glTF'); fs.writeFileSync(path.join(modelsDir, name), b); return `/uploads/models/${name}`; };
    const M1 = glbFile('model-zz-m1.glb');
    const M2 = glbFile('model-zz-m2.glb');
    const add = async name => (await api.db.run("INSERT INTO products (store_id, category_id, name, description, price, image_url, model_3d_url) VALUES (1, 1, ?, 'zz', 10, ?, NULL)", [name, A])).insertId;
    const X = await add('zz-x');
    const Y = await add('zz-y');
    for (const [id, url] of [[X, M1], [Y, M2]]) {
        await api.db.run('UPDATE products SET model_3d_url = ? WHERE id = ?', [url, id]);
        await api.db.run("INSERT INTO model_3d_requests (product_id, requested_by, image_urls, view_labels, status, model_url) VALUES (?, 2, ?, '[\"front\"]', 'published', ?)", [id, JSON.stringify([A]), url]);
    }
    await api.db.run('UPDATE products SET model_3d_url = ? WHERE id = 3', [M2]);   // another store points at Y's file
    try {
        const a = await api.call('DELETE', `/products/${X}`, undefined, 2);
        assert.equal(a.code, 200, a.message);
        assert.ok(!fs.existsSync(path.join(modelsDir, 'model-zz-m1.glb')));
        const b = await api.call('DELETE', `/admin/products/${Y}`, { reason: 'zz-test' }, 1);
        assert.equal(b.code, 200, b.message);
        assert.ok(fs.existsSync(path.join(modelsDir, 'model-zz-m2.glb')));
    } finally {
        await api.db.run('UPDATE products SET model_3d_url = NULL WHERE id = 3');
        await api.db.run("DELETE FROM model_3d_requests WHERE product_id IN (?, ?)", [X, Y]);
        await api.db.run("DELETE FROM products WHERE id IN (?, ?)", [X, Y]);
    }
});

test('admin endpoints refuse sellers and buyers; list has names; balance shows credits or null', async () => {
    await reset();
    model3d.configure({ client: fakeTripo() });
    const r = await ask();
    for (const user of [2, 4]) {
        assert.equal((await api.call('GET', '/model3d/admin/requests', undefined, user)).code, 403);
        assert.equal((await api.call('POST', `/model3d/admin/requests/${r.id}/generate`, {}, user)).code, 403);
        assert.equal((await api.call('GET', '/model3d/admin/balance', undefined, user)).code, 403);
    }
    await api.db.run("UPDATE model_3d_requests SET status = 'pending', tripo_task_id = NULL WHERE id = ?", [r.id]);
    const list = await api.call('GET', '/model3d/admin/requests', undefined, 1);
    assert.equal(list.code, 200);
    assert.equal(list.data[0].product_name, 'Product 1');
    assert.equal(list.data[0].store_name, 'Store 1');
    assert.equal(list.data[0].requester_name, 'User 2');
    assert.ok('tripo_task_id' in list.data[0] === false);
    const filtered = await api.call('GET', '/model3d/admin/requests?status=rejected', undefined, 1);
    assert.equal(filtered.data.length, 0);
    assert.deepEqual((await api.call('GET', '/model3d/admin/balance', undefined, 1)).data, { configured: true, credits: 160 });
    model3d.configure({ client: fakeTripo({ isConfigured: () => false, async getBalance() { return null; } }) });
    assert.deepEqual((await api.call('GET', '/model3d/admin/balance', undefined, 1)).data, { configured: false, credits: null });
    const stats = await api.call('GET', '/admin/stats', undefined, 1);
    assert.equal(stats.data.model_3d_pending, 1);
});

test('the seller answers and admin list never contain the API key', async () => {
    await reset();
    const key = 'k-secret-xyz-789';
    const { createTripoClient } = require('../services/tripoService');
    const leaky = async () => new Response(JSON.stringify({ code: 1002, message: `bad ${key}` }), { status: 401 });
    model3d.configure({ client: createTripoClient({ apiKey: key, fetchImpl: leaky }) });
    const r = await ask();
    const res = await generate(r.id);
    assert.ok(!JSON.stringify(res).includes(key));
    const seller = await api.call('GET', '/model3d/products/1', undefined, 2);
    const list = await api.call('GET', '/model3d/admin/requests', undefined, 1);
    const balance = await api.call('GET', '/model3d/admin/balance', undefined, 1);
    for (const answer of [seller, list, balance]) assert.ok(!JSON.stringify(answer).includes(key));
    assert.ok(!JSON.stringify(await api.db.all('SELECT * FROM model_3d_requests')).includes(key));
});

// ---------- Status display shared by the seller and admin pages (Task 5) ----------
// ---------- Fixes from the whole-branch review ----------
test('a seller cannot delete another store\'s model file by pasting its link (remove or publish)', async () => {
    await reset(); clearModels();
    const mine = path.join(modelsDir, 'model-900-1.glb');
    fs.writeFileSync(mine, 'glTF');
    const url = '/uploads/models/model-900-1.glb';
    await api.db.run('UPDATE products SET model_3d_url = ? WHERE id = 1', [url]);
    await api.db.run("INSERT INTO model_3d_requests (product_id, requested_by, image_urls, view_labels, status, model_url) VALUES (1, 2, ?, ?, 'published', ?)", [JSON.stringify([A]), JSON.stringify(['front']), url]);
    // seller 3 (store 2) pastes that link on product 3 and removes "their" model
    await api.db.run('UPDATE products SET model_3d_url = ? WHERE id = 3', [url]);
    assert.equal((await api.call('DELETE', '/model3d/products/3/model', undefined, 3)).code, 200);
    assert.equal(fs.existsSync(mine), true, 'remove: the other store\'s file stays');
    // ...or gets a model published over a product_3d_models row that points at it
    await api.db.run('DELETE FROM product_3d_models WHERE product_id = 3');
    await api.db.run("INSERT INTO product_3d_models (product_id, model_url, status, source_image_count) VALUES (3, ?, 'completed', 1)", [url]);
    const theirs = path.join(modelsDir, 'model-901-1.glb');
    fs.writeFileSync(theirs, 'glTF');
    const r = await api.db.run("INSERT INTO model_3d_requests (product_id, requested_by, image_urls, view_labels, status, model_url) VALUES (3, 3, ?, ?, 'ready', '/uploads/models/model-901-1.glb')", [JSON.stringify([A]), JSON.stringify(['front'])]);
    assert.equal((await api.call('PUT', `/model3d/admin/requests/${r.insertId}/publish`, {}, 1)).code, 200);
    assert.equal(fs.existsSync(mine), true, 'publish: the other store\'s file stays');
    assert.equal((await api.db.get('SELECT model_3d_url FROM products WHERE id = 1')).model_3d_url, url);
    await api.db.run('DELETE FROM product_3d_models WHERE product_id = 3');
    await api.db.run('UPDATE products SET model_3d_url = NULL WHERE id = 3');
});

test('a failed request can be cancelled by its seller, so a new one can be sent', async () => {
    await reset();
    const r = await ask();
    await api.db.run("UPDATE model_3d_requests SET status = 'failed', reject_reason = 'x' WHERE id = ?", [r.id]);
    assert.equal((await api.call('PUT', `/model3d/requests/${r.id}/cancel`, {}, 3)).code, 403);
    const res = await api.call('PUT', `/model3d/requests/${r.id}/cancel`, {}, 2);
    assert.equal(res.code, 200, res.message);
    assert.equal(res.data.request.status, 'cancelled');
    assert.equal((await api.call('POST', '/model3d/products/1/requests', { images: front }, 2)).code, 201);
});

test('a model Tripo finished while the server was off for 20 minutes is still saved', async () => {
    await reset(); clearModels();
    const fake = fakeTripo();
    const r = await generating(fake);
    fake.task = { status: 'success', progress: 100, modelUrl: 'https://cdn.example/m.glb', error: null };
    clock += 20 * 60 * 1000;
    await model3d.tick();
    const saved = await row(r.id);
    assert.equal(saved.status, 'ready', saved.reject_reason);
    assert.equal(modelFiles().length, 1);
});

test('the 2-minute rule never fires while the admin\'s generate call is still uploading', async () => {
    await reset(); clearModels();
    let release;
    const gate = new Promise(r => { release = r; });
    const fake = fakeTripo({ async uploadImage() { fake.calls.upload++; await gate; return 'tok-1'; } });
    model3d.configure({ client: fake });
    const r = await ask();
    const pending = generate(r.id);
    await new Promise(res => setTimeout(res, 30));
    clock += 3 * 60 * 1000;
    await model3d.tick();
    assert.equal((await row(r.id)).status, 'generating', 'still uploading: not failed');
    release();
    const res = await pending;
    assert.equal(res.code, 202, res.message);
    assert.equal((await row(r.id)).tripo_task_id, 'task-1');
});

test('if the request changed while uploading, generate answers 409 instead of "sent"', async () => {
    await reset(); clearModels();
    let release;
    const gate = new Promise(r => { release = r; });
    const fake = fakeTripo({ async uploadImage() { await gate; return 'tok-1'; } });
    model3d.configure({ client: fake });
    const r = await ask();
    const pending = generate(r.id);
    await new Promise(res => setTimeout(res, 30));
    await api.db.run("UPDATE model_3d_requests SET status = 'failed' WHERE id = ?", [r.id]);
    release();
    assert.equal((await pending).code, 409);
});

test('status helpers: elapsed time and Thai status text', () => {
    const S = require('../public/js/model3d-status.js');
    assert.equal(S.formatElapsed(0), '0 วินาที');
    assert.equal(S.formatElapsed(45), '45 วินาที');
    assert.equal(S.formatElapsed(80), '1 นาที 20 วินาที');
    assert.equal(S.formatElapsed(900), '15 นาที');
    assert.equal(S.statusText({ status: 'pending' }), 'รอผู้ดูแล');
    assert.equal(S.statusText({ status: 'generating' }), 'กำลังสร้างโมเดล 3 มิติ');
    assert.equal(S.statusText({ status: 'ready' }), 'รอผู้ดูแลตรวจ');
    assert.equal(S.statusText({ status: 'published' }), 'เผยแพร่แล้ว');
    assert.equal(S.statusText({ status: 'rejected', reject_reason: 'รูปไม่ชัด' }), 'ไม่ได้รับการอนุมัติ: รูปไม่ชัด');
    assert.equal(S.statusText({ status: 'failed', reject_reason: 'หมดเวลา' }), 'สร้างไม่สำเร็จ: หมดเวลา');
    assert.equal(S.statusText({ status: 'cancelled' }), 'ยกเลิกแล้ว');
});
