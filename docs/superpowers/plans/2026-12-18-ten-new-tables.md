# เพิ่ม 10 ตาราง (40 → 50) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** เพิ่มตาราง 10 ตาราง พร้อม 9 ฟีเจอร์ที่ใช้งานและโชว์ได้จริง บนเว็บตลาดใจ

**Architecture:**
- สร้างทั้ง 10 ตารางใน Task 1 ด้วย schema กับ migration ชุดเดียว
- แต่ละฟีเจอร์เพิ่ม endpoint ในไฟล์ route ที่เกี่ยวข้อง และแก้หน้า HTML/JS เดิม
- การแจ้งเตือนทุกแบบผ่าน `notify()` ใน `services/notificationService.js` การตั้งค่าการแจ้งเตือนและ push จึงต้องแก้ที่จุดนี้จุดเดียว

**Tech Stack:** Express, MariaDB 10.11 (Docker) / SQLite in-memory (test), vanilla JS, node:test, Playwright + axe, `web-push`

**Spec:** `docs/superpowers/specs/2026-12-18-ten-new-tables-design.md`

## Global Constraints
- ห้าม commit และห้าม push ขั้น "Commit" ใน template ถูกแทนด้วย "ไม่ commit"
- ใช้โทนเขียว ฟอนต์ Sarabun ใช้ class และ component เดิม ไม่เพิ่มสีใหม่
- ปุ่มสูงอย่างน้อย 44px focus ring มองเห็นได้ คอนทราสต์อย่างน้อย 4.5:1 heading ไม่ข้ามระดับ ใช้ semantic HTML การ์ดใช้แบบ stretched-link
- axe ต้องได้ 0 ที่ 375, 768 และ 1440px ในโหมดตัวอักษรใหญ่มากและโหมดคอนทราสต์สูง หน้าจอต้องไม่ล้น
- ห้ามแต่งข้อมูลตัวอย่าง ตัวเลข หรือรีวิว ตัวเลขทุกตัวต้องนับจากตารางจริง
- ห้ามเปิดเสียงอัตโนมัติ push ต้องให้ผู้ใช้กดเปิดเอง
- ห้ามแก้ logic ของการสั่งซื้อและการชำระเงิน
- migration ใช้ `CREATE TABLE IF NOT EXISTS` เท่านั้น ห้าม stored procedure และห้ามมี `;` ในคอมเมนต์ของ schema.sql
- ต้องแก้ทั้ง `db/schema.sql` และ `db/schema.sqlite.sql`
- ตารางใหม่ใช้ PK ชื่อ `<name>_id` FK ชี้ไปที่ `id` ของตารางเดิม และใช้ `ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`
- ทดสอบกับฐานข้อมูลจริงด้วยบัญชี `zz-…@example.invalid` เท่านั้น และลบทิ้งหลังทดสอบ
- ห้ามพิมพ์ค่าใน `.env` หรือค่าลับใดๆ ออกมา
- ข้อความ error ใช้ภาษาไทยตามแบบ `readText` ใน `routes/questions.js`
- ทุกข้อความที่ผู้ใช้กรอกต้องแสดงผ่าน `textContent` หรือฟังก์ชัน escape ที่มีอยู่แล้ว (`TJFormat.esc`, `escapeAdminText`)

## Review Focus
1. ถ้า `link_url` ของประกาศหน้าแรกเป็น `javascript:alert(1)` ระบบต้องตอบ 400 (Task 10 test)
2. ถ้าแท็กหรือประกาศร้านมีข้อความ `<img src=x onerror=…>` หน้าเว็บต้องแสดงเป็นตัวอักษรธรรมดา และโค้ดต้องไม่ทำงาน (Task 11 Playwright: `window.__xss` ต้องยังเป็น undefined)
3. ผู้ใช้ปิดการแจ้งเตือนหมวด orders แล้ว แต่ยังต้องได้แจ้งเตือนประเภท `store_approved` และ `password_reset` (Task 7 test)
4. ถ้าส่ง push แล้วได้ 410 ระบบต้องลบ subscription นั้น และการสั่งซื้อต้องยังสำเร็จ (Task 8 test ใช้ sender จำลอง)
5. ห้ามโหวตรีวิวของตัวเอง และห้ามโหวตรีวิวที่ status ไม่ใช่ `approved` (Task 4 test)

