# ผู้ขายขอโมเดล 3 มิติ ผู้ดูแลสร้างด้วย Tripo AI — แผนการลงมือทำ

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** ผู้ขายส่งคำขอโมเดล 3 มิติจากหน้าแก้ไขสินค้า แล้วผู้ดูแลสร้างด้วย Tripo v3 ตรวจผล และเผยแพร่ไปที่หน้าสินค้า ระหว่างสร้างมีแอนิเมชันแสดงสถานะ

**Architecture:**
- **ไคลเอนต์ Tripo:** `services/tripoService.js` เป็นไคลเอนต์ Tripo v3 ที่ส่ง `fetch` ปลอมเข้าไปแทนได้
- **ตรรกะคำขอ:** `services/model3dRequests.js` ถือสถานะของคำขอ การตรวจสิทธิ์ และงานติดตามที่ทำทีละรอบ (`tick`)
- **API:** `routes/model3d.js` ผูกที่ `/api/model3d` มีทั้ง API ของผู้ขายและผู้ดูแล
- **ตัวจับเวลา:** `server.js` เรียก `tick` ทุก 5 วินาทีหลังเปิดฐานข้อมูล ตัว tick อ่านงานจากฐานข้อมูลทุกครั้ง พอรีสตาร์ตจึงติดตามงานต่อได้เอง
- **หน้าเว็บ:** `public/js/model3d-status.js` วาดสถานะและแอนิเมชัน ใช้ร่วมกันทั้งหน้าผู้ขายและหน้าผู้ดูแล

**Tech Stack:** Express 4, MariaDB 10.11 (Docker) / SQLite ในหน่วยความจำสำหรับทดสอบ, vanilla JS, `node --test`, Playwright (ชุดตรวจใน scratchpad), `<model-viewer>` 3.5.0 ที่มีอยู่แล้ว

**Spec:** `docs/superpowers/specs/2026-12-23-tripo-3d-requests-design.md` (อ่านหัวข้อ "อัปเดตหลังตรวจเอกสารทางการ" ด้วย)

## Global Constraints
- **ห้าม commit และห้าม push** (กฎของผู้ใช้) ข้ามขั้น commit ทั้งหมด
  - ก่อนแก้ไฟล์แรกให้สร้าง branch `tripo-3d-requests` จาก `main` งานทั้งหมดอยู่ใน working tree ของ branch นี้
- ไม่เพิ่มแพ็กเกจ npm ใช้ `fetch`, `FormData` และ `Blob` ของ Node
- **Tripo**
  - ใช้ v3 ที่ `https://openapi.tripo3d.ai/v3` ส่งคีย์ใน header `Authorization: Bearer <TRIPO_API_KEY>`
  - ค่าในการสร้าง: `model: 'v3.5-20261108'`, `texture: true`, `pbr: false`, `texture_quality: 'standard'` (40 เครดิต)
- **คีย์:** ชื่อ `TRIPO_API_KEY` ห้ามพิมพ์คีย์ลงใน log คำตอบของ API หรือข้อความผิดพลาด และห้ามแก้ `.env` ของผู้ใช้
- ส่งให้ Tripo เฉพาะไฟล์รูป ไม่ส่งชื่อ อีเมล หรือข้อมูลความพิการ
- **สถานะ:** `pending`, `generating`, `ready`, `published`, `rejected`, `cancelled`, `failed`
  - สถานะที่ยังไม่จบคือ `pending`, `generating`, `ready`, `failed` สินค้าหนึ่งชิ้นมีคำขอที่ยังไม่จบได้ทีละคำขอ
- **รูป**
  - 1–4 รูป และต้องเป็นรูปของสินค้าชิ้นนั้นที่อยู่ใต้ `/uploads/products/` ไฟล์นามสกุล `.jpg`, `.jpeg`, `.png` หรือ `.webp`
  - รูปแรกมุมเป็น `front` รูปอื่นเป็น `left`, `back` หรือ `right` ห้ามซ้ำ
- **ขีดจำกัด:** ข้อความถึงผู้ดูแลไม่เกิน 300 ตัวอักษร เหตุผลที่ปฏิเสธต้องมี และไม่เกิน 300 ตัวอักษร
- **การติดตามงาน**
  - หมดเวลา 15 นาทีนับจาก `generation_started_at`
  - ถ้าเป็น `generating` แต่ไม่มี `tripo_task_id` เกิน 2 นาที (เซิร์ฟเวอร์ล่มกลางทาง) ให้เป็น `failed`
- **ไฟล์โมเดล**
  - ขนาดไม่เกิน 50 MB และ 4 ไบต์แรกต้องเป็น `glTF`
  - เก็บที่ `public/uploads/models/model-<requestId>-<timestamp>.glb` และเรียกด้วย URL `/uploads/models/...`
