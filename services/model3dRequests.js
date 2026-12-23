// ==============================================================================
// 3D MODEL REQUESTS: a seller asks for a 3D model of a product, an admin generates it with Tripo AI,
// checks it and publishes it. Credits are spent only when an admin presses "generate".
//
// pending ──generate──> generating ──file saved──> ready ──publish──> published
//    ├─cancel (seller)─> cancelled    └─Tripo failed / timeout / bad file─> failed
//    └─reject─> rejected               ready and failed can be generated again, or rejected
//
// tick() follows every 'generating' row from the database, so a restart simply carries on.
// ==============================================================================
const fs = require('fs');
const path = require('path');
const db = require('../config/database');
const { notify } = require('./notificationService');
const tripo = require('./tripoService');

const OPEN = ['pending', 'generating', 'ready', 'failed'];
const VIEWS = ['front', 'left', 'back', 'right'];
const IMAGE_EXT = ['.jpg', '.jpeg', '.png', '.webp'];
const NOTE_MAX = 300;
const TIMEOUT_MS = 15 * 60 * 1000;          // a generation that runs longer has failed
const NO_TASK_MS = 2 * 60 * 1000;           // 'generating' without a Tripo task id: the server stopped half-way
const MAX_MODEL_BYTES = 50 * 1024 * 1024;
const GIVE_UP_MS = 24 * 60 * 60 * 1000;    // Tripo unreachable, or a finished model that keeps failing to download

const settings = {
    client: tripo.client,
    publicDir: path.join(__dirname, '../public'),
    modelsDir: path.join(__dirname, '../public/uploads/models'),
    now: () => Date.now()
};
function configure(options = {}) {
    Object.assign(settings, options);
}

function httpError(status, message) {
    return Object.assign(new Error(message), { status });
}

// DATETIME columns hold local wall-clock time: written and read the same way on MariaDB and SQLite
const pad = n => String(n).padStart(2, '0');
function toSqlDate(ms) {
    const d = new Date(ms);
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}
function fromSqlDate(value) {
    if (!value) return null;
    if (value instanceof Date) return value.getTime();
    const ms = new Date(String(value).replace(' ', 'T')).getTime();
    return Number.isFinite(ms) ? ms : null;
}

const parseList = text => { try { const v = JSON.parse(text || '[]'); return Array.isArray(v) ? v : []; } catch { return []; } };

// What the seller sees (no Tripo task id). Admins get the names on top.
function present(row, { admin = false } = {}) {
    if (!row) return null;
    const started = fromSqlDate(row.generation_started_at);
    const out = {
        id: row.id,
        product_id: row.product_id,
        status: row.status,
        image_urls: parseList(row.image_urls),
        view_labels: parseList(row.view_labels),
        seller_note: row.seller_note || null,
        progress: row.progress === null || row.progress === undefined ? null : Number(row.progress),
        model_url: row.model_url || null,
        reject_reason: row.reject_reason || null,
        generation_started_at: row.generation_started_at || null,
        elapsed_seconds: row.status === 'generating' && started ? Math.max(0, Math.floor((settings.now() - started) / 1000)) : null,
        created_at: row.created_at,
        updated_at: row.updated_at
    };
    if (admin) Object.assign(out, { admin_note: row.admin_note || null, product_name: row.product_name, store_name: row.store_name, requester_name: row.requester_name });
    return out;
}

// '/uploads/products/x.jpg' -> absolute path inside public/uploads/products, or null
function localImagePath(url) {
    if (typeof url !== 'string' || !url.startsWith('/uploads/products/')) return null;
    const base = path.resolve(settings.publicDir, 'uploads/products') + path.sep;
    const full = path.resolve(settings.publicDir, '.' + url);
    return full.startsWith(base) ? full : null;
}
const usableImage = url => !!localImagePath(url) && IMAGE_EXT.includes(path.extname(url).toLowerCase());

// The product's own uploads that Tripo can use, main picture first
async function selectableImages(product) {
    const rows = await db.all('SELECT image_url, alt_text FROM product_images WHERE product_id = ? ORDER BY sort_order ASC, id ASC', [product.id]);
    const list = [];
    const add = (url, alt) => { if (usableImage(url) && !list.some(i => i.url === url)) list.push({ url, alt: alt || product.name }); };
    add(product.image_url, product.name);
    for (const row of rows) add(row.image_url, row.alt_text);
    return list;
}

