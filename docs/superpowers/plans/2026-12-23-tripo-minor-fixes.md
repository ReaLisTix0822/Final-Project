# แก้ปัญหาย่อย 7 ข้อของงานโมเดล 3 มิติ — แผนงาน

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** ปิดปัญหาย่อย M1, M2, M3, M5, M6, M7, M8 ของงานคำขอโมเดล 3 มิติด้วย Tripo โดยไม่เปลี่ยนขั้นตอนหลัก

**Architecture:** แก้ส่วนใหญ่ใน `services/model3dRequests.js` เพิ่มคอลัมน์ `admin_note` หนึ่งคอลัมน์ ดาวน์โหลดใน `services/tripoService.js` เปลี่ยนเป็นอ่านทีละส่วน เส้นทางลบสินค้าสองเส้นเรียก helper ตัวใหม่ และการ์ดผู้ดูแลแสดง `admin_note`

**Tech Stack:** Express 4, MariaDB 10.11 / SQLite (เทสต์), vanilla JS, `node --test`, Playwright + axe ใน scratchpad

**Spec:** `docs/superpowers/specs/2026-12-23-tripo-minor-fixes-design.md`

## Global Constraints

- **Branch:** สร้าง `tripo-minor-fixes` จาก `main` ก่อนแก้ไฟล์แรก ห้าม commit หรือ push จนกว่าผู้ใช้สั่ง ขั้น "Commit" ทุกขั้นในแผนนี้จึงเป็น "ไม่ commit"
- **ฐานข้อมูล:**
  - migration ใช้ `SET @tj_sql = IF(... information_schema ...)` แล้วตามด้วย `PREPARE`/`EXECUTE` ห้ามใช้ stored procedure และห้ามมี `;` ในคอมเมนต์ของ `schema.sql`
  - แก้ `schema.sql` และ `schema.sqlite.sql` ให้ตรงกัน แล้ว apply ลง Docker MariaDB `db` ทันที และยืนยันใน phpMyAdmin ที่ localhost:8080
- **เทสต์:**
  - ห้ามเรียก Tripo จริง ใช้ `fakeTripo()` หรือ `fakeFetch` เท่านั้น
  - บัญชีและข้อมูลทดสอบใน DB จริงต้องชื่อ `zz-…` และลบหลังทดสอบ
- **ข้อความ:**
  - ข้อความที่ผู้ขายเห็นเมื่อสร้างไม่สำเร็จ (ยกเว้นรูปหาย): `สร้างโมเดล 3 มิติไม่สำเร็จ ผู้ดูแลได้รับแจ้งแล้ว ยกเลิกคำขอแล้วส่งใหม่ได้`
  - ข้อความเมื่อรูปหาย (คงเดิม): `ไม่พบไฟล์รูปที่เลือก กรุณายกเลิกคำขอนี้แล้วส่งคำขอใหม่`
  - M2 (ผู้ดูแลเห็น): `ติดต่อ Tripo ไม่ได้ระหว่างส่งงาน งานอาจเริ่มและหักเครดิตไปแล้ว ตรวจยอดเครดิตก่อนลองใหม่`
  - M3 ข้อความกลาง: `เกิดข้อผิดพลาดในเซิร์ฟเวอร์ระหว่างส่งงาน`
  - M6 (ผู้ดูแลเห็น): `สร้างใหม่ไม่สำเร็จ: <สาเหตุ> ยังใช้โมเดลเดิมได้`
- **ความลับ:** ห้ามมีคีย์ Tripo หรือ path ของเซิร์ฟเวอร์ (`/Users`, `public/uploads` แบบเต็ม) ในคำตอบ API
- **หน้าเว็บ:** ใช้คลาสเดิม ไม่เพิ่มสี ต้องผ่านที่จอ 375/768/1440 ในโหมดปกติ ตัวอักษรใหญ่มาก และคอนทราสต์สูง โดย axe = 0 และปุ่มสูงอย่างน้อย 44px

## Review Focus