- **ฐานข้อมูล**
  - ไม่ใช้ stored procedure ไม่มี `;` ในคอมเมนต์ของ `schema.sql` migration ใช้รูปแบบ `SET @x = IF(...)` และใช้ได้กับ MariaDB 10.4
  - ใช้กับ Docker MariaDB ทันที แล้วตรวจว่าเห็นใน phpMyAdmin (localhost:8080)
- **หน้าตา:** โทนเขียว ฟอนต์ Sarabun ใช้ class เดิม ไม่เพิ่มสีใหม่ ปุ่มสูงอย่างน้อย 44px กรอบโฟกัสสีเหลืองเดิม contrast อย่างน้อย 4.5:1
- **ตัวเลขจริงเท่านั้น:** เครดิตที่โหลดไม่ได้แสดง "—" เปอร์เซ็นต์แสดงเฉพาะเมื่อ `progress` ไม่เป็น null
- **ข้อมูลทดสอบบนฐานข้อมูลจริง:** ใช้บัญชีและสินค้า `zz-…` เท่านั้น แล้วลบทั้งแถวและไฟล์ทิ้งหลังทดสอบ

## Review Focus
1. **ผู้ดูแลกด "สร้าง" สองครั้งติดกัน หรือผู้ดูแลสองคนกดพร้อมกัน:** ต้องเรียก Tripo ครั้งเดียว ครั้งที่สองได้ 409 ทดสอบใน Task 4
2. **ผู้ขายเปลี่ยนหรือลบรูปหลังส่งคำขอ แล้วผู้ดูแลกดสร้าง:** คำขอเป็น `failed` พร้อมข้อความ "ไม่พบไฟล์รูป…" โดยไม่เรียก Tripo และไม่เสียเครดิต ทดสอบใน Task 4
3. **สินค้าถูกลบระหว่างที่คำขอเป็น `generating`:** แถวคำขอถูกลบตาม CASCADE งานติดตามรอบถัดไปต้องไม่ล่ม และไม่สร้างไฟล์ค้าง ทดสอบใน Task 4
4. **Tripo บอกว่าสำเร็จแต่ไม่มี `model_url` หรือได้ไฟล์ที่ไม่ใช่ GLB หรือใหญ่เกิน 50 MB:** เป็น `failed` และไม่มีไฟล์เหลือในโฟลเดอร์ ถ้าดาวน์โหลดไม่สำเร็จเพราะเครือข่าย ให้ลองใหม่รอบถัดไป ทดสอบใน Task 2 และ 4
5. **เซิร์ฟเวอร์รีสตาร์ตกลางงาน:** ถ้าคำขอเป็น `generating` และมีรหัสงานแล้ว รอบถัดไปต้องติดตามต่อจนได้ `ready` ถ้ายังไม่มีรหัสงานเกิน 2 นาที เป็น `failed` ทดสอบใน Task 4

---

### Task 1: ตาราง `model_3d_requests`

**Files:**
- Modify: `db/schema.sql`, `db/schema.sqlite.sql`, `config/database.js` (ถ้าตารางต้องสร้างผ่านโค้ดตอนเริ่ม ให้ทำตามแบบของ `user_social_accounts`)
- Create: `db/migrations/20261223_model_3d_requests.sql`, `db/migrations/20261223_model_3d_requests_rollback.sql`
- Test: `tests/model-3d-requests.test.js` (สร้างใหม่)

**Interfaces:**
- Produces: ตาราง `model_3d_requests` มีคอลัมน์
  - `id`
  - `product_id` (FK products, ON DELETE CASCADE)
  - `requested_by` (FK users, ON DELETE CASCADE)
  - `image_urls` (TEXT, JSON)
  - `view_labels` (TEXT, JSON)
  - `seller_note` (VARCHAR 300 NULL)
  - `status` (MySQL ENUM ตาม Global Constraints, DEFAULT 'pending')
  - `tripo_task_id` (VARCHAR 100 NULL)
  - `progress` (INT NULL)
  - `model_url` (VARCHAR 255 NULL)
  - `reject_reason` (VARCHAR 300 NULL)
  - `handled_by` (FK users, ON DELETE SET NULL)
  - `generation_started_at` (DATETIME NULL)
  - `created_at`, `updated_at`
  - index `(product_id, status)` และ `(status)`