// -> { urls, views } in front, left, back, right order, or throws 400
async function checkImages(product, images) {
    if (!Array.isArray(images) || images.length < 1 || images.length > 4) throw httpError(400, 'เลือกรูปได้ 1 ถึง 4 รูป');
    const own = (await selectableImages(product)).map(i => i.url);
    const seenViews = new Set();
    const seenUrls = new Set();
    const picked = images.map(item => ({ url: item && item.url, view: item && item.view }));
    for (const { url, view } of picked) {
        if (!own.includes(url)) throw httpError(400, 'เลือกได้เฉพาะรูป JPG, PNG หรือ WebP ที่อัปโหลดไว้ในสินค้านี้');
        if (!VIEWS.includes(view)) throw httpError(400, 'มุมของรูปต้องเป็นด้านหน้า ด้านซ้าย ด้านหลัง หรือด้านขวา');
        if (seenViews.has(view)) throw httpError(400, 'แต่ละมุมใช้ได้รูปเดียว');
        if (seenUrls.has(url)) throw httpError(400, 'ใช้รูปเดียวกันซ้ำไม่ได้');
        seenViews.add(view);
        seenUrls.add(url);
    }
    if (!seenViews.has('front')) throw httpError(400, 'ต้องมีรูปด้านหน้าหนึ่งรูป');
    picked.sort((a, b) => VIEWS.indexOf(a.view) - VIEWS.indexOf(b.view));
    return { urls: picked.map(p => p.url), views: picked.map(p => p.view) };
}

// The product, if this user is the seller who owns it (authenticate already refused unapproved stores)
async function ownedProduct(req, productId) {
    const product = await db.get('SELECT id, store_id, name, image_url, model_3d_url, removed_by_admin FROM products WHERE id = ?', [parseInt(productId, 10) || 0]);
    if (!product) throw httpError(404, 'ไม่พบสินค้า');
    if (!req.store || Number(product.store_id) !== Number(req.store.id)) throw httpError(403, 'จัดการได้เฉพาะสินค้าในร้านของคุณ');
    if (Number(product.removed_by_admin)) throw httpError(403, 'สินค้านี้ถูกผู้ดูแลนำออกจากร้าน');
    return product;
}

async function latestFor(productId) {
    return db.get('SELECT * FROM model_3d_requests WHERE product_id = ? ORDER BY id DESC LIMIT 1', [productId]);
}

// Products whose createRequest() is running in this process: a second press at the same moment waits for nothing and gets 409
const creating = new Set();

async function createRequest(req, productId, body = {}) {
    const product = await ownedProduct(req, productId);
    const note = body.note === undefined || body.note === null ? '' : String(body.note).trim();
    if (note.length > NOTE_MAX) throw httpError(400, `ข้อความถึงผู้ดูแลยาวได้ไม่เกิน ${NOTE_MAX} ตัวอักษร`);
    const { urls, views } = await checkImages(product, body.images);
    if (creating.has(product.id)) throw httpError(409, 'สินค้านี้มีคำขอโมเดล 3 มิติที่ยังไม่เสร็จอยู่แล้ว');
    creating.add(product.id);
    try {
        return await insertRequest(req, product, urls, views, note);
    } finally {
        creating.delete(product.id);
    }
}

async function insertRequest(req, product, urls, views, note) {
    const open = await db.get(`SELECT id FROM model_3d_requests WHERE product_id = ? AND status IN (${OPEN.map(() => '?').join(', ')})`, [product.id, ...OPEN]);
    if (open) throw httpError(409, 'สินค้านี้มีคำขอโมเดล 3 มิติที่ยังไม่เสร็จอยู่แล้ว');
    const created = await db.run(
        'INSERT INTO model_3d_requests (product_id, requested_by, image_urls, view_labels, seller_note) VALUES (?, ?, ?, ?, ?)',
        [product.id, req.user.id, JSON.stringify(urls), JSON.stringify(views), note || null]
    );
    const admins = await db.all("SELECT id FROM users WHERE role = 'admin' AND deleted_at IS NULL");
    for (const admin of admins) {
        await notify(admin.id, {
            type: 'model3d_request',
            title: 'มีคำขอโมเดล 3 มิติใหม่',
            message: `สินค้า "${product.name}" รอสร้างโมเดล 3 มิติ`,
            link: '/admin-3d-models.html'
        });
    }
    return present(await db.get('SELECT * FROM model_3d_requests WHERE id = ?', [created.insertId]));
}