---

### Task 1: สร้าง 10 ตาราง

**Files:**
- Create: `db/migrations/20261218_ten_new_tables.sql`, `db/migrations/20261218_ten_new_tables_rollback.sql`
- Modify: `db/schema.sql`, `db/schema.sqlite.sql` (ต่อท้ายตาราง `product_questions`)
- Modify: `routes/auth.js:514` (ปิดบัญชี), `routes/admin.js:397` (ลบผู้ใช้), `routes/admin.js` และ `routes/products.js` (ลบสินค้าและรีวิว)
- Modify: `README.md` (ตาราง migration และจำนวนตาราง 50), `db/migrations/20261019_align_32_tables.md` (รายการตารางที่ไม่อยู่ในเล่มมี 18 ตาราง และยอดรวม 50)
- Create test: `tests/ten-tables-api.test.js`

**Interfaces:**
- Produces ตารางและคอลัมน์ต่อไปนี้ (Task อื่นใช้ชื่อตามนี้)
  - `support_goal_updates`: `update_id`, `store_id` → stores CASCADE, `goal_id` → support_goals.goal_id SET NULL (NULL ได้), `message VARCHAR(300) NOT NULL`, `created_at DATETIME DEFAULT CURRENT_TIMESTAMP`
  - `store_announcements`: `announcement_id`, `store_id` → stores CASCADE, `title VARCHAR(100) NOT NULL`, `body VARCHAR(500) NOT NULL`, `created_at`
  - `review_votes`: `vote_id`, `review_id` → reviews CASCADE, `user_id` → users CASCADE, `created_at`, UNIQUE(`review_id`, `user_id`)
  - `product_tags`: `tag_id`, `name VARCHAR(30) NOT NULL UNIQUE`, `created_at`
  - `product_tag_map`: `product_id` → products CASCADE, `tag_id` → product_tags CASCADE, PRIMARY KEY(`product_id`, `tag_id`)
  - `accessibility_feedback`: `feedback_id`, `user_id` NULL → users SET NULL, `category ENUM('visual','hearing','motor','cognitive','other')`, `page_url VARCHAR(255)`, `description VARCHAR(1000) NOT NULL`, `status ENUM('new','in_progress','resolved') DEFAULT 'new'`, `created_at`, `updated_at`
  - `notification_preferences`: `pref_id`, `user_id` → users CASCADE, `category ENUM('orders','messages','stores','reviews')`, `in_app TINYINT(1) NOT NULL DEFAULT 1`, `push TINYINT(1) NOT NULL DEFAULT 1`, UNIQUE(`user_id`, `category`)
  - `push_subscriptions`: `subscription_id`, `user_id` → users CASCADE, `endpoint VARCHAR(500) NOT NULL UNIQUE`, `p256dh VARCHAR(255) NOT NULL`, `auth VARCHAR(100) NOT NULL`, `user_agent VARCHAR(255) NULL`, `created_at`
  - `faqs`: `faq_id`, `category VARCHAR(50) NOT NULL`, `question VARCHAR(200) NOT NULL`, `answer TEXT NOT NULL`, `sort_order INT NOT NULL DEFAULT 0`, `is_published TINYINT(1) NOT NULL DEFAULT 1`, `created_at`, `updated_at`
  - `site_announcements`: `announcement_id`, `message VARCHAR(200) NOT NULL`, `link_url VARCHAR(255) NULL`, `starts_on DATE NOT NULL`, `ends_on DATE NULL`, `is_active TINYINT(1) NOT NULL DEFAULT 1`, `created_by` NULL → users SET NULL, `created_at`
  - SQLite ใช้ TEXT แทน ENUM พร้อม CHECK และ INTEGER แทน TINYINT

- [ ] **Step 1:** เขียน test `ten new tables exist and personal rows go with the account` ใน `tests/ten-tables-api.test.js`
  - query `sqlite_master` ต้องได้ครบ 10 ชื่อ
  - insert `review_votes`, `notification_preferences`, `push_subscriptions` และ `accessibility_feedback` ของ user 5 แล้วเรียก `call('DELETE','/auth/account',…,5)` ตามรูปแบบ test เดิมใน new-tables-api.test.js
  - หลังลบ ตาราง 3 ตารางแรกต้องไม่มีแถวของ user 5 และ `accessibility_feedback.user_id` ต้องเป็น NULL