1. คำขอที่กำลัง "สร้างใหม่" จากสถานะรอตรวจ ถ้าเซิร์ฟเวอร์รีสตาร์ตระหว่างอัปโหลด กฎ 2 นาทีต้องพากลับไปรอตรวจพร้อมโมเดลเดิม ไม่ใช่ขึ้นว่าล้มเหลว (เทสต์ใน Task 3)
2. ผู้ขายนำโมเดลออก (`removeModel`) ระหว่างที่ผู้ดูแลกำลังสร้างใหม่ ไฟล์เดิมที่ยังผูกกับคำขอต้องไม่ถูกลบ เพราะ `discardModel` เห็นว่าแถวคำขอยังอ้างอิงอยู่ (เทสต์ใน Task 3)
3. `admin_note` ต้องไม่อยู่ในคำตอบฝั่งผู้ขายเลย แม้ค่าจะเป็น null (เทสต์ใน Task 1)
4. ดาวน์โหลดที่ไม่มี content-length และเกินขนาด ต้องไม่เหลือไฟล์ `.part` ค้าง (เทสต์ใน Task 4)
5. ลบสินค้าที่มีลิงก์โมเดลเดียวกับสินค้าอื่น ไฟล์นั้นต้องยังอยู่ (เทสต์ใน Task 5)

---

### Task 1: คอลัมน์ `admin_note` และแสดงเฉพาะผู้ดูแล

**Files:**
- Create: `db/migrations/20261223_model_3d_admin_note.sql`, `db/migrations/20261223_model_3d_admin_note_rollback.sql`
- Modify: `db/schema.sql`, `db/schema.sqlite.sql`, `config/database.js`, `services/model3dRequests.js`
- Test: `tests/model-3d-requests.test.js`

**Interfaces:**
- Produces: คอลัมน์ `model_3d_requests.admin_note` (`VARCHAR(300) NULL` วางหลัง `reject_reason`) และ `present(row, { admin: true })` มี `admin_note` แต่ `present(row)` ไม่มีคีย์นี้

- [ ] **Step 1: เขียนเทสต์ที่ตก**: ในเทสต์ schema แรก เพิ่ม `'admin_note'` ในรายชื่อคอลัมน์ แล้วเพิ่มเทสต์ใหม่

```js
test('admin_note reaches the admin list only, never the seller', async () => {
    await reset();
    await api.db.run("INSERT INTO model_3d_requests (product_id, requested_by, image_urls, view_labels, status, reject_reason, admin_note) VALUES (1, 2, ?, '[\"front\"]', 'failed', 'สำหรับผู้ขาย', 'zz-admin-only')", [JSON.stringify([A])]);
    const seller = await api.call('GET', '/model3d/products/1', undefined, 2);
    assert.ok(!('admin_note' in seller.data.request));
    assert.ok(!JSON.stringify(seller.data).includes('zz-admin-only'));
    const admin = await api.call('GET', '/model3d/admin/requests', undefined, 1);
    assert.equal(admin.data.requests.find(r => r.product_id === 1).admin_note, 'zz-admin-only');
});
```

- [ ] **Step 2: รันให้เห็นว่าตก**: `node --test tests/model-3d-requests.test.js` → ตกที่ `admin_note` (ยังไม่มีคอลัมน์) ถ้า key ของคำตอบ admin ไม่ใช่ `data.requests` ให้แก้เทสต์ตาม `routes/model3d.js:60`
- [ ] **Step 3: แก้ให้ผ่าน**:
  - เพิ่มคอลัมน์ในทั้งสอง schema
  - เพิ่ม `ensureColumn('model_3d_requests', 'admin_note', mysql ? 'VARCHAR(300) NULL AFTER reject_reason' : 'TEXT')` ใน `backfillLinkedTables` ถัดจากบรรทัด `ensureColumn` ที่มีอยู่
  - เขียน migration ตามแบบ `20261019_align_32_tables.sql:129` และ rollback ที่ `DROP COLUMN` แบบมีเงื่อนไขเดียวกัน
  - `present()` ใส่ `admin_note: row.admin_note || null` ในบล็อก `if (admin)`
- [ ] **Step 4: รันให้ผ่าน**: `npm test` → ผ่านทั้งหมด
- [ ] **Step 5: apply ลง MariaDB**:
  - รัน migration ใน container `db`
  - `SHOW COLUMNS FROM model_3d_requests LIKE 'admin_note'` ต้องได้ 1 แถว
  - รัน migration ซ้ำแล้วต้องไม่ error
  - phpMyAdmin ตอบ 200