async function cancelRequest(req, requestId) {
    const row = await db.get('SELECT r.*, p.store_id FROM model_3d_requests r JOIN products p ON p.id = r.product_id WHERE r.id = ?', [parseInt(requestId, 10) || 0]);
    if (!row) throw httpError(404, 'ไม่พบคำขอ');
    if (!req.store || Number(row.store_id) !== Number(req.store.id)) throw httpError(403, 'จัดการได้เฉพาะคำขอของร้านคุณ');
    const done = await db.run("UPDATE model_3d_requests SET status = 'cancelled', updated_at = CURRENT_TIMESTAMP WHERE id = ? AND status IN ('pending', 'failed')", [row.id]);
    if (!done.affectedRows) throw httpError(409, 'ยกเลิกได้เฉพาะคำขอที่ยังรอผู้ดูแล หรือสร้างไม่สำเร็จ');
    return present(await db.get('SELECT * FROM model_3d_requests WHERE id = ?', [row.id]));
}

// A file we saved under /uploads/models/ (never anything else)
function deleteModelFile(url) {
    if (typeof url !== 'string' || !url.startsWith('/uploads/models/')) return;
    const base = path.resolve(settings.modelsDir) + path.sep;
    const full = path.resolve(settings.modelsDir, path.basename(url));
    if (full.startsWith(base)) fs.rmSync(full, { force: true });
}

// Deletes a model file only when one of this product's own requests made it and no other product points at it.
// (A seller can type any link into the product form, including another store's model.)
// fromRequest: the url was read from a request row (only tick() writes those), so it is this product's own file.
async function discardModel(productId, url, { fromRequest = false } = {}) {
    if (typeof url !== 'string' || !url.startsWith('/uploads/models/')) return;
    if (!fromRequest) {
        const own = await db.get('SELECT id FROM model_3d_requests WHERE product_id = ? AND model_url = ? LIMIT 1', [productId, url]);
        if (!own) return;
    }
    const used = await db.get(
        `SELECT 1 AS used FROM products WHERE model_3d_url = ? AND id <> ?
         UNION ALL SELECT 1 FROM product_3d_models WHERE model_url = ? AND product_id <> ?
         UNION ALL SELECT 1 FROM model_3d_requests WHERE model_url = ? AND (product_id <> ? OR status IN ('generating', 'ready')) LIMIT 1`,
        [url, productId, url, productId, url, productId]
    );
    if (!used) deleteModelFile(url);
}

// Model files this product's requests produced (read before the product row is deleted)
async function modelFilesFor(productId) {
    const rows = await db.all('SELECT DISTINCT model_url FROM model_3d_requests WHERE product_id = ? AND model_url IS NOT NULL', [productId]);
    return rows.map(r => r.model_url);
}

// After a product is deleted: removes those files unless another product still uses them. Never fails the delete.
async function discardModels(productId, urls) {
    for (const url of urls || []) {
        try {
            await discardModel(productId, url, { fromRequest: true });
        } catch (err) {
            console.warn('[3D] model file not removed:', err.message);
        }
    }
}

async function removeModel(req, productId) {
    const product = await ownedProduct(req, productId);
    await db.run('UPDATE products SET model_3d_url = NULL WHERE id = ?', [product.id]);
    await db.run('DELETE FROM product_3d_models WHERE product_id = ?', [product.id]);
    await discardModel(product.id, product.model_3d_url);
}

// ---------- Admin side ----------
const ADMIN_SELECT = `SELECT r.*, p.name AS product_name, s.store_name, u.full_name AS requester_name
    FROM model_3d_requests r
    JOIN products p ON p.id = r.product_id
    JOIN stores s ON s.id = p.store_id
    LEFT JOIN users u ON u.id = r.requested_by`;
const STATUSES = ['pending', 'generating', 'ready', 'published', 'rejected', 'cancelled', 'failed'];