- [ ] **Step 2:** `node --test tests/ten-tables-api.test.js` ต้อง FAIL เพราะยังไม่มีตาราง
- [ ] **Step 3:** เพิ่มตารางใน schema ทั้งสองไฟล์ เพิ่ม migration และ rollback (rollback ใช้ DROP TABLE IF EXISTS เรียงลูกก่อนแม่) จากนั้นเพิ่มการลบหรือการตั้งค่า NULL ใน 2 จุดที่ลบบัญชี ลบ `review_votes` เมื่อแอดมินลบรีวิว และลบ `product_tag_map` เมื่อลบสินค้า ทั้งนี้ถ้าโค้ดเดิมลบตารางลูกเองอยู่แล้ว ให้เพิ่มตามแบบเดิม
- [ ] **Step 4:** `npm test` ต้องผ่านทั้งหมด
- [ ] **Step 5:** `docker compose restart app` แล้วรอจนเห็น "Connected" ใน log จากนั้นนับตารางใน `information_schema.tables` ต้องได้ 50 และตารางใหม่ต้องว่างทุกตาราง
- [ ] **Step 6:** ไม่ commit

### Task 2: ความคืบหน้าเป้าหมาย

**Files:** `routes/stores.js`, `public/seller-dashboard.html` + `public/js/seller.js` (view `goal`), `public/js/store-detail.js`, test

**Interfaces:**
- Produces API
  - `POST /api/stores/my-store/goal-updates { message }` ใช้ได้เฉพาะ seller ที่ร้านได้รับอนุมัติ และร้านต้องมี `support_goal_title` กับ `support_goal_target > 0`
    - ระบบตั้ง `goal_id` เป็น MAX(goal_id) ของ support_goals ของร้าน หรือ NULL ถ้าไม่มี
    - ส่งกลับ 201 พร้อม `{ data: { update_id, message, created_at } }`
  - `DELETE /api/stores/my-store/goal-updates/:id` ลบได้เฉพาะของร้านตัวเอง
  - `GET /api/stores/:id` เพิ่ม `goal_updates`: ล่าสุด 10 รายการ `[ { update_id, message, created_at } ]`

- [ ] **Step 1:** เขียน test `goal updates: only the owner of a store with a goal posts them`
  - ร้าน 1 ยังไม่มีเป้าหมาย: โพสต์ได้ 400 ข้อความ "ตั้งเป้าหมายก่อน"
  - หลัง UPDATE stores ให้มีเป้าหมาย: โพสต์ได้ 201
  - ข้อความว่าง หรือยาว 301 ตัว ได้ 400
  - ผู้ซื้อ (4) ได้ 403
  - seller ร้านที่ยังไม่อนุมัติ (6) ได้ 403
  - GET /stores/1 ต้องมี update ที่โพสต์
  - seller 3 ลบ update ของร้าน 1 ได้ 404
- [ ] **Step 2:** รัน test ต้อง FAIL (404 route)
- [ ] **Step 3:** เขียน route ใช้ `readText` เหมือน questions.js
  - UI view `goal`: textarea พร้อม label และตัวนับตัวอักษร ปุ่ม "โพสต์ความคืบหน้า" รายการอัปเดตพร้อมปุ่มลบที่มี aria-label ระบุอัปเดตนั้น ถ้ายังไม่มีเป้าหมายให้แสดงข้อความพร้อมลิงก์ไปตั้งเป้าหมาย
  - หน้าร้าน: `<h3>ความคืบหน้า</h3>` และรายการ `<ol>` ใต้เป้าหมาย ถ้าไม่มีอัปเดตให้ซ่อนส่วนนี้
- [ ] **Step 4:** `npm test` ต้องผ่าน
- [ ] **Step 5:** ไม่ commit

### Task 3: ประกาศจากร้าน

**Files:** `routes/stores.js`, `services/notificationService.js` (เพิ่ม type เท่านั้น), `public/seller-dashboard.html` + `public/js/seller.js` (view `followers`), `public/js/store-detail.js`, test

