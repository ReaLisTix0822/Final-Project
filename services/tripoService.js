// ==============================================================================
// TRIPO AI (v3 API) CLIENT: product photo -> 3D model (.glb)
// Docs: https://developers.tripo3d.ai (v3). Only image files are sent: never names, e-mails or disability data.
// The key comes from TRIPO_API_KEY and never appears in a log line, an answer or an error message.
// ==============================================================================
const fs = require('fs');
const path = require('path');

const BASE_URL = 'https://openapi.tripo3d.ai/v3';
// Fixed generation settings: H3.5 with a standard texture (40 credits a model), no PBR maps (smaller files)
const GENERATION = { model: 'v3.5-20261108', texture: true, pbr: false, texture_quality: 'standard' };
const VIEWS = ['front', 'left', 'back', 'right'];
const MIME = { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp' };
const DEFAULT_MAX_BYTES = 50 * 1024 * 1024;

// tripo: true marks text written for people (Thai, no key, no server path); fs and other errors never carry it
function tripoError(message, extra = {}) {
    return Object.assign(new Error(message), extra, { tripo: true });
}

// A Tripo error answer -> one Thai message. Tripo's own text is never copied (it may echo the key).
function messageFor(httpStatus, code) {
    if (code === 2010) return 'เครดิต Tripo ไม่พอ กรุณาเติมเครดิตก่อน แล้วค่อยสร้างใหม่';
    if (httpStatus === 429 || code === 1007 || code === 2000) return 'Tripo มีงานมากเกินไปตอนนี้ กรุณาลองใหม่อีกครั้งในอีกสักครู่';
    if (httpStatus === 401 || httpStatus === 403) return 'คีย์ Tripo ใช้ไม่ได้ กรุณาตรวจ TRIPO_API_KEY';
    return `Tripo ตอบกลับผิดพลาด (รหัส ${code ?? httpStatus})`;
}

const CALL_TIMEOUT_MS = 30 * 1000;
const UPLOAD_TIMEOUT_MS = 90 * 1000;     // one picture, up to 10 MB
const DOWNLOAD_TIMEOUT_MS = 3 * 60 * 1000;

function createTripoClient({ apiKey = '', fetchImpl = globalThis.fetch, baseUrl = BASE_URL } = {}) {
    const auth = () => ({ Authorization: `Bearer ${apiKey}` });

    // -> data of a { code: 0, data } answer, or throws a Thai error with .code / .httpStatus
    async function call(pathname, init = {}) {
        if (!apiKey) throw tripoError('ยังไม่ได้ตั้งค่า TRIPO_API_KEY', { kind: 'config' });
        let res;
        try {
            // a stalled connection gives up instead of holding the request forever
            const limit = pathname === '/files' ? UPLOAD_TIMEOUT_MS : CALL_TIMEOUT_MS;
            res = await fetchImpl(baseUrl + pathname, { ...init, signal: AbortSignal.timeout(limit), headers: { ...auth(), ...(init.headers || {}) } });
        } catch {
            throw tripoError('ติดต่อ Tripo ไม่ได้ กรุณาลองใหม่อีกครั้ง', { kind: 'network' });
        }
        const body = await res.json().catch(() => ({}));
        if (!res.ok || body.code !== 0) {
            throw tripoError(messageFor(res.status, body.code), { code: body.code, httpStatus: res.status });
        }
        return body.data || {};
    }

    return {
        isConfigured: () => !!apiKey,

        async uploadImage(filePath) {
            const ext = path.extname(filePath).toLowerCase();
            const form = new FormData();
            form.append('file', new Blob([fs.readFileSync(filePath)], { type: MIME[ext] || 'application/octet-stream' }), path.basename(filePath));
            const data = await call('/files', { method: 'POST', body: form });
            if (!data.file_token) throw tripoError('Tripo ไม่ได้ส่งรหัสไฟล์รูปกลับมา');
            return data.file_token;
        },

        // views: [{ view: 'front'|'left'|'back'|'right', token }] -> task_id
        async createTask(views) {
            const sorted = [...views].sort((a, b) => VIEWS.indexOf(a.view) - VIEWS.indexOf(b.view));
            const single = sorted.length === 1;
            const body = single
                ? { input: sorted[0].token, ...GENERATION }
                : { inputs: sorted.map(v => ({ [v.view]: v.token })), ...GENERATION };
            const data = await call(single ? '/generation/image-to-model' : '/generation/multiview-to-model', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(body)
            });
            if (!data.task_id) throw tripoError('Tripo ไม่ได้ส่งรหัสงานกลับมา');
            return data.task_id;
        },

        // -> { status: 'queued'|'running'|'success'|'failed', progress, modelUrl, error }
        async getTask(taskId) {
            const data = await call(`/tasks/${encodeURIComponent(taskId)}`);
            const raw = String(data.status || 'unknown');
            const progress = Number.isFinite(Number(data.progress)) && data.progress !== null && data.progress !== undefined ? Number(data.progress) : null;
            if (raw === 'success') {
                return { status: 'success', progress, modelUrl: (data.output && data.output.model_url) || null, error: null };
            }
            if (['failed', 'cancelled', 'banned', 'expired'].includes(raw)) {
                return { status: 'failed', progress, modelUrl: null, error: 'Tripo สร้างโมเดลจากรูปนี้ไม่สำเร็จ ลองใช้รูปที่เห็นสินค้าชัดเจนบนพื้นเรียบ' };
            }
            return { status: raw === 'queued' ? 'queued' : 'running', progress, modelUrl: null, error: null };
        },

        async getBalance() {
            try {
                const data = await call('/account/balance');
                const credits = Number(data.balance);
                return Number.isFinite(credits) ? credits : null;
            } catch {
                return null;
            }
        },

        // Saves the model to destPath. err.kind: 'network' (try again later) or 'invalid' (not a glTF file, or too big)
        async downloadModel(url, destPath, maxBytes = DEFAULT_MAX_BYTES) {
            let res;
            try {
                res = await fetchImpl(url, { signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS) });   // a signed link: no key is sent
            } catch {
                throw tripoError('ดาวน์โหลดโมเดลจาก Tripo ไม่สำเร็จ จะลองใหม่อีกครั้ง', { kind: 'network' });
            }
            // An expired or refused signed link: asking for the task again gives a fresh link
            if (!res.ok) throw tripoError('ลิงก์ไฟล์โมเดลใช้ไม่ได้ จะลองใหม่อีกครั้ง', { kind: 'network' });
            const declared = Number(res.headers.get('content-length'));
            if (declared > maxBytes) throw tripoError('ไฟล์โมเดลใหญ่เกินกำหนด', { kind: 'invalid' });
            // Read piece by piece and stop as soon as the size passes maxBytes (a missing content-length proves nothing)
            const chunks = [];
            let total = 0;
            const reader = res.body ? res.body.getReader() : null;
            try {
                while (reader) {
                    const { done, value } = await reader.read();
                    if (done) break;
                    total += value.byteLength;
                    if (total > maxBytes) {
                        reader.cancel().catch(() => {});
                        throw tripoError('ไฟล์โมเดลใหญ่เกินกำหนด', { kind: 'invalid' });
                    }
                    chunks.push(Buffer.from(value));
                }
            } catch (err) {
                if (err.kind === 'invalid') throw err;
                throw tripoError('ดาวน์โหลดโมเดลจาก Tripo ไม่สำเร็จ จะลองใหม่อีกครั้ง', { kind: 'network' });
            }
            const buf = Buffer.concat(chunks, total);
            if (buf.subarray(0, 4).toString('ascii') !== 'glTF') throw tripoError('ไฟล์ที่ได้จาก Tripo ไม่ใช่โมเดล GLB', { kind: 'invalid' });
            fs.mkdirSync(path.dirname(destPath), { recursive: true });
            const partial = destPath + '.part';
            try {
                fs.writeFileSync(partial, buf);
                fs.renameSync(partial, destPath);
            } catch (err) {
                fs.rmSync(partial, { force: true });
                throw err;
            }
        }
    };
}

// server.js loads .env before this file is required (tests never load it, so they cannot reach the real key)
const client = createTripoClient({ apiKey: process.env.TRIPO_API_KEY || '' });

module.exports = { createTripoClient, client, GENERATION };