- [ ] **Step 6: ไม่ commit**

### Task 2: ข้อความผู้ขายกับผู้ดูแลแยกกัน (M1, M2, M3)

**Files:**
- Modify: `services/model3dRequests.js`
- Test: `tests/model-3d-requests.test.js`

**Interfaces:**
- Consumes: คอลัมน์ `admin_note` จาก Task 1
- Produces: `markFailed(row, adminReason, { sellerReason } = {})`
  - เขียน `reject_reason` = `sellerReason` (ถ้าไม่ระบุใช้ข้อความผู้ขายทั่วไปใน Global Constraints)
  - เขียน `admin_note` = `adminReason` ตัดที่ 300 ตัวอักษร
  - แจ้งผู้ขายด้วย `sellerReason`
  - Task 3 จะขยายฟังก์ชันนี้ต่อ
- Produces: `reasonFrom(err, fallback) -> string` คืน `err.message` เมื่อ `err.kind` หรือ `err.code` มีค่า (คือ error ของ Tripo client) นอกนั้นคืน `fallback` และ `console.warn` ข้อความจริง

- [ ] **Step 1: เขียนเทสต์ที่ตก** (สามเทสต์):

```js
test('M1: Tripo refusing (no credits) shows the seller a plain message, the admin the real cause', async () => {
    // same setup as 'Tripo refusing the task (no credits)…', createTask throws Object.assign(new Error('เครดิต Tripo ไม่พอ กรุณาเติมเครดิตก่อน แล้วค่อยสร้างใหม่'), { code: 2010, httpStatus: 403 })
    // expect: row.reject_reason === 'สร้างโมเดล 3 มิติไม่สำเร็จ ผู้ดูแลได้รับแจ้งแล้ว ยกเลิกคำขอแล้วส่งใหม่ได้'
    //         row.admin_note includes 'เครดิต Tripo ไม่พอ'
    //         the seller's notification message does not include 'เครดิต'
});
test('M2: a network error while starting the task warns the admin that credits may be spent', async () => {
    // createTask throws Object.assign(new Error('ติดต่อ Tripo ไม่ได้ กรุณาลองใหม่อีกครั้ง'), { kind: 'network' })
    // expect generate → 502, admin_note === 'ติดต่อ Tripo ไม่ได้ระหว่างส่งงาน งานอาจเริ่มและหักเครดิตไปแล้ว ตรวจยอดเครดิตก่อนลองใหม่'
});
test('M3: a server error (no kind/code) never puts its text or a path in reject_reason or admin_note', async () => {
    // uploadImage throws new Error(`ENOENT: no such file, open '${publicDir}/uploads/products/zz-a.jpg'`)
    // expect admin_note === 'เกิดข้อผิดพลาดในเซิร์ฟเวอร์ระหว่างส่งงาน'
    //        neither reject_reason nor the 502 message includes publicDir or 'ENOENT'
});
```

  เขียนเนื้อเทสต์โดยอิงเทสต์ `'Tripo refusing the task (no credits)…'` บรรทัด 224 แล้วตั้งค่าคืนด้วย `model3d.configure({ client: fakeTripo() })` ในตอนท้าย
  ส่วนเทสต์เดิมที่ตรวจข้อความไทยใน `reject_reason` (บรรทัด 224 และ 276) ให้เปลี่ยนไปตรวจ `admin_note` แทน
- [ ] **Step 2: รันให้เห็นว่าตก**: ทั้งสามเทสต์ตกเพราะข้อความยังเป็นข้อความเดิม
- [ ] **Step 3: แก้ให้ผ่าน**:
  - `markFailed` ตาม Interfaces
  - `generate` ส่วน catch: ถ้า `err.kind === 'network'` และเกิดตอน `createTask` (ใช้ตัวแปร `stage` ที่ตั้งเป็น `'upload'`/`'create'`) ใช้ข้อความ M2 ถ้าไม่ใช่ ใช้ `reasonFrom(err, 'เกิดข้อผิดพลาดในเซิร์ฟเวอร์ระหว่างส่งงาน')`
  - คำตอบ 502 ใช้ข้อความเดียวกับ `admin_note`
  - กรณีรูปหายส่ง `sellerReason` เป็นข้อความรูปหาย
  - การเรียก `markFailed` ใน `followOne` ใช้ข้อความเดิมเป็น `adminReason`