**Interfaces:**
- Produces API
  - `POST /api/stores/my-store/announcements { title, body }` title ยาว 3–100 ตัว body ยาว 5–500 ตัว ส่งกลับ 201
    - หลังบันทึก เรียก `notify(followerId, { type: 'store_announcement', title: 'ประกาศจาก <store_name>', message: title, link: '/store-detail.html?id=<id>' })` ให้ผู้ติดตามทุกคนในตาราง follows
  - `DELETE /api/stores/my-store/announcements/:id`
  - `GET /api/stores/:id` เพิ่ม `announcements`: ล่าสุด 3 รายการ `[ { announcement_id, title, body, created_at } ]`
  - `GET /api/stores/my-store/announcements` ส่งทุกรายการของร้านตัวเองให้แดชบอร์ด

- [ ] **Step 1:** เขียน test `store announcements reach followers`
  - user 4 follow ร้าน 1 (insert follows)
  - seller 2 โพสต์ได้ 201 และ user 4 ต้องมีแจ้งเตือน `store_announcement` 1 รายการ แต่ user 5 ต้องไม่มี
  - title ยาว 2 ตัว ได้ 400
  - ผู้ซื้อโพสต์ได้ 403
  - GET /stores/1 ต้องได้ประกาศไม่เกิน 3 รายการ เรียงจากใหม่ไปเก่า
  - ลบประกาศของร้านอื่นได้ 404
- [ ] **Step 2:** รัน test ต้อง FAIL
- [ ] **Step 3:** implement
  - หน้าร้าน: ส่วน "ประกาศจากร้าน" ใช้ `<article>` ต่อประกาศ
  - แดชบอร์ด view `followers`: ฟอร์มโพสต์ประกาศพร้อมรายการประกาศ และบอกจำนวนผู้ติดตามที่จะได้รับแจ้งเตือน ตัวเลขมาจาก API เดิม
- [ ] **Step 4:** `npm test` ต้องผ่าน
- [ ] **Step 5:** ไม่ commit

### Task 4: โหวตรีวิวที่มีประโยชน์

**Files:** `routes/reviews.js`, `routes/products.js:287-316`, `public/js/product-detail.js`, test

**Interfaces:**
- Produces
  - `POST /api/reviews/:id/helpful` (ต้องเข้าสู่ระบบ) ทำงานแบบสลับ กดครั้งแรกเป็นโหวต กดอีกครั้งเป็นยกเลิก ส่งกลับ `{ success, voted: boolean, helpful_count: number }`
  - `GET /api/products/:id` ให้รีวิวแต่ละรายการมี `helpful_count` และ `voted_by_me` (หา viewer ด้วย `optionalUserId`)

- [ ] **Step 1:** เขียน test `review votes: one per member, not on your own review`
  - insert รีวิวที่ approved ของ buyer 4 บนสินค้า 1 และรีวิวที่ status `pending` 1 รายการ
  - user 5 โหวตได้ `voted:true` และ `helpful_count` เป็น 1 โหวตซ้ำได้ `voted:false` และ `helpful_count` เป็น 0
  - ถ้ายิงพร้อมกัน 2 ครั้ง (Promise.all) จำนวนต้องเป็น 0 หรือ 1 ห้ามเป็น 2
  - user 4 โหวตรีวิวของตัวเองได้ 403
  - โหวตรีวิว pending ได้ 404
  - คนที่ไม่ได้เข้าสู่ระบบได้ 401
  - GET /products/1 ของ user 5 ต้องมี `voted_by_me` ถูกต้อง
- [ ] **Step 2:** รัน test ต้อง FAIL
- [ ] **Step 3:** implement โดยใช้ UNIQUE ใน DB กันการโหวตซ้ำ
  - UI: ปุ่ม "มีประโยชน์ (n)" ใช้ `aria-pressed` ตาม `voted_by_me`
  - ผลการกดประกาศผ่าน live region ที่หน้าสินค้ามีอยู่แล้ว
  - ถ้าไม่ได้เข้าสู่ระบบ กดแล้วพาไปหน้า login ด้วย `?redirect=` ตามแบบปุ่มเดิมในหน้าเดียวกัน
- [ ] **Step 4:** `npm test` ต้องผ่าน
- [ ] **Step 5:** ไม่ commit

### Task 5: แท็กสินค้า

**Files:** Create `services/productTags.js`; Modify `routes/products.js` (POST 343, PUT 403, GET / 122, GET /:id 239), `public/product-add.html` + `public/js/product-add.js`, `public/js/product-detail.js`, `public/js/products.js`, test