- [ ] **Step 1: เขียนเทสต์ที่ต้องล้มก่อน**
```js
test('schema: model_3d_requests has every column and cascades with its product', async () => {
  const cols = (await api.db.all('PRAGMA table_info(model_3d_requests)')).map(c => c.name);
  for (const c of ['product_id','requested_by','image_urls','view_labels','seller_note','status','tripo_task_id','progress','model_url','reject_reason','handled_by','generation_started_at','created_at','updated_at']) assert.ok(cols.includes(c), c);
  await api.db.run("INSERT INTO model_3d_requests (product_id, requested_by, image_urls, view_labels) VALUES (2, 2, '[]', '[]')");
  assert.equal((await api.db.get('SELECT status FROM model_3d_requests WHERE product_id = 2')).status, 'pending');
  await api.db.run('PRAGMA foreign_keys = ON'); await api.db.run('DELETE FROM products WHERE id = 2');
  assert.equal(await api.count('model_3d_requests'), 0);
});
```
- [ ] **Step 2:** `node --test tests/model-3d-requests.test.js` Expected: FAIL เพราะ `no such table: model_3d_requests`
- [ ] **Step 3:** เพิ่มตารางใน `schema.sql` และ `schema.sqlite.sql` แล้วเขียน migration และ rollback (rollback คือ `DROP TABLE IF EXISTS model_3d_requests`) ตามแบบ `20261222_social_login.sql`
- [ ] **Step 4:** `npm test` Expected: ทุกเทสต์ผ่าน (96 + 1)
- [ ] **Step 5:** ใช้ migration กับ Docker
  ```bash
  docker compose exec -T db sh -c 'mariadb -uroot -p"$MARIADB_ROOT_PASSWORD" inclusive_marketplace' < db/migrations/20261223_model_3d_requests.sql
  ```
  แล้วตรวจ `information_schema.columns` Expected: 15 คอลัมน์ จำนวนตารางเป็น 52 และ phpMyAdmin ตอบ 200

### Task 2: ไคลเอนต์ Tripo v3 (`services/tripoService.js`)

**Files:**
- Create: `services/tripoService.js`
- Test: `tests/tripo-service.test.js`

**Interfaces:**
- Produces: `createTripoClient({ apiKey, fetchImpl = fetch, baseUrl = 'https://openapi.tripo3d.ai/v3' })` คืน client ที่มี
  - `isConfigured(): boolean`
  - `uploadImage(filePath: string): Promise<string>` คืน file_token
  - `createTask(views: Array<{view:'front'|'left'|'back'|'right', token:string}>): Promise<string>` คืน task_id
    - 1 รูปเรียก `/generation/image-to-model` ด้วย `input`
    - ตั้งแต่ 2 รูปเรียก `/generation/multiview-to-model` ด้วย `inputs: [{front: t}, …]`
  - `getTask(taskId): Promise<{ status, progress: number|null, modelUrl: string|null, error: string|null }>`
    - `status` เป็น `'queued'|'running'|'success'|'failed'`
    - `cancelled`, `banned` และ `expired` ให้เป็น `failed`
    - `unknown` ให้เป็น `running`
  - `getBalance(): Promise<number|null>` คืนเครดิต หรือ null เมื่อผิดพลาด
  - `downloadModel(url, destPath, maxBytes = 50*1024*1024): Promise<void>` throw แบบมีชนิด
    - `err.kind = 'network'` (ลองใหม่ได้)
    - `err.kind = 'invalid'` (ไม่ใช่ glTF หรือใหญ่เกิน) และลบไฟล์ที่เขียนไปบางส่วนทิ้ง
- Produces: `module.exports = { createTripoClient, client }` โดยที่ `client = createTripoClient({ apiKey: process.env.TRIPO_API_KEY })`
- ข้อผิดพลาดทุกแบบเป็น `Error` ที่มีข้อความภาษาไทยอ่านเข้าใจได้ และ**ต้องไม่มีคีย์อยู่ในข้อความ**

- [ ] **Step 1: เขียนเทสต์ที่ต้องล้มก่อน** ใช้ `fetchImpl` ปลอมที่จดทุก request ไว้
```js
test('one picture uses image-to-model with the fixed settings and a Bearer key', ...)
  // assert url endsWith '/generation/image-to-model', headers.Authorization === 'Bearer k-test'
  // assert body deepEqual { input:'tok1', model:'v3.5-20261108', texture:true, pbr:false, texture_quality:'standard' }
test('several pictures use multiview-to-model with view keys, front first', ...)
  // inputs deepEqual [{front:'a'},{back:'b'}]
test('upload sends multipart field "file" and returns data.file_token', ...)
test('getTask maps success/progress/model_url and treats cancelled, banned, expired as failed', ...)
test('getBalance returns data.balance, and null when Tripo answers an error', ...)
test('downloadModel refuses a file that is not glTF and leaves no file behind', ...)
test('downloadModel refuses a file over the limit (kind invalid) and a dropped connection is kind network', ...)
test('no error message ever contains the API key', ...)   // key 'k-secret-123' with a 401 response carrying the key in its body
```
- [ ] **Step 2:** `node --test tests/tripo-service.test.js` Expected: FAIL เพราะ `Cannot find module '../services/tripoService'`
- [ ] **Step 3:** เขียน `createTripoClient` คำตอบที่ `code !== 0` หรือ HTTP ไม่ใช่ 2xx ให้กลายเป็นข้อความ "Tripo ตอบกลับผิดพลาด (รหัส N)" ไม่ใส่ข้อความเดิมจาก Tripo ลงไปตรงๆ
- [ ] **Step 4:** `node --test tests/tripo-service.test.js` Expected: PASS ทั้ง 8 เทสต์

### Task 3: คำขอของผู้ขาย (`services/model3dRequests.js` + `routes/model3d.js`)