- [ ] **Step 4: รันให้ผ่าน**: `npm test` → ผ่านทั้งหมด
- [ ] **Step 5: ไม่ commit**

### Task 3: สร้างใหม่แล้วล้ม กลับไปรอตรวจพร้อมโมเดลเดิม (M6)

**Files:**
- Modify: `services/model3dRequests.js`
- Test: `tests/model-3d-requests.test.js`

**Interfaces:**
- Consumes: `markFailed(row, adminReason, { sellerReason })` จาก Task 2
- Produces: ระหว่างสถานะ `generating` คอลัมน์ `model_url` เก็บโมเดลเดิม (ถ้ามี) ส่วน `markFailed` ทำดังนี้
  - เมื่อ `row.model_url` มีค่า: `finishGenerating(id, { status: 'ready', progress: null, tripo_task_id: null, admin_note: 'สร้างใหม่ไม่สำเร็จ: ' + adminReason + ' ยังใช้โมเดลเดิมได้' })` และไม่แจ้งผู้ขาย
  - ถ้าไม่มี ใช้พฤติกรรมของ Task 2

- [ ] **Step 1: เขียนเทสต์ที่ตก**: แทนเทสต์เดิม `'generating again from ready deletes the unpublished file first'` (บรรทัด 385) ด้วยสามเทสต์นี้

```js
test('M6: generate again from ready keeps the old file until the new one arrives, then deletes it', async () => {
    // reach ready with file F1 (tick as in line 236), generate again → F1 still exists, row.model_url === F1 while generating
    // task success with a new file → row.status 'ready', model_url F2 !== F1, F1 gone, F2 exists, admin_note null
});
test('M6: a failed regenerate goes back to ready with the old model and an admin note, seller not told', async () => {
    // reach ready with F1; generate again; fake.task = { status: 'failed', error: 'zz-boom' }; tick
    // expect status 'ready', model_url F1, F1 exists, admin_note === 'สร้างใหม่ไม่สำเร็จ: zz-boom ยังใช้โมเดลเดิมได้'
    // expect no new model3d_update notification since the regenerate; publish then works (200)
});
test('M6: regenerate interrupted by a restart (no task id, 2 minutes) returns to ready with the old model', async () => {
    // reach ready with F1; set status 'generating', tripo_task_id NULL, generation_started_at 3 minutes before clock
    // (the request is not in the starting set); tick → status 'ready', model_url F1
});
```

  และเพิ่มเทสต์จาก Review Focus ข้อ 2: ระหว่างสร้างใหม่ ผู้ขายเรียก `DELETE /model3d/products/1/model` (ดู route จริงใน `routes/model3d.js`) แล้ว F1 ต้องยังอยู่
- [ ] **Step 2: รันให้เห็นว่าตก**: เทสต์ M6 ตก เพราะตอนนี้ `generate` ลบ F1 และล้าง `model_url` ทิ้ง
- [ ] **Step 3: แก้ให้ผ่าน**:
  - การ claim ใน `generate` ไม่ล้าง `model_url` อีกต่อไป และไม่เรียก `discardModel` แต่ล้าง `admin_note = NULL`
  - `followOne` ตอนสำเร็จ: `finishGenerating(..., { status: 'ready', progress: 100, model_url: ใหม่, admin_note: null })` แล้วถ้าบันทึกได้ และ `row.model_url` มีค่าและไม่ใช่ไฟล์ใหม่ ให้เรียก `discardModel(row.product_id, row.model_url, { fromRequest: true })`
  - `markFailed` ตาม Interfaces
- [ ] **Step 4: รันให้ผ่าน**: `npm test` → ผ่านทั้งหมด
- [ ] **Step 5: ไม่ commit**

### Task 4: ดาวน์โหลดแบบนับขนาดระหว่างทาง (M5)

**Files:**
- Modify: `services/tripoService.js`
- Test: `tests/tripo-service.test.js`