**Interfaces:**
- Produces
  - `cleanTags(input: string[] | string) -> string[]`
    - รับ array หรือ string ที่คั่นด้วย comma
    - trim ช่องว่าง และรวมช่องว่างซ้อนเป็นช่องเดียว
    - ตัดแท็กว่างและแท็กซ้ำ (ไม่สนตัวพิมพ์เล็กใหญ่)
    - ถ้ามีแท็กยาวเกิน 30 ตัว หรือมีเกิน 5 แท็ก ให้ throw error ที่มี status 400
  - `setProductTags(productId: number, names: string[]) -> Promise<void>` ใช้ insert-or-get ใน product_tags แล้วแทนที่แถวใน product_tag_map ทั้งหมด
  - `getProductTags(productId) -> Promise<string[]>`
  - POST และ PUT สินค้ารับ `tags` ได้ (ไม่บังคับ) ถ้าใน PUT ไม่ส่ง `tags` มา ให้คงแท็กเดิมไว้
  - GET /:id ส่ง `tags: string[]` และ GET / รับ `?tag=<name>` เพื่อกรอง

- [ ] **Step 1:** เขียน test `product tags: cleaned, at most 5, filter by tag`
  - `cleanTags(' ทำมือ , ทำมือ,ผ้าฝ้าย ')` ต้องได้ `['ทำมือ','ผ้าฝ้าย']`
  - ส่ง 6 แท็ก ต้อง throw
  - seller 2 PUT สินค้า 1 ด้วย `tags:['ทำมือ']` แล้ว GET /products?tag=ทำมือ ต้องได้สินค้า 1 อย่างเดียว
  - PUT โดยไม่ส่ง tags แท็กเดิมต้องยังอยู่
  - seller 3 แก้แท็กของสินค้า 1 ไม่ได้ (ต้องเป็นผลเดียวกับการแก้สินค้าเดิม)
- [ ] **Step 2:** รัน test ต้อง FAIL
- [ ] **Step 3:** implement
  - หน้าเพิ่มสินค้า: ช่อง "แท็ก (ไม่บังคับ สูงสุด 5 คั่นด้วย ,)" มี hint และใช้ FormErrors
  - หน้าสินค้า: รายการแท็กเป็นลิงก์ `/products.html?tag=` เข้ารหัสด้วย `encodeURIComponent`
  - หน้าสินค้าทั้งหมด: อ่าน `tag` จาก URL ส่งต่อไปที่ API แสดงชิป "แท็ก: … ✕ ล้าง" และประกาศจำนวนผลลัพธ์ผ่าน live region เดิม
- [ ] **Step 4:** `npm test` ต้องผ่าน
- [ ] **Step 5:** ไม่ commit

### Task 6: แจ้งปัญหาการเข้าถึง

**Files:** Create `routes/accessibilityFeedback.js` (mount `/api/accessibility-feedback` ใน server.js และ tests/helpers/api.js); Modify `public/js/accessibility.js` (ปุ่มท้ายเมนู + `<dialog>`), `public/admin-complaints.html` + JS ของหน้านั้น, test

**Interfaces:**
- Produces API
  - `POST /api/accessibility-feedback { category, description, page_url }` ส่งได้ทั้งคนที่เข้าสู่ระบบและไม่เข้าสู่ระบบ (ใช้ `optionalUserId`)
    - description ยาว 10–1000 ตัว
    - page_url ต้องขึ้นต้นด้วย `/` และยาวไม่เกิน 255 ตัว ถ้าไม่ตรงให้บันทึกเป็น `/`
    - จำกัด 5 ครั้งต่อ IP ใน 10 นาที เก็บในหน่วยความจำ (`Map`) ถ้าเกินตอบ 429
  - `GET /api/accessibility-feedback` สำหรับ admin เท่านั้น ส่งล่าสุด 200 รายการ
  - `PUT /api/accessibility-feedback/:id { status }` สำหรับ admin เท่านั้น และบันทึกด้วย `logAdmin`
  - ฟังก์ชันสำหรับ test: `resetLimits()` ส่งออกจาก route module

- [ ] **Step 1:** เขียน test `accessibility feedback: anyone reports, admins follow up`
  - ไม่เข้าสู่ระบบส่งได้ 201 และ user_id เป็น NULL
  - category `x` ได้ 400
  - ส่งครั้งที่ 6 ได้ 429
  - buyer GET ได้ 403
  - admin PUT status `resolved` ได้ 200 และ admin_actions เพิ่ม 1 แถว