// status: '' (all) or a comma list such as 'pending,ready,failed'
async function listForAdmin(status = '') {
    const wanted = String(status || '').split(',').map(x => x.trim()).filter(x => STATUSES.includes(x));
    const where = wanted.length ? ` WHERE r.status IN (${wanted.map(() => '?').join(', ')})` : '';
    const rows = await db.all(`${ADMIN_SELECT}${where} ORDER BY r.id DESC LIMIT 200`, wanted);
    return rows.map(row => present(row, { admin: true }));
}

async function adminRow(id) {
    const row = await db.get(`${ADMIN_SELECT} WHERE r.id = ?`, [parseInt(id, 10) || 0]);
    if (!row) throw httpError(404, 'ไม่พบคำขอ');
    return row;
}

async function balance() {
    const client = settings.client;
    return { configured: client.isConfigured(), credits: client.isConfigured() ? await client.getBalance() : null };
}

// Tells the seller who asked (failed / published / rejected)
async function tellSeller(row, title, message) {
    try {
        await notify(row.requested_by, { type: 'model3d_update', title, message, link: `/product-add.html?id=${row.product_id}` });
    } catch (err) {
        console.warn('[3D] notice not sent:', err.message);
    }
}

// Writes a result only while the row is still 'generating' (it may have been rejected or deleted meanwhile)
async function finishGenerating(id, fields) {
    const keys = Object.keys(fields);
    const done = await db.run(
        `UPDATE model_3d_requests SET ${keys.map(k => `${k} = ?`).join(', ')}, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND status = 'generating'`,
        [...keys.map(k => fields[k]), id]
    );
    return done.affectedRows > 0;
}

// What the seller reads when a generation fails: the cause (credits, keys, Tripo errors) is for admins only
const SELLER_FAIL = 'สร้างโมเดล 3 มิติไม่สำเร็จ ผู้ดูแลได้รับแจ้งแล้ว ยกเลิกคำขอแล้วส่งใหม่ได้';
const SERVER_FAIL = 'เกิดข้อผิดพลาดในเซิร์ฟเวอร์ระหว่างส่งงาน';
const NETWORK_ON_CREATE = 'ติดต่อ Tripo ไม่ได้ระหว่างส่งงาน งานอาจเริ่มและหักเครดิตไปแล้ว ตรวจยอดเครดิตก่อนลองใหม่';

// Only the Tripo client's own errors (marked tripo: true) have text meant for people; fs and DB errors may hold a path
function reasonFrom(err, fallback) {
    if (err && err.tripo === true && err.message) return err.message;
    console.warn('[3D]', err && err.message);
    return fallback;
}

// adminReason: the full cause (admin_note). sellerReason: what the seller reads (reject_reason and the notice)
async function markFailed(row, adminReason, { sellerReason = SELLER_FAIL } = {}) {
    if (row.model_url) {
        // A regenerate from 'ready' failed: back to review with the model already paid for (the seller sees no change)
        await finishGenerating(row.id, { status: 'ready', progress: null, tripo_task_id: null,
            admin_note: `สร้างใหม่ไม่สำเร็จ: ${adminReason} ยังใช้โมเดลเดิมได้`.slice(0, 300) });
        return;
    }
    const fields = { status: 'failed', reject_reason: String(sellerReason).slice(0, 300), admin_note: String(adminReason).slice(0, 300) };
    if (await finishGenerating(row.id, fields)) {
        await tellSeller(row, 'สร้างโมเดล 3 มิติไม่สำเร็จ', `สินค้า "${row.product_name || ''}": ${sellerReason}`);
    }
}

// Requests whose generate() is still uploading in this process: tick() leaves them alone
// (after a restart the set is empty, so the 2-minute rule still catches a server that stopped half-way)
const starting = new Set();