**Interfaces:**
- Produces: `downloadModel(url, destPath, maxBytes)` มีลายเซ็นและชนิด error (`kind`) เหมือนเดิม

- [ ] **Step 1: เขียนเทสต์ที่ตก**:

```js
test('a download with no content-length stops as soon as it passes maxBytes', async () => {
    let pulled = 0;
    const body = new ReadableStream({ pull(c) { pulled++; if (pulled > 100) c.close(); else c.enqueue(new Uint8Array(1024)); } });
    const { c } = client([new Response(body, { status: 200 })]);
    const dest = path.join(tmp, 'zz-big.glb');
    await assert.rejects(c.downloadModel('https://x/zz', dest, 4096), e => e.kind === 'invalid');
    assert.ok(pulled < 20, `read ${pulled} chunks`);
    assert.ok(!fs.existsSync(dest) && !fs.existsSync(dest + '.part'));
});
```

- [ ] **Step 2: รันให้เห็นว่าตก**: `node --test tests/tripo-service.test.js` → `read 101 chunks`
- [ ] **Step 3: แก้ให้ผ่าน**: อ่าน `res.body` ด้วย `getReader()` นับไบต์รวม และเมื่อเกิน `maxBytes` ให้ `reader.cancel()` แล้ว throw `invalid` error ระหว่างอ่านถ้าเกิดปัญหาให้ throw `network` เหมือนเดิม ตรวจ `glTF` และเขียนผ่าน `.part` เหมือนเดิม
- [ ] **Step 4: รันให้ผ่าน**: `npm test` → ผ่านทั้งหมด รวมเทสต์ดาวน์โหลดเดิม
- [ ] **Step 5: ไม่ commit**

### Task 5: ลบสินค้าแล้วลบไฟล์โมเดลของสินค้านั้น (M7)

**Files:**
- Modify: `services/model3dRequests.js`, `routes/products.js` (DELETE `/:id` บรรทัด 494), `routes/admin.js` (DELETE `/products/:id` บรรทัด 603)
- Test: `tests/model-3d-requests.test.js`

**Interfaces:**
- Produces:
  - `modelFilesFor(productId) -> Promise<string[]>`: รายการ `model_url` ที่ไม่ซ้ำ จากคำขอของสินค้านั้น
  - `discardModels(productId, urls) -> Promise<void>`: เรียก `discardModel(productId, url, { fromRequest: true })` ทีละไฟล์ และจับ error ไว้ ไม่ให้การลบสินค้าล้ม
  - ทั้งสองฟังก์ชัน export ด้วย

- [ ] **Step 1: เขียนเทสต์ที่ตก**:

```js
test('M7: deleting a product (seller or admin) deletes its model files, but not one another product uses', async () => {
    // insert two zz products in store 1 (no orders/reviews); write files M1.glb, M2.glb under modelsDir
    // product X: published request with M1; product Y: published request with M2, and product 3 has model_3d_url = M2
    // seller DELETE /products/X → 200, M1 gone
    // admin DELETE /admin/products/Y (send the reason field the route expects) → 200, M2 still exists
});
```

- [ ] **Step 2: รันให้เห็นว่าตก**: M1 ยังอยู่
- [ ] **Step 3: แก้ให้ผ่าน**: ทั้งสอง route เรียก `const files = await model3d.modelFilesFor(id)` ก่อน `DELETE FROM products` แล้วเรียก `await model3d.discardModels(id, files)` หลังลบ
- [ ] **Step 4: รันให้ผ่าน**: `npm test` → ผ่านทั้งหมด
- [ ] **Step 5: ไม่ commit**

### Task 6: รับคำขอของสินค้าเดียวกันทีละรายการ (M8)

**Files:**
- Modify: `services/model3dRequests.js`
- Test: `tests/model-3d-requests.test.js`

**Interfaces:**
- Produces: `createRequest` ใช้ Set ภายในโปรเซสชื่อ `creating` คำขอที่สองระหว่างที่คำขอแรกยังทำงานได้ 409 `'สินค้านี้มีคำขอโมเดล 3 มิติที่ยังไม่เสร็จอยู่แล้ว'`

- [ ] **Step 1: เขียนเทสต์ที่ตก**:

```js
test('M8: two requests sent at the same moment make one request, the other gets 409', async () => {
    await reset();
    const [a, b] = await Promise.all([1, 2].map(() => api.call('POST', '/model3d/products/1/requests', { images: front }, 2)));
    assert.deepEqual([a.code, b.code].sort(), [201, 409]);
    assert.equal(await api.count('model_3d_requests'), 1);
});
```

- [ ] **Step 2: รันให้เห็นว่าตก**: ได้ `[201, 201]` และนับได้ 2 แถว ถ้าผ่านตั้งแต่ก่อนแก้ (SQLite เรียงคำสั่งต่อกันจนไม่เกิดการแทรก) ให้บันทึกเป็น Ruling คงเทสต์ไว้กันถอยหลัง และแก้ตาม Step 3 โดยไม่เพิ่มช่องทางเฉพาะเทสต์ในโค้ดที่ใช้งานจริง
- [ ] **Step 3: แก้ให้ผ่าน**: ตรวจ `creating.has(product.id)` ก่อนการตรวจคำขอที่เปิดอยู่ แล้ว `add` และ `delete` ใน `finally`
- [ ] **Step 4: รันให้ผ่าน**: `npm test` → ผ่านทั้งหมด
- [ ] **Step 5: ไม่ commit**

### Task 7: การ์ดผู้ดูแลแสดง `admin_note` และตรวจทั้งระบบ

**Files:**
- Modify: `public/js/admin-3d-models.js`
- Test: `/private/tmp/claude-501/s/202306392693/scratchpad/m3d-admin.js` (ชุดตรวจในเบราว์เซอร์ที่มีอยู่)

**Interfaces:**
- Consumes: `admin_note` จาก Task 1 และสถานะ ready พร้อมหมายเหตุจาก Task 3

- [ ] **Step 1: เขียนการตรวจที่ตก**: ใน `m3d-admin.js` สร้างแถว `zz-` สองแถวใน DB จริง
  - แถวแรกสถานะ `failed` มี `admin_note` = `'zz-admin-note-failed'`
  - แถวที่สองสถานะ `ready` มี `model_url` เป็น GLB ตัวอย่าง และ `admin_note` = `'สร้างใหม่ไม่สำเร็จ: zz ยังใช้โมเดลเดิมได้'`
  - ตรวจว่าการ์ดทั้งสองแสดงข้อความ `หมายเหตุสำหรับผู้ดูแล: <admin_note>`
  - ตรวจว่าการ์ด ready ยังมี model-viewer และปุ่มเผยแพร่
  - ตรวจว่าหน้าแก้ไขสินค้าฝั่งผู้ขายไม่มีข้อความ `zz-admin-note`
  - ลบแถวและไฟล์ `zz-` ทั้งหมดในตอนท้าย
- [ ] **Step 2: รันให้เห็นว่าตก**: `node m3d.js admin` → การตรวจ admin_note ตก
- [ ] **Step 3: แก้ให้ผ่าน**: ถ้ามี `r.admin_note` ให้เพิ่ม `m3aEl('p', 'm3a-note-text', 'หมายเหตุสำหรับผู้ดูแล: ' + r.admin_note)` ต่อจากกล่องสถานะ (เป็น text node อย่างเดียว)
- [ ] **Step 4: ตรวจทั้งระบบ**: แต่ละข้อมี Expected ดังนี้
  - `npm test`: ผ่านทั้งหมด
  - `node scripts/check-contrast.js`: "ผ่านทุกคู่"
  - `node m3d.js` (ทุกกลุ่ม): FAIL 0 รวมจอ 375/768/1440 ทั้งสามโหมด และ axe = 0
  - ชุดเดิม `anim`, `lo`, `fx`, `tt`: ผ่านเท่าเดิม และ `tab` ตกแค่ข้อเดิม "log: more rows… 14"
  - DB: ไม่มีแถว `zz` ค้าง, `admin_actions` เท่าก่อนเริ่ม, ยังเป็น 52 ตาราง, phpMyAdmin ตอบ 200
  - สแกนคีย์ใน diff: ไม่มีค่าคีย์จริง
- [ ] **Step 5: ไม่ commit**: รายงานผลให้ผู้ใช้ แล้วถามว่าจะให้ commit หรือไม่