- [ ] **Step 2:** รัน test ต้อง FAIL
- [ ] **Step 3:** implement
  - เมนูช่วยการเข้าถึง: ปุ่ม "แจ้งปัญหาการเข้าถึง" เปิด `<dialog>` ที่มี fieldset radio 5 ประเภท และ textarea ที่มี label
    - กด Esc แล้วปิดได้ และ focus กลับไปที่ปุ่มเดิม
    - ใช้ `API` ใน `public/js/api.js` ซึ่งได้ข้อความ error ภาษาไทยแล้ว
  - หน้าแอดมิน: เพิ่ม section "ปัญหาการเข้าถึงที่ผู้ใช้แจ้ง" เป็นตารางที่มี scope และ select เปลี่ยนสถานะ
- [ ] **Step 4:** `npm test` ต้องผ่าน
- [ ] **Step 5:** ไม่ commit

### Task 7: ตั้งค่าการแจ้งเตือน

**Files:** `services/notificationService.js`, `routes/notifications.js`, `public/profile.html` + `public/js/profile.js`, `public/seller-dashboard.html` + `public/js/seller.js` (view `settings`), test

**Interfaces:**
- Produces
  - `PREF_CATEGORIES = { orders: ['order_new','order_status','order','tip'], messages: ['chat'], stores: ['store_announcement','new_product'], reviews: ['review','question'] }`
  - `categoryOf(type) -> string | null` ประเภทที่ไม่อยู่ใน map จะได้ null และปิดไม่ได้
  - `getPreferences(userId) -> Promise<{ [category]: { in_app: boolean, push: boolean } }>` ถ้าไม่มีแถวให้ถือเป็น true
  - `notify()` ไม่ insert ถ้า in_app ของหมวดเป็น false และ `notifyChat()` ทำแบบเดียวกันด้วยหมวด messages
  - API: `GET /api/notifications/preferences` และ `PUT /api/notifications/preferences { category, in_app, push }` (upsert)

- [ ] **Step 1:** เขียน test `notification preferences: categories switch off, account notices never do`
  - user 4 PUT `orders` in_app false แล้วเรียก `notify(4,{type:'order_status'})` ต้องไม่มีแถวเพิ่ม
  - `notify(4,{type:'store_approved'})` และ `notify(4,{type:'password_reset'})` ต้องมีแถวเพิ่ม
  - PUT category `x` ได้ 400
  - GET ต้องได้ 4 หมวด
- [ ] **Step 2:** รัน test ต้อง FAIL
- [ ] **Step 3:** implement
  - UI: fieldset ละหมวด มี checkbox "ในเว็บ" และ "บนเครื่องนี้ (push)" บันทึกทันทีที่เปลี่ยน แล้วแจ้งผลใน status region
  - ช่อง push แสดงเฉพาะเมื่อ Task 8 มีกุญแจพร้อม ถ้ายังไม่มีให้ซ่อน
- [ ] **Step 4:** `npm test` ต้องผ่าน
- [ ] **Step 5:** ไม่ commit

### Task 8: แจ้งเตือนแบบ push

**Files:** `package.json` (`web-push`), Create `services/pushService.js` + `public/sw.js`, Modify `services/notificationService.js`, `routes/notifications.js`, `public/js/seller.js` + view `settings`, `.env` + `.env.example` (`VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`), `README.md`, test

**Interfaces:**
- Consumes: `getPreferences`, `categoryOf` (Task 7)
- Produces
  - `pushEnabled() -> boolean` คืนค่า true เมื่อมีกุญแจครบ
  - `sendPush(userId, { title, body, url }) -> Promise<number>` คืนจำนวนที่ส่งสำเร็จ ถ้าได้ 404 หรือ 410 ให้ลบ subscription นั้น ห้าม throw ทุกกรณี
  - `setSender(fn)` ใช้แทน `webpush.sendNotification` ใน test
  - `notify()` เรียก `sendPush` (ไม่ต้องรอผล) เมื่อ `categoryOf(type) === 'orders'` และ push ของหมวดนั้นเป็น true
  - API
    - `GET /api/notifications/push/key` คืน `{ enabled, publicKey }`
    - `POST /api/notifications/push/subscribe { endpoint, keys:{p256dh,auth} }` ถ้า endpoint มีอยู่แล้วให้ย้ายไปเป็นของ user ปัจจุบัน
    - `DELETE /api/notifications/push/subscribe { endpoint }`
    - endpoint ต้องเป็น `https://` และยาวไม่เกิน 500 ตัว
  - `/sw.js` จัดการ `push` ด้วย showNotification (title, body, icon `/images/` เดิม, data.url) และ `notificationclick` เปิด data.url เฉพาะ path ในเว็บเดียวกัน