**Files:**
- Create: `services/model3dRequests.js`, `routes/model3d.js`
- Modify: `server.js` (เพิ่ม `app.use('/api/model3d', require('./routes/model3d'))`), `tests/helpers/api.js` (เพิ่ม `'model3d'` ใน loop ของ route)
- Test: `tests/model-3d-requests.test.js`

**Interfaces:**
- Produces: `configure({ client, publicDir, modelsDir, now })` ใช้ตั้งค่าตอนทดสอบ
  - ค่าเริ่มต้น: `client` คือ `tripoService.client`, `publicDir` คือ `public/`, `modelsDir` คือ `public/uploads/models`, `now` คือ `Date.now`
- **API ของผู้ขาย** (`authenticate` แล้วตรวจว่าเป็นเจ้าของสินค้า ร้านเป็น `approved` และสินค้าไม่ได้ถูกผู้ดูแลนำออก)
  - `GET /api/model3d/products/:productId` คืน `{ request: <ล่าสุด>|null, images: [{url, alt}] }`
    - `images` เป็นรูปของสินค้าที่เลือกได้ (อยู่ใต้ `/uploads/products/` และนามสกุลอยู่ในรายการ) เรียงรูปหลักก่อน
  - `POST /api/model3d/products/:productId/requests` body `{ images: [{url, view}], note }` คืน 201 พร้อม `{ request }`
    - ถ้ามีคำขอที่ยังไม่จบอยู่แล้ว คืน 409
    - แจ้งผู้ดูแลทุกคนด้วย `type: 'model3d_request'` และ `link: '/admin-3d-models.html'`
  - `PUT /api/model3d/requests/:id/cancel` ยกเลิกได้เฉพาะคำขอที่เป็น `pending` (สถานะอื่นคืน 409)
  - `DELETE /api/model3d/products/:productId/model`
    - ตั้ง `products.model_3d_url = NULL` และลบแถว `product_3d_models`
    - ถ้าไฟล์อยู่ใต้ `/uploads/models/` ลบไฟล์ด้วย
- รูปแบบ request ที่คืน: `{ id, product_id, status, image_urls:[...], view_labels:[...], seller_note, progress, model_url, reject_reason, generation_started_at, elapsed_seconds, created_at }`
  - **ห้ามมี `tripo_task_id`** ในคำตอบของผู้ขาย
  - `elapsed_seconds` คำนวณจาก `now() - generation_started_at` ขณะที่เป็น `generating` นอกนั้นเป็น null

- [ ] **Step 1: เขียนเทสต์ที่ต้องล้มก่อน** สร้างไฟล์รูปจริงใน `publicDir` ชั่วคราว (`fs.mkdtempSync`) และตั้งรูปสินค้า 1 เป็น `/uploads/products/zz-a.jpg` กับ `/uploads/products/zz-b.png`
```js
test('seller asks for a model with one picture: pending, admins notified, no task id in the answer', ...)
  // POST as user 2 → 201, request.status === 'pending', !('tripo_task_id' in request); notifications for user 1 type 'model3d_request'
test('only the owner of an approved store may ask', ...)  // user 3 → 403 on product 1, user 4 (buyer) → 403, user 6 (pending store, product 4) → 403, guest → 401
test('pictures must be the product\'s own uploads, 1-4, front first, views unique', ...)
  // '/images/x.webp' → 400, 'https://evil/x.jpg' → 400, '/uploads/products/../../server.js' → 400, 5 images → 400,
  // first view 'left' → 400, two 'back' → 400, '.gif' → 400, note of 301 chars → 400
test('one open request per product; a finished one allows a new request', ...)  // second POST → 409; cancel → then POST → 201
test('cancel works only while pending', ...)
test('seller removes a published model: url cleared, product_3d_models row gone, file deleted', ...)
```
- [ ] **Step 2:** `node --test tests/model-3d-requests.test.js` Expected: FAIL (404 จาก route ที่ยังไม่มี)
- [ ] **Step 3:** เขียน service และ route ตามแบบของ route เดิม (คำตอบเป็น `{ success, message, data }` ข้อความภาษาไทย ส่ง error ต่อด้วย `next(err)`)
  - การตรวจ path ของรูป: `path.resolve(publicDir, '.' + url)` ต้องขึ้นต้นด้วย `path.resolve(publicDir, 'uploads/products') + path.sep`
- [ ] **Step 4:** `npm test` Expected: ผ่านทั้งหมด

### Task 4: ผู้ดูแลสร้าง เผยแพร่ ปฏิเสธ และงานติดตาม

**Files:**
- Modify: `services/model3dRequests.js`, `routes/model3d.js`, `services/adminLog.js`, `server.js`, `routes/admin.js` (`/admin/stats` เพิ่ม `model_3d_pending`)
- Test: `tests/model-3d-requests.test.js`