// Claims the request in one UPDATE (a second press gets 409), uploads the pictures and starts the Tripo task.
async function generate(id, adminId) {
    const client = settings.client;
    if (!client.isConfigured()) throw httpError(503, 'ยังไม่ได้ตั้งค่า TRIPO_API_KEY จึงสร้างโมเดลไม่ได้');
    const before = await adminRow(id);
    const claimed = await db.run(
        `UPDATE model_3d_requests SET status = 'generating', progress = NULL, tripo_task_id = NULL, reject_reason = NULL, admin_note = NULL,
            generation_started_at = ?, handled_by = ?, updated_at = CURRENT_TIMESTAMP
         WHERE id = ? AND status IN ('pending', 'ready', 'failed')`,
        [toSqlDate(settings.now()), adminId, before.id]
    );
    if (!claimed.affectedRows) throw httpError(409, 'คำขอนี้กำลังสร้างอยู่ หรือจบไปแล้ว');
    // model_url keeps an earlier unpublished model: tick() replaces it on success, markFailed() falls back to it

    const urls = parseList(before.image_urls);
    const views = parseList(before.view_labels);
    const files = urls.map(localImagePath);
    if (!urls.length || files.some(file => !file || !fs.existsSync(file))) {
        const missing = 'ไม่พบไฟล์รูปที่เลือก กรุณายกเลิกคำขอนี้แล้วส่งคำขอใหม่';
        await markFailed(before, missing, { sellerReason: missing });
        throw httpError(409, 'ไม่พบไฟล์รูปที่เลือก คำขอนี้จึงสร้างไม่ได้');
    }
    let taskId;
    let stage = 'upload';
    starting.add(before.id);
    try {
        const tokens = [];
        for (let i = 0; i < files.length; i++) tokens.push({ view: views[i] || 'front', token: await client.uploadImage(files[i]) });
        stage = 'create';
        taskId = String(await client.createTask(tokens));
        if (!(await finishGenerating(before.id, { tripo_task_id: taskId }))) {
            console.warn(`[3D] request ${before.id}: Tripo task ${taskId} started, but the request changed meanwhile`);
            throw httpError(409, 'คำขอนี้เปลี่ยนสถานะระหว่างส่งงานให้ Tripo กรุณารีเฟรชแล้วตรวจอีกครั้ง');
        }
    } catch (err) {
        if (err.status === 409) throw err;
        const reason = stage === 'create' && err.kind === 'network' ? NETWORK_ON_CREATE : reasonFrom(err, SERVER_FAIL);
        await markFailed(before, reason);
        throw httpError(502, reason);
    } finally {
        starting.delete(before.id);
    }
    return present(await adminRow(before.id), { admin: true });
}

async function publish(id) {
    const row = await adminRow(id);
    if (row.status !== 'ready' || !row.model_url) throw httpError(409, 'เผยแพร่ได้เฉพาะโมเดลที่สร้างเสร็จและรอตรวจ');
    const done = await db.run("UPDATE model_3d_requests SET status = 'published', updated_at = CURRENT_TIMESTAMP WHERE id = ? AND status = 'ready'", [row.id]);
    if (!done.affectedRows) throw httpError(409, 'คำขอนี้เปลี่ยนสถานะไปแล้ว');
    const count = Math.min(4, Math.max(1, parseList(row.image_urls).length));
    await db.run('UPDATE products SET model_3d_url = ? WHERE id = ?', [row.model_url, row.product_id]);
    const existing = await db.get('SELECT id, model_url FROM product_3d_models WHERE product_id = ?', [row.product_id]);
    if (existing) {
        await db.run("UPDATE product_3d_models SET model_url = ?, tripo_task_id = ?, status = 'completed', source_image_count = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?",
            [row.model_url, row.tripo_task_id, count, existing.id]);
        if (existing.model_url !== row.model_url) await discardModel(row.product_id, existing.model_url);   // the model it replaces
    } else {
        await db.run("INSERT INTO product_3d_models (product_id, model_url, tripo_task_id, status, source_image_count) VALUES (?, ?, ?, 'completed', ?)",
            [row.product_id, row.model_url, row.tripo_task_id, count]);
    }
    await tellSeller(row, 'สินค้าของคุณมีโมเดล 3 มิติแล้ว', `โมเดล 3 มิติของ "${row.product_name}" แสดงในหน้าสินค้าแล้ว นำออกได้ที่หน้าแก้ไขสินค้า`);
    return present(await adminRow(row.id), { admin: true });
}