- [ ] **Step 1:** เขียน test `push: saved per device, gone when the browser says so, never breaks an order`
  - user 2 subscribe 2 ครั้งด้วย endpoint เดียวกัน ต้องมี 1 แถว
  - endpoint `http://x` ได้ 400
  - เรียก `setSender` ให้ throw `{statusCode:410}` แล้ว `notify(2,{type:'order_new'})` ไม่ throw และแถวถูกลบ
  - ตั้ง push ของหมวด orders เป็น false แล้ว sender จำลองต้องไม่ถูกเรียก
  - `buy([[1,1]])` ยังได้ 201 ในขณะที่ sender throw
- [ ] **Step 2:** รัน test ต้อง FAIL
- [ ] **Step 3:** ติดตั้งและตั้งค่า
  - `npm install web-push` บน Mac
  - สร้าง VAPID keys ด้วยสคริปต์ node ที่เขียนต่อท้าย `.env` โดยไม่พิมพ์ค่าออกมา
  - `VAPID_SUBJECT=mailto:admin@example.invalid` ห้ามใส่อีเมลจริงของผู้ใช้
  - `.env.example` ใส่ชื่อตัวแปรเท่านั้น ไม่ใส่ค่า
  - implement service, route, sw.js และ UI
    - UI ในแดชบอร์ด view `settings` มีปุ่ม "เปิดแจ้งเตือนบนเครื่องนี้" ซึ่งเรียก `Notification.requestPermission()` หลังผู้ใช้กดเท่านั้น
    - ถ้า subscribe แล้ว ปุ่มเป็น "ปิดแจ้งเตือนบนเครื่องนี้"
    - ถ้าถูกปฏิเสธ ให้อธิบายวิธีเปิดในการตั้งค่าเบราว์เซอร์
- [ ] **Step 4:** `npm test` ต้องผ่าน จากนั้นรัน `docker compose build app && docker compose up -d app` ต้องเห็นแอปกลับมาทำงานตามปกติ และ `GET /api/notifications/push/key` ต้องได้ `enabled:true`
- [ ] **Step 5:** ไม่ commit

### Task 9: คำถามที่พบบ่อย

**Files:** Create `routes/content.js` (mount `/api/content` ใน server.js และ helper), `public/help.html` + `public/js/help.js`, `public/admin-content.html` + `public/js/admin-content.js`; Modify footer ของทุกหน้า (เพิ่ม "ช่วยเหลือ" ในบรรทัดเดียวกับลิงก์ไปหน้าการเข้าถึง), sidebar ของทุกหน้าแอดมิน (เพิ่ม "เนื้อหาเว็บไซต์"), test

**Interfaces:**
- Produces API
  - `GET /api/content/faqs` สำหรับทุกคน คืนเฉพาะรายการที่เผยแพร่ เรียงตาม category แล้วตาม sort_order
  - `GET /api/content/faqs?all=1` สำหรับ admin เท่านั้น
  - `POST`, `PUT /:id`, `DELETE /:id` บน `/api/content/faqs` สำหรับ admin เท่านั้น
    - question ยาว 5–200 ตัว answer ยาว 5–3000 ตัว category ยาว 1–50 ตัว
    - ทุกครั้งบันทึกด้วย `logAdmin`

- [ ] **Step 1:** เขียน test `faqs: admins write, everyone reads published ones`
  - admin POST ได้ 201
  - buyer POST ได้ 403
  - ข้อที่ `is_published:false` ต้องไม่อยู่ใน GET สาธารณะ แต่ต้องอยู่ใน `?all=1` ของ admin
  - question ยาว 4 ตัว ได้ 400