**Interfaces:**
- **API ของผู้ดูแล** (`authenticate`, `authorize('admin')`)
  - `GET /api/model3d/admin/requests?status=` คืนรายการเรียงใหม่สุดก่อน แต่ละรายการมี `product_name`, `store_name` และ `requester_name` เพิ่มจากรูปแบบเดิม
  - `GET /api/model3d/admin/balance` คืน `{ configured: boolean, credits: number|null }`
  - `POST /api/model3d/admin/requests/:id/generate` คืน 202 ทันทีเมื่อส่งงานสำเร็จ
    - ไม่มีคีย์: 503 พร้อมข้อความ "ยังไม่ได้ตั้งค่า TRIPO_API_KEY"
    - สถานะไม่ถูกต้อง หรือมีคนกดไปแล้ว: 409
  - `PUT /api/model3d/admin/requests/:id/publish` ได้เฉพาะ `ready`
  - `PUT /api/model3d/admin/requests/:id/reject` body `{ reason }` ได้เฉพาะ `pending`, `ready`, `failed`
- **การกดสร้าง (algorithm)**
  1. จองคำขอด้วยคำสั่งเดียว:
     ```sql
     UPDATE model_3d_requests SET status='generating', progress=NULL, tripo_task_id=NULL, reject_reason=NULL,
       generation_started_at=CURRENT_TIMESTAMP, handled_by=? WHERE id=? AND status IN ('pending','ready','failed')
     ```
     ถ้า changes = 0 คืน 409
  2. ตรวจว่าไฟล์รูปทุกไฟล์ยังอยู่ ถ้าหายให้เป็น `failed` ด้วยข้อความ "ไม่พบไฟล์รูปที่เลือก กรุณาส่งคำขอใหม่" โดยไม่เรียก Tripo
  3. `uploadImage` ทีละรูป แล้ว `createTask` แล้วบันทึก `tripo_task_id` ถ้าผิดพลาดให้เป็น `failed` พร้อมข้อความภาษาไทยจาก client
  4. ถ้าคำขอเดิมเป็น `ready` ลบไฟล์ `model_url` เดิมที่ยังไม่ได้เผยแพร่ทิ้ง
- **`tick()`** เป็น `Promise<void>` ทำทีละแถวที่เป็น `generating`
  - ไม่มีรหัสงานเกิน 2 นาที, หรือเกิน 15 นาที → `failed` ("สร้างนานเกินกำหนด กรุณาลองอีกครั้ง")
  - ถาม `getTask`
    - `running` / `queued` → บันทึก `progress`
    - `failed` → `failed` พร้อมข้อความ
    - `success` ไม่มี `modelUrl` → `failed`
    - `success` มี `modelUrl` → `downloadModel` ไปที่ `modelsDir`
      - ดาวน์โหลดสำเร็จ → `ready`, `model_url`, `progress = 100`
      - `kind 'network'` → ยังเป็น `generating` แล้วลองใหม่รอบหน้า
      - `kind 'invalid'` → `failed`
  - ก่อนเขียนผลทุกครั้ง ใช้ `UPDATE … WHERE id=? AND status='generating'` เพื่อไม่ทับสถานะที่ถูกปฏิเสธหรือลบไปแล้ว
    - ถ้า changes = 0 หลังดาวน์โหลด ให้ลบไฟล์ที่เพิ่งดาวน์โหลดทิ้ง
  - ความผิดพลาดของแถวหนึ่ง ต้องไม่หยุดแถวอื่น
  - แต่ละรอบต้องไม่ซ้อนกัน มี flag `running`
- **ตอนเปลี่ยนเป็น `failed`, `published` หรือ `rejected`:** แจ้งผู้ขายด้วย `type: 'model3d_update'` และ `link: '/product-add.html?id=<productId>'`
- **เผยแพร่**
  - ตั้ง `products.model_3d_url = model_url`
  - upsert `product_3d_models` ด้วย `status = 'completed'`, `tripo_task_id`, และ `source_image_count` เท่ากับจำนวนรูป
  - คำขอเปลี่ยนเป็น `published`
- **`adminLog.ACTIONS`** เพิ่ม `model3d_generate: 'สร้างโมเดล 3D'`, `model3d_publish: 'เผยแพร่โมเดล 3D'`, `model3d_reject: 'ปฏิเสธคำขอโมเดล 3D'`
- **`server.js`:** หลัง `db.init()` เรียก `setInterval(() => model3dRequests.tick().catch(e => console.warn('[3D]', e.message)), 5000)` ยกเว้นเมื่อ `NODE_ENV === 'test'`