async function reject(id, reasonInput) {
    const reason = String(reasonInput || '').trim();
    if (!reason) throw httpError(400, 'กรุณาระบุเหตุผลที่ไม่อนุมัติ');
    if (reason.length > 300) throw httpError(400, 'เหตุผลยาวได้ไม่เกิน 300 ตัวอักษร');
    const row = await adminRow(id);
    const done = await db.run("UPDATE model_3d_requests SET status = 'rejected', reject_reason = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND status IN ('pending', 'ready', 'failed')", [reason, row.id]);
    if (!done.affectedRows) throw httpError(409, 'ปฏิเสธได้เฉพาะคำขอที่รอผู้ดูแล รอตรวจ หรือสร้างไม่สำเร็จ');
    await discardModel(row.product_id, row.model_url, { fromRequest: true });
    await tellSeller(row, 'คำขอโมเดล 3 มิติไม่ได้รับการอนุมัติ', `สินค้า "${row.product_name}": ${reason}`);
    return present(await adminRow(row.id), { admin: true });
}

// ---------- Follow every running generation (called every 5 seconds by server.js) ----------
let ticking = false;
async function tick() {
    if (ticking) return;
    ticking = true;
    try {
        const rows = await db.all(`${ADMIN_SELECT} WHERE r.status = 'generating' ORDER BY r.id`);
        for (const row of rows) {
            if (starting.has(row.id)) continue;
            try {
                await followOne(row);
            } catch (err) {
                console.warn(`[3D] request ${row.id}:`, err.message);
            }
        }
    } finally {
        ticking = false;
    }
}

async function followOne(row) {
    const started = fromSqlDate(row.generation_started_at) || settings.now();
    const age = settings.now() - started;
    if (!row.tripo_task_id) {
        if (age > NO_TASK_MS) await markFailed(row, 'การสร้างหยุดกลางทาง กรุณากดสร้างอีกครั้ง');
        return;
    }
    // Ask Tripo first: a model finished while this server was off is already paid for and can still be fetched
    let task;
    try {
        task = await settings.client.getTask(row.tripo_task_id);
    } catch (err) {
        if (age > GIVE_UP_MS) await markFailed(row, 'ติดต่อ Tripo ไม่ได้นานเกินไป กรุณาลองอีกครั้ง');
        throw err;
    }
    if (task.status === 'failed') {
        await markFailed(row, task.error || 'Tripo สร้างโมเดลไม่สำเร็จ');
        return;
    }
    if (task.status !== 'success') {
        if (age > TIMEOUT_MS) {
            await markFailed(row, 'สร้างนานเกินกำหนด กรุณาลองอีกครั้ง');
            return;
        }
        if (task.progress !== null && task.progress !== undefined) await finishGenerating(row.id, { progress: Math.max(0, Math.min(100, Math.round(task.progress))) });
        return;
    }
    if (!task.modelUrl) {
        await markFailed(row, 'Tripo ไม่ได้ส่งไฟล์โมเดลกลับมา');
        return;
    }
    const fileName = `model-${row.id}-${settings.now()}.glb`;
    const dest = path.join(settings.modelsDir, fileName);
    try {
        await settings.client.downloadModel(task.modelUrl, dest, MAX_MODEL_BYTES);
    } catch (err) {
        fs.rmSync(dest, { force: true });
        if (err.kind === 'network' && age <= GIVE_UP_MS) return;   // the next tick asks Tripo again and gets a fresh link
        await markFailed(row, reasonFrom(err, 'บันทึกไฟล์โมเดลไม่สำเร็จ'));
        return;
    }
    const saved = await finishGenerating(row.id, { status: 'ready', progress: 100, model_url: `/uploads/models/${fileName}`, admin_note: null });
    if (!saved) fs.rmSync(dest, { force: true });   // rejected or deleted while downloading
    else if (row.model_url && row.model_url !== `/uploads/models/${fileName}`) await discardModel(row.product_id, row.model_url, { fromRequest: true });   // the model this regenerate replaces
}

module.exports = {
    configure, settings, OPEN, VIEWS, NOTE_MAX, TIMEOUT_MS, NO_TASK_MS, MAX_MODEL_BYTES, GIVE_UP_MS,
    httpError, present, toSqlDate, fromSqlDate, parseList, localImagePath, deleteModelFile,
    selectableImages, ownedProduct, latestFor, createRequest, cancelRequest, removeModel, modelFilesFor, discardModels,
    listForAdmin, balance, generate, publish, reject, tick
};