- [ ] **Step 2:** รัน test ต้อง FAIL
- [ ] **Step 3:** implement
  - help.html ใช้โครงหน้าเดียวกับ accessibility.html มี h1 "ช่วยเหลือ" แต่ละหมวดเป็น h2 และแต่ละคำถามเป็น `<details>`
  - ถ้าไม่มีคำถามแสดง "ยังไม่มีคำถาม" พร้อมลิงก์ไปหน้าแจ้งเรื่องร้องเรียน
  - admin-content.html ใช้โครงหน้าแอดมินเดิม มีฟอร์มกับตาราง
- [ ] **Step 4:** `npm test` ต้องผ่าน และ `tests/accessible-pages.test.js` ต้องผ่าน (ตรวจลิงก์ของทุกหน้า)
- [ ] **Step 5:** ไม่ commit

### Task 10: ประกาศหน้าแรก

**Files:** `routes/content.js`, `public/admin-content.html` + `admin-content.js`, `public/index.html` + `public/js/main.js` (หรือ home script เดิม), test

**Interfaces:**
- Produces API
  - `GET /api/content/announcement` สำหรับทุกคน คืนประกาศล่าสุดที่ `is_active=1` และวันนี้อยู่ระหว่าง `starts_on` ถึง `ends_on` (ถ้า ends_on เป็น NULL ถือว่าไม่มีวันสิ้นสุด) หรือคืน `data:null`
  - `GET /api/content/announcements` และ `POST`, `PUT /:id`, `DELETE /:id` สำหรับ admin เท่านั้น
    - message ยาว 5–200 ตัว
    - `link_url` ต้องตรงกับ `/^(\/(?!\/)|https:\/\/)/` และยาวไม่เกิน 255 ตัว หรือว่าง
    - `ends_on` ต้องไม่ก่อน `starts_on`

- [ ] **Step 1:** เขียน test `site announcement: only safe links, only while it runs`
  - `link_url:'javascript:alert(1)'` ได้ 400
  - `//evil.example` ได้ 400
  - `/campaigns.html` ได้ 201
  - ประกาศที่ `starts_on` เป็นพรุ่งนี้ต้องไม่ถูกส่งออกมา
  - ประกาศที่ `is_active=0` ต้องไม่ถูกส่งออกมา
  - buyer POST ได้ 403
- [ ] **Step 2:** รัน test ต้อง FAIL
- [ ] **Step 3:** implement
  - หน้าแรก: แถบ `<section role="region" aria-label="ประกาศจากตลาดใจ">` ต่อจาก header มีปุ่ม "ปิดประกาศ" ซึ่งเก็บ id ไว้ใน sessionStorage
  - ข้อความตั้งด้วย textContent ส่วนลิงก์สร้างด้วย `createElement('a')`
  - แถบนี้ไม่มี animation อัตโนมัติ
- [ ] **Step 4:** `npm test` ต้องผ่าน
- [ ] **Step 5:** ไม่ commit

### Task 11: ตรวจรวม

- [ ] ถ่าย snapshot ฐานข้อมูลก่อน Task 1 (`snap.sh`) และหลัง Task 10 ข้อมูลเดิมต้องเท่าเดิม และตารางใหม่ทั้ง 10 ตารางต้องว่าง
- [ ] เขียน `scratchpad/tt.js` (Playwright บน :3000 ใช้บัญชี zz-) ให้ไล่ผ่านทุกฟีเจอร์ ที่ 375/768/1440 × ปกติ/XL/HC
  - axe ต้องได้ 0, ไม่ล้นจอ, ปุ่มสูงอย่างน้อย 44px
  - dialog ใช้คีย์บอร์ดได้
  - แท็กและประกาศร้านที่มีข้อความ XSS ต้องไม่ทำงาน (`window.__xss === undefined`)
  - ตัวเลขโหวตตรงกับ DB
  - push: subscribe ด้วย Chrome จริง (อนุญาต notifications ใน context) และ `push_subscriptions` ต้องมี 1 แถว
- [ ] รัน `npm test`, `node scripts/check-contrast.js` และชุด fx/acc/acc5/tab/anim/lo ทุกชุดต้องผ่านเท่าเดิม
- [ ] ตรวจว่าบัญชี zz- เหลือ 0 และ private-uploads ไม่เปลี่ยน
- [ ] ดูภาพหน้าจอจริงของทุกส่วนใหม่