- [ ] **Step 1: เขียนเทสต์ที่ต้องล้มก่อน** ใช้ client ปลอมที่นับจำนวนครั้งที่ถูกเรียก และ `now` ที่เลื่อนเวลาได้
```js
test('admin generates: one Tripo call even when pressed twice at once', ...)   // Promise.all two POSTs → [202, 409], fake.createTask calls === 1
test('generate without a key answers 503 and the request stays pending', ...)
test('a picture deleted after the request fails without calling Tripo', ...)  // status failed, reject_reason includes 'ไม่พบไฟล์รูป', uploads === 0
test('tick follows a task to ready and stores a real glb under modelsDir', ...)  // progress 40 then ready, file starts with 'glTF'
test('tick: success without model_url, or a non-glTF file → failed and no file left', ...)
test('tick: a network error while downloading retries on the next tick', ...)
test('tick: 15 minutes → failed, and generating without a task id for 2 minutes → failed', ...)
test('tick survives a product deleted during generation and writes no file', ...)
test('tick picks up a task again after a restart (fresh configure, same rows)', ...)
test('publish puts the model on the product page data; reject needs a reason; seller is notified each time', ...)
  // GET /products/1 → data.model_3d_url === request.model_url, data.model_3d.status === 'completed'
test('admin endpoints refuse sellers and buyers; balance shows credits or null', ...)
test('the seller answers and admin list never contain the API key', ...)
```
- [ ] **Step 2:** `node --test tests/model-3d-requests.test.js` Expected: FAIL เฉพาะเทสต์ใหม่
- [ ] **Step 3:** เขียนตาม Interfaces ข้างบน
- [ ] **Step 4:** `npm test` Expected: ผ่านทั้งหมด

### Task 5: ตัววาดสถานะ แอนิเมชัน และหน้าผู้ขาย

**Files:**
- Create: `public/js/model3d-status.js`, `public/css/model3d.css`
- Modify: `public/product-add.html`, `public/js/product-add.js`
- Test: `tests/model-3d-requests.test.js` (เทสต์ฟังก์ชันใน `model3d-status.js` ผ่าน `require`) และชุด Playwright ใหม่ `/private/tmp/claude-501/s/202306392693/scratchpad/m3d.js`

**Interfaces:**
- Produces (`model3d-status.js` ใช้ได้ทั้งในเบราว์เซอร์ผ่าน `window.Model3dStatus` และใน Node ผ่าน `module.exports`)
  - `formatElapsed(seconds:number): string` → `'45 วินาที'`, `'1 นาที 20 วินาที'`, `'15 นาที'`
  - `statusText(request): string` ให้ข้อความตามสถานะ:
    - `pending` → 'รอผู้ดูแล'
    - `generating` → 'กำลังสร้างโมเดล 3 มิติ'
    - `ready` → 'รอผู้ดูแลตรวจ'
    - `published` → 'เผยแพร่แล้ว'
    - `rejected` → 'ไม่ได้รับการอนุมัติ: <เหตุผล>'
    - `failed` → 'สร้างไม่สำเร็จ: <เหตุผล>'
    - `cancelled` → 'ยกเลิกแล้ว'
  - `renderStatus(container: Element, request): void`
    - วาด `.model3d-status` ภายในมีไอคอนลูกบาศก์ SVG (`aria-hidden="true"`, class `.model3d-cube`) ข้อความสถานะ และ "เริ่มเมื่อ X ที่แล้ว"
    - เมื่อ `progress != null` เพิ่ม `<div role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow>`
  - `watch(fetchFn: () => Promise<request>, onChange: (request) => void): { stop() }`
    - ถามทุก 4 วินาทีขณะที่สถานะเป็น `generating` และหยุดเองเมื่อสถานะเปลี่ยน
    - เวลาที่ผ่านไปเดินทุก 1 วินาทีจาก `elapsed_seconds`
- **การประกาศ:** กล่องที่มี `aria-live="polite"` อยู่นอกตัววาด และเปลี่ยนข้อความเฉพาะตอนสถานะเปลี่ยน ไม่ใช่ทุกวินาที
- **CSS:** `.model3d-cube` หมุนช้าด้วย `@keyframes model3d-spin` รอบละ 3 วินาที ใช้ `transform` อย่างเดียว ใช้สี `var(--color-primary)` กฎหยุดภาพเคลื่อนไหวกลางใน `main.css` จะหยุดให้เอง ไม่ต้องเขียนกฎใหม่
- **หน้าแก้ไขสินค้า**
  - ปุ่ม `#btn-trellis-generate` เปลี่ยนเป็น `#btn-model3d-request` ข้อความ "ขอโมเดล 3 มิติ" ไม่ซ่อนตาม `model_3d_configured` อีกต่อไป
  - **ยังไม่บันทึก:** ปุ่ม disabled พร้อม hint "บันทึกสินค้าก่อน จึงจะขอโมเดล 3 มิติได้"
  - **ไม่มีรูปที่ใช้ได้:** hint "อัปโหลดรูป JPG, PNG หรือ WebP ก่อน"
  - **กล่องเลือกรูป:** ใช้ `<dialog>` ตามแบบ `.pvs-dialog` ในหน้าโปรไฟล์ (`public/css/privacy-settings.css`) หน้านี้ยังไม่มีกล่องแบบนี้
    - รูปหลักถูกเลือกไว้และกำหนดเป็น "ด้านหน้า"
    - รูปอื่นมี checkbox และ `<select>` มุม (ด้านซ้าย / ด้านหลัง / ด้านขวา)
    - มี textarea ข้อความถึงผู้ดูแล ไม่เกิน 300 ตัวอักษร พร้อมตัวนับ
    - ปุ่ม "ส่งคำขอ" กับ "ยกเลิก"
  - **บรรทัดสถานะ:** ใช้ `renderStatus`
    - `pending` มีปุ่ม "ยกเลิกคำขอ"
    - ถ้าสินค้ามีโมเดลอยู่ มีปุ่ม "นำโมเดล 3 มิติออก" (ยืนยันก่อน)
  - ฟังก์ชัน `aiGenerate3DModelTrellis` ถูกนำออกจากหน้า แต่ `services/trellisService.js` และ `/api/ai/generate-3d` ยังอยู่

- [ ] **Step 1: เขียนเทสต์ที่ต้องล้มก่อน**
```js
test('status helpers: elapsed time and Thai status text', () => {
  const S = require('../public/js/model3d-status.js');
  assert.equal(S.formatElapsed(45), '45 วินาที'); assert.equal(S.formatElapsed(80), '1 นาที 20 วินาที'); assert.equal(S.formatElapsed(900), '15 นาที');
  assert.equal(S.statusText({ status: 'rejected', reject_reason: 'รูปไม่ชัด' }), 'ไม่ได้รับการอนุมัติ: รูปไม่ชัด');
});
```
- [ ] **Step 2:** `node --test tests/model-3d-requests.test.js` Expected: FAIL เพราะ `Cannot find module`
- [ ] **Step 3:** เขียนไฟล์ทั้งหมดตาม Interfaces
- [ ] **Step 4:** `npm test` Expected: ผ่านทั้งหมด
- [ ] **Step 5: เขียน Playwright `m3d.js` กลุ่ม `seller`** บนเว็บจริงที่ :3000 ใช้บัญชีผู้ขาย `zz-…` ร้าน approved และสินค้า `zz-…` ที่มีรูปอัปโหลด
  - ส่งคำขอ แล้วเห็น "รอผู้ดูแล"
  - ยกเลิกได้
  - ตั้งแถวเป็น `generating` ด้วย SQL แล้วตรวจว่า:
    - `.model3d-cube` มี animation-name เป็น `model3d-spin`
    - ไม่มี progressbar เมื่อ `progress` เป็น NULL และมีเมื่อเป็น 40
    - ใน `html.a11y-stop-motion` animation-duration เท่ากับ 0.01ms แต่เวลายังเดิน
    - เปลี่ยนแถวเป็น `ready` แล้วหน้าเปลี่ยนเองภายใน 6 วินาที
  - ตรวจที่ 375/768/1440px × ปกติ / ตัวอักษรใหญ่มาก / คอนทราสต์สูง: axe = 0, ไม่ล้นจอ, ปุ่มสูง ≥ 44px, ใช้คีย์บอร์ดเปิดและปิดกล่องเลือกรูปได้ และโฟกัสกลับไปที่ปุ่มเดิม
  - Expected: FAIL = 0

### Task 6: หน้าผู้ดูแล `admin-3d-models.html`

**Files:**
- Create: `public/admin-3d-models.html`, `public/js/admin-3d-models.js`
- Modify: แถบเมนูของทุก `public/admin-*.html` (เพิ่มลิงก์ "คำขอโมเดล 3D" ต่อจาก "จัดการสินค้า" แก้ทุกไฟล์ด้วยสคริปต์ครั้งเดียว), `public/admin-dashboard.html` และ `public/js/admin.js` (การ์ด "สินค้าที่มีโมเดล 3D" แสดง "รอสร้าง N คำขอ" จาก `model_3d_pending` เป็นลิงก์ไปหน้าใหม่), `tests/admin-pages.test.js`
- Test: `tests/admin-pages.test.js` และ `m3d.js` กลุ่ม `admin`

**Interfaces:**
- Consumes: API ผู้ดูแลจาก Task 4 และ `Model3dStatus` จาก Task 5
- **หน้าใหม่** ใช้โครงเดียวกับ `admin-reviews.html` (หัวเว็บ แถบเมนู `aria-current="page"` และ h1 "คำขอโมเดล 3D")
  - **เครดิต:** แถว "เครดิต Tripo คงเหลือ: N" ถ้าเป็น null แสดง "—" ถ้า `configured: false` แสดงข้อความ "ยังไม่ได้ตั้งค่า TRIPO_API_KEY"
  - **ตัวกรองสถานะ:** ใช้ปุ่มกลุ่มที่มี `aria-pressed` ค่าเริ่มต้นคือ "ต้องจัดการ" = pending + ready + failed
  - **การ์ดคำขอ:** รูปที่เลือกพร้อมป้ายมุม ชื่อสินค้า (ลิงก์ไปหน้าสินค้า) ร้าน ผู้ขอ วันที่ ข้อความของผู้ขาย และ `renderStatus`
  - **ปุ่มตามสถานะ** ตามสเปก: สร้าง / ปฏิเสธ / เผยแพร่ / สร้างใหม่ / สร้างอีกครั้ง
    - ปุ่มที่ใช้เครดิตเปิด `confirm` ที่มีข้อความ "จะใช้เครดิต Tripo ประมาณ 40 เครดิต"
    - ปุ่มสร้างเป็น disabled เมื่อ `configured: false`
  - **`ready`:** แสดง `<model-viewer camera-controls>` จาก `model_url` พร้อม `alt="โมเดล 3 มิติของ <ชื่อสินค้า> รอตรวจ"`
  - **ปฏิเสธ:** เปิด `<dialog>` ตามแบบกล่องปฏิเสธร้านใน `admin-stores.html` ที่มี textarea เหตุผล (บังคับ ไม่เกิน 300 ตัวอักษร)
  - **ระหว่างกำลังสร้าง:** ใช้ `watch` ต่อการ์ดที่เป็น `generating` และอัปเดตเครดิตเมื่องานจบ
- **`tests/admin-pages.test.js`:** ทุกไฟล์ `public/admin-*.html` ที่มีแถบเมนู ต้องมี `href="/admin-3d-models.html"` และหน้าใหม่ต้องมี h1 เดียว และ id ไม่ซ้ำ

- [ ] **Step 1: เขียนเทสต์ที่ต้องล้มก่อน** ใน `tests/admin-pages.test.js`
```js
test('every admin page links to the 3D request page, which has one h1 and unique ids', () => { /* readdir public, filter admin-*.html with 'admin-menu-link' */ });
```
- [ ] **Step 2:** `node --test tests/admin-pages.test.js` Expected: FAIL
- [ ] **Step 3:** เขียนหน้า สคริปต์ และลิงก์เมนู
- [ ] **Step 4:** `npm test` Expected: ผ่านทั้งหมด
- [ ] **Step 5: Playwright `m3d.js` กลุ่ม `admin`** (ไม่มีคีย์จริง ใช้ SQL จำลองสถานะ และไฟล์ glb ทดสอบเล็กๆ ที่สร้างใน `public/uploads/models/zz-…` แล้วลบทิ้ง)
  - ไม่มีคีย์ → ปุ่มสร้าง disabled และมีข้อความ
  - ปฏิเสธต้องมีเหตุผล
  - แถว `ready` แสดง model-viewer และเผยแพร่ได้ หน้าสินค้าแสดงปุ่ม 3D
  - การ์ด `generating` มีแอนิเมชันตามกลุ่ม seller
  - ตรวจ 3 ขนาดจอ × 3 โหมด ได้ axe = 0 และใช้คีย์บอร์ดได้ตลอด
  - Expected: FAIL = 0

### Task 7: เอกสาร ค่าตั้ง และตรวจรอบสุดท้าย

**Files:**
- Modify: `.env.example` (เพิ่ม `TRIPO_API_KEY=` ค่าว่าง และคอมเมนต์ภาษาไทยหนึ่งบรรทัด), `README.md` (หัวข้อ "โมเดล 3 มิติด้วย Tripo": วิธีขอคีย์ที่ developers.tripo3d.ai, ราคา 40 เครดิตต่อโมเดล, การขอและอนุมัติ, งานล้มเหลวไม่เสียเครดิต และเพิ่ม `admin-3d-models.html` ในรายการหน้าเว็บ)

- [ ] **Step 1:** `npm test` และ `node scripts/check-contrast.js` Expected: ผ่านทั้งหมด และขึ้นว่า "ผ่านทุกคู่"
- [ ] **Step 2:** รัน `m3d.js` ทุกกลุ่ม และชุดเดิม `acc.js`, `acc5.js`, `tab.js`, `anim.js`, `lo.js`, `fx.js`, `tt.js`
  - Expected: `m3d` FAIL = 0 ชุดเดิมผ่านเท่าเดิม (tab มี 1 ข้อที่รู้อยู่แล้วว่าล้มก่อนหน้านี้ "log: more rows… 14")
- [ ] **Step 3:** ตรวจว่าข้อมูลทดสอบไม่เหลือ
  - แถว `zz` ในตาราง users, stores, products, model_3d_requests เป็น 0
  - ไม่มีไฟล์ `zz-*` ใน `public/uploads/models` และ `public/uploads/products`
  - `admin_actions` กลับเท่าก่อนทดสอบ จำนวนตารางเป็น 52 และ phpMyAdmin ตอบ 200
- [ ] **Step 4:** สแกนหาค่าลับใน diff (`git diff | grep -iE "tripo.*(key|token)\s*=\s*\S{8,}"`) Expected: พบแค่ค่าที่ใช้ในเทสต์ (`k-test`, `k-secret-123`)
- [ ] **Step 5:** ไม่ commit (กฎของผู้ใช้) รายงานผลให้ผู้ใช้
  - ทดสอบกับ Tripo จริงหนึ่งครั้งเมื่อผู้ใช้ใส่คีย์ใน `.env` แล้วและสั่งเอง
