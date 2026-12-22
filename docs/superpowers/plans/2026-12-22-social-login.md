# เข้าสู่ระบบด้วย Google / Facebook / LINE — แผนการลงมือทำ

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** ปุ่มเข้าสู่ระบบด้วย Google, Facebook และ LINE (เริ่มด้วยโหมดจำลอง) การจัดการบัญชีที่เชื่อมไว้ในโปรไฟล์ และการเปลี่ยนบัญชีผู้ซื้อเป็นผู้ขาย

**Architecture:** `services/socialLogin.js` ถือค่าตั้งของแต่ละเจ้า state, ตั๋ว และการอ่านโปรไฟล์ (ใช้ `fetch` ของ Node)
`routes/socialAuth.js` ผูกที่ `/api/auth/social` และจบด้วย `sendLoginSuccess` เดิม จึงได้ JWT แบบเดิม
ผลจาก callback ส่งกลับหน้าเว็บเป็นรหัสใช้ครั้งเดียวใน URL fragment
การเปิดร้านจากบัญชีผู้ซื้อใช้ฟังก์ชันสร้างร้านที่แยกออกมาจาก `/register`

**Tech Stack:** Express 4, MariaDB 10.11 (Docker) / SQLite ในหน่วยความจำสำหรับทดสอบ, vanilla JS, `node --test`, Playwright (ชุดตรวจใน scratchpad)

**Spec:** `docs/superpowers/specs/2026-12-22-social-login-design.md`

## Global Constraints
- ห้าม commit และห้าม push (กฎของผู้ใช้) งานอยู่ใน working tree บน `main` ข้ามขั้น commit ทั้งหมด
- ไม่เพิ่มแพ็กเกจ npm
- โทนเขียว ฟอนต์ Sarabun ใช้ class เดิม ไม่เพิ่มสีใหม่ ปุ่มสูง ≥ 44px focus ring สีเหลืองเดิม contrast ≥ 4.5:1
- ข้อความปุ่มต้องเป็นคำเต็ม เช่น "เข้าสู่ระบบด้วย LINE" และในโหมดจำลองต่อท้ายด้วย " (จำลอง)"
- หน้าจำลองห้ามมีหน้าตาเหมือนหน้าเข้าสู่ระบบของ Google, Facebook หรือ LINE
- ไม่ใช้ stored procedure, ไม่มี ';' ในคอมเมนต์ของ `schema.sql`, migration ใช้ได้กับ MariaDB 10.4
- ห้ามพิมพ์ค่าลับ (client secret, token, state, รหัสใช้ครั้งเดียว) ลง log
- บัญชีทดสอบบนฐานข้อมูลจริงใช้ `zz-…@example.invalid` เท่านั้น และลบทิ้งหลังทดสอบ
- การเปลี่ยนฐานข้อมูลต้องไปถึง Docker MariaDB และเห็นใน phpMyAdmin (localhost:8080)
- ถือว่าอีเมลยืนยันแล้วเฉพาะ Google ที่ส่ง `email_verified: true` ส่วน Facebook, LINE และโหมดจำลองเป็น `false` เสมอ
- โหมดจำลองไม่เขียนอีเมลลง `users.email`
- บัญชีแอดมินเชื่อมบัญชีภายนอกไม่ได้
- อายุ: state 10 นาที, รหัสผลลัพธ์ 2 นาที, ตั๋วสมัคร 10 นาที, ตั๋วเชื่อมบัญชี 2 นาที ทุกตัวใช้ได้ครั้งเดียว

## Review Focus
1. ผู้ใช้กด "ยกเลิก" ที่หน้าผู้ให้บริการ หรือหน้าจำลอง (callback มี `error`) → กลับหน้าเข้าสู่ระบบพร้อมข้อความสุภาพ "ยกเลิกการเข้าสู่ระบบด้วย Google แล้ว" ไม่ใช่หน้า JSON หรือ 500 — ทดสอบใน Task 4
2. รีเฟรชหน้า login หลังเข้าสู่ระบบสำเร็จ (fragment เดิม) → รหัสใช้ไปแล้ว ต้องไม่ขึ้นข้อผิดพลาดน่ากลัว และ fragment ต้องถูกลบตั้งแต่ครั้งแรก — ทดสอบใน Task 7 (Playwright)
3. ผู้ขายที่ร้านยังรออนุมัติกดเข้าด้วย Google ที่เชื่อมไว้ → ได้ข้อความรออนุมัติเดิม (403) ไม่ได้ token — ทดสอบใน Task 4
4. ผู้ใช้ที่ไม่มีอีเมลขอรีเซ็ตรหัสผ่านด้วยอีเมลว่าง หรือมีบัญชีอื่นที่อีเมลเป็น NULL → ห้ามจับคู่ `WHERE email = ?` กับ NULL หรือค่าว่าง — ทดสอบใน Task 2
5. ผู้ซื้อที่มีคำขอเปิดร้านรอตรวจอยู่ กดเข้าสู่ระบบด้วยรหัสผ่านหรือ Google → ยังเข้าได้ในฐานะผู้ซื้อ ไม่ถูกกันเหมือนผู้ขาย pending — ทดสอบใน Task 6

---

### Task 1: ตาราง `user_social_accounts` และให้ email / password_hash เป็น NULL ได้

**Files:**
- Modify: `db/schema.sql`, `db/schema.sqlite.sql`, `config/database.js`
- Create: `db/migrations/20261222_social_login.sql`, `db/migrations/20261222_social_login_rollback.sql`
- Test: `tests/social-login.test.js` (สร้างไฟล์)

**Interfaces:**
- Produces: ตาราง `user_social_accounts(id, user_id, provider ENUM('google','facebook','line'), provider_user_id VARCHAR(191), email VARCHAR(191) NULL, email_verified BOOLEAN NOT NULL DEFAULT FALSE, display_name VARCHAR(150) NULL, created_at, last_used_at DATETIME NULL)`
  - UNIQUE `uk_social_provider_user (provider, provider_user_id)`
  - KEY `idx_social_user (user_id)`
  - FK `user_id` → `users(id)` ON DELETE CASCADE
  - ใน SQLite ใช้ TEXT แทน ENUM
- Produces: `users.email` และ `users.password_hash` เป็น NULL ได้

- [ ] **Step 1: เขียนเทสต์ที่ต้องล้ม**
```js
test('schema: social accounts table and password-less users', async t => {
    const api = await startApi(); t.after(api.close);
    await api.db.run("INSERT INTO users (id, email, password_hash, full_name, role) VALUES (50, NULL, NULL, 'ไม่มีอีเมล', 'buyer')");
    await api.db.run("INSERT INTO user_social_accounts (user_id, provider, provider_user_id, email_verified) VALUES (50, 'line', 'U1', 0)");
    await assert.rejects(api.db.run("INSERT INTO user_social_accounts (user_id, provider, provider_user_id, email_verified) VALUES (4, 'line', 'U1', 0)"));
});
```
- [ ] **Step 2:** `node --test tests/social-login.test.js` → ต้องล้ม (`NOT NULL constraint failed: users.email` หรือ `no such table`)
- [ ] **Step 3: แก้ schema ทั้งสองไฟล์**
  - เปลี่ยน users: `email VARCHAR(191) NULL`, `password_hash VARCHAR(255) NULL`
  - เพิ่มตารางต่อท้าย พร้อมคอมเมนต์ "-- 51. User Social Accounts …" (ห้ามมี ';' ในคอมเมนต์)
  - ใน `config/database.js` บล็อก `if (dbDriver === 'mysql')` เพิ่ม `ALTER TABLE users MODIFY email VARCHAR(191) NULL` และ `ALTER TABLE users MODIFY password_hash VARCHAR(255) NULL` ใช้ `.catch(warn)` แบบเดียวกับ `auto_email`
  - เขียน migration ตามรูปแบบ `20261218_password_reset_auto_email.sql`
  - rollback: ลบตาราง แล้วคืน NOT NULL เฉพาะเมื่อไม่มีแถวที่เป็น NULL (มีคำอธิบายในไฟล์)
- [ ] **Step 4:** รันเทสต์ซ้ำ → PASS แล้ว `npm test` → ผ่านทั้งหมด
- [ ] **Step 5: ใช้กับฐานข้อมูลจริง**
  - สำรองก่อนด้วย `npm run db:backup`
  - `docker compose restart app`
  - `docker compose exec -T db mariadb … -e "SHOW CREATE TABLE user_social_accounts; SHOW COLUMNS FROM users LIKE 'email'"` ต้องเห็นตาราง และ `Null = YES`
  - เปิด phpMyAdmin แล้วเห็นตาราง

### Task 2: ทำให้โค้ดเดิมรองรับบัญชีที่ไม่มีรหัสผ่านหรืออีเมล

**Files:**
- Modify: `routes/auth.js`, `services/passwordReset.js`, `routes/admin.js` (ส่วนลบผู้ใช้ ถ้ามีรายการตาราง)
- Test: `tests/social-login.test.js`

**Interfaces:**
- Produces: `GET /api/auth/me` คืน `user.has_password: boolean`
- Produces: `PUT /api/auth/password`: ถ้า `password_hash` เป็น NULL ไม่ต้องส่ง `current_password` ข้อความสำเร็จ "ตั้งรหัสผ่านเรียบร้อยแล้ว"
- Produces: `DELETE /api/auth/account`: ถ้าไม่มีรหัสผ่าน ใช้ `{ confirm_text: 'ลบบัญชี' }` แทน `password` ถ้าไม่ตรง ตอบ 400 "กรุณาพิมพ์คำว่า ลบบัญชี เพื่อยืนยัน"
- Produces: `GET /api/auth/privacy` มี `social_accounts: [{ provider, email, display_name, created_at }]`

- [ ] **Step 1: เขียนเทสต์ที่ต้องล้ม** (`test('password-less accounts', …)`) ใช้ผู้ใช้ 50 จาก Task 1 ตรวจว่า:
  - `POST /auth/login {email:'x@example.com', password:'a'}` ของบัญชีที่ `password_hash` NULL ได้ 401 ไม่ใช่ 500
  - `GET /auth/me` เป็น user 50 ได้ `has_password === false` และ user 4 ได้ `true`
  - `PUT /auth/password {new_password:'Secret123'}` เป็น user 50 ได้ 200 แล้ว `/me` ได้ `has_password === true`
  - `POST /auth/forgot-password/email {email:''}` ได้คำตอบปกติ และไม่มีแถวใหม่ใน `password_resets`
  - user 51 (ไม่มีรหัสผ่าน มีแถว social): `DELETE /auth/account {confirm_text:'ลบ'}` ได้ 400, `{confirm_text:'ลบบัญชี'}` ได้ 200 และ `user_social_accounts` ของ 51 ว่าง
  - `GET /auth/privacy` มี `social_accounts` เป็น array
- [ ] **Step 2:** รันแล้วต้องล้ม
- [ ] **Step 3: แก้ `routes/auth.js`**
  - `/login`: `if (!user.password_hash)` ตอบ 401 ข้อความเดิม
  - `/me`: อ่าน `password_hash IS NOT NULL` แล้วส่ง `has_password` (ห้ามส่ง hash)
  - `PUT /password` และ `DELETE /account` ตามที่ระบุใน Interfaces
  - เพิ่ม `'user_social_accounts'` ในรายการตารางที่ลบตอนปิดบัญชี
  - `/privacy` อ่านแถว social ของผู้ใช้
  - `services/passwordReset.js`: ถ้าอีเมลว่างหลัง trim ให้คืนคำตอบปกติทันที
- [ ] **Step 4:** รันเทสต์ แล้ว `npm test` → PASS ทั้งหมด

### Task 3: `services/socialLogin.js`

**Files:**
- Create: `services/socialLogin.js`
- Test: `tests/social-login-service.test.js`

**Interfaces:**
- Produces (export ทั้งหมด):
  - `PROVIDERS = ['google','facebook','line']`
  - `LABELS = { google:'Google', facebook:'Facebook', line:'LINE' }`
  - `providerMode(provider) -> 'live'|'mock'|'off'`
    - `live` เมื่อมีคีย์ครบ: `GOOGLE_CLIENT_ID`+`GOOGLE_CLIENT_SECRET`, `FACEBOOK_APP_ID`+`FACEBOOK_APP_SECRET`, `LINE_CHANNEL_ID`+`LINE_CHANNEL_SECRET`
    - `mock` เมื่อไม่มีคีย์และ `SOCIAL_LOGIN_MOCK !== 'false'` (ไม่ได้ตั้งค่า = จำลอง เหมือน SMTP ที่ไม่ตั้งค่าแล้วเป็นโหมดจำลอง)
    - นอกนั้น `off`
  - `listProviders() -> [{ provider, label, mode }]` เฉพาะที่ไม่ใช่ off
  - `redirectUri(provider) -> \`${PUBLIC_BASE_URL || 'http://localhost:3000'}/api/auth/social/${provider}/callback\``
  - `createState({ provider, linkUserId = null }) -> { state, verifier }` (สุ่ม 32 ไบต์ base64url, เก็บใน Map)
  - `takeState(state, provider) -> { provider, verifier, linkUserId } | null` (ใช้ครั้งเดียว, หมดอายุคืน null, provider ไม่ตรงคืน null)
  - `authorizeUrl(provider, state, verifier) -> string`
    - mock: `/social-mock.html?provider=…&state=…`
    - live: URL ของเจ้านั้น scope ตาม spec, Google/LINE ใส่ PKCE S256
  - `fetchProfile(provider, query, entry) -> Promise<{ provider, providerUserId, email, emailVerified, name }>`
    - mock: อ่าน `query.mock_name`, `query.mock_email` → `providerUserId = 'mock:' + sha256(lowercase(email || name)).slice(0,32)`, `emailVerified:false`
    - Google: token `https://oauth2.googleapis.com/token`, userinfo `https://openidconnect.googleapis.com/v1/userinfo`
    - Facebook: `https://graph.facebook.com/v19.0/oauth/access_token` แล้ว `/me?fields=id,name,email`, `emailVerified:false`
    - LINE: token `https://api.line.me/oauth2/v2.1/token` แล้ว verify `https://api.line.me/oauth2/v2.1/verify` (id_token + client_id), `emailVerified:false`
    - ผิดพลาดให้ throw `Error` ที่มี `userMessage` ภาษาไทย
  - `putResult(obj) -> code`, `takeResult(code) -> obj|null` (2 นาที)
  - `putTicket(obj, ttlMs) -> ticket`, `takeTicket(ticket) -> obj|null`
  - `setFetch(fn)` สำหรับเทสต์
  - `_clock(fn)` ให้เทสต์เลื่อนเวลาได้

- [ ] **Step 1: เขียนเทสต์ที่ต้องล้ม**
  - `providerMode` ครบทั้ง 3 สถานะ (ตั้งและลบ `process.env` ในเทสต์)
  - state ใช้ซ้ำได้ null, provider ไม่ตรงได้ null, หลัง 10 นาที (ใช้ `_clock`) ได้ null
  - `authorizeUrl('google', …)` ในโหมด live มี `code_challenge_method=S256` และ `redirect_uri` ที่เข้ารหัสแล้ว
  - mock profile ที่อีเมลเดียวกันได้ `providerUserId` เดียวกัน และขึ้นต้นด้วย `mock:`
  - Google ผ่าน `setFetch` ปลอม ได้ `emailVerified === true` เมื่อ `email_verified: true`
  - Facebook ได้ `false` เสมอ
  - `takeResult` ใช้ซ้ำได้ null
- [ ] **Step 2:** รันแล้วต้องล้ม (module not found)
- [ ] **Step 3:** เขียน service ตาม Interfaces
  - เก็บทุก Map ไว้ในหน่วยความจำ และล้างรายการหมดอายุทุกครั้งที่ put
  - คำขอ HTTP ส่งเป็น `application/x-www-form-urlencoded`
- [ ] **Step 4:** รันเทสต์ → PASS

### Task 4: `routes/socialAuth.js` — เข้าสู่ระบบและสมัคร

**Files:**
- Create: `routes/socialAuth.js`
- Modify: `server.js` (`app.use('/api/auth/social', …)` ก่อน `/api/auth`), `routes/auth.js` (export `sendLoginSuccess` เป็น `router.sendLoginSuccess`), `tests/helpers/api.js` (mount `/api/auth/social` และเพิ่ม `cookieJar` ให้ `call`)
- Test: `tests/social-login.test.js`

**Interfaces:**
- Consumes: ทุกฟังก์ชันจาก Task 3 และ `sendLoginSuccess(req, res, user)` จาก `routes/auth.js`
- Produces:
  - `GET /providers` → `{ success, data: listProviders() }`
  - `GET /:provider/start[?link=<ticket>]`
    - ตั้งคุกกี้ `tj_social_state=<state>; HttpOnly; SameSite=Lax; Path=/api/auth/social; Max-Age=600`
    - 302 ไป `authorizeUrl`
    - provider ไม่รู้จักหรือ off → 404
  - `GET /:provider/callback`
    - state ต้องตรงกับคุกกี้ และ `takeState` ต้องสำเร็จ
    - ล้างคุกกี้ แล้ว 302 ไป `/login.html#social=<code>` (ถ้าเป็นการเชื่อมบัญชี ไป `/profile.html#social-link=<code>`)
    - ทุกกรณีผิดพลาด รวม `error=access_denied` ก็ไปทางเดียวกัน โดยใส่ `{ type:'error', message }` ในผลลัพธ์
  - `resolveSignIn(profile) -> { type:'login', userId } | { type:'signup', ticket } | { type:'error', message, email? }` ตามตารางตัดสินใน spec
    - เมื่อเชื่อมเข้าบัญชีเดิม ให้ `notify(userId, { type:'account_security', title:'มีการเชื่อมบัญชี Google กับบัญชีตลาดใจของคุณ', message:'หากไม่ใช่คุณ กรุณาเปลี่ยนรหัสผ่านและติดต่อผู้ดูแล', link:'/profile.html' })`
    - แอดมินที่อีเมลตรงกัน → error "บัญชีผู้ดูแลระบบต้องเข้าสู่ระบบด้วยรหัสผ่าน"
    - เมื่อเข้าสู่ระบบสำเร็จให้อัปเดต `last_used_at`
  - `POST /exchange { code }`
    - login → ผลของ `sendLoginSuccess`
    - signup → `{ success:true, needs_signup:true, ticket, name, email, provider, provider_label }`
    - error หรือรหัสหมดอายุ → 400 `{ success:false, message, email? }` (หมดอายุ: "ลิงก์เข้าสู่ระบบหมดอายุแล้ว กรุณากดปุ่มอีกครั้ง")
  - `POST /complete { ticket, full_name, accept_terms }`
    - ชื่อว่างหรือยาวเกิน 150 → 400
    - ไม่ยอมรับเงื่อนไข → 400 ข้อความเดียวกับ `/register`
    - สร้าง `users(email = profile.email ถ้าไม่ใช่ mock, password_hash NULL, role 'buyer', avatar default)` และแถว social แล้ว `sendLoginSuccess`
    - ถ้าอีเมลถูกใช้ไประหว่างนั้น → บันทึก `email = NULL` แทนการล้ม

- [ ] **Step 1: เขียนเทสต์ที่ต้องล้ม** โดยใช้ helper `socialFlow(provider, query)` ที่เรียก start → อ่านคุกกี้กับ state → เรียก callback → อ่าน code จาก Location → exchange ครอบคลุมกรณีต่อไปนี้:
  - mock บัญชีใหม่: `needs_signup` → complete ได้ token และ role buyer, `users.email` เป็น NULL
  - mock เดิมซ้ำ: ได้ user id เดิม
  - Google ปลอม `email_verified:true` อีเมล `u4@example.com` → ได้ token ของ user 4 และมีแถว notification
  - Facebook ปลอม อีเมล `u4@example.com` → 400 ข้อความมี "มีบัญชีอยู่แล้ว" และ `email === 'u4@example.com'`
  - Google ปลอม `u1@example.com` (แอดมิน) → 400
  - เชื่อมกับ user 6 (ร้าน pending) แล้วเข้า → 403
  - callback ที่ state ไม่มีคุกกี้ → error
  - `error=access_denied` → ข้อความ "ยกเลิก"
  - exchange ด้วย code เดิมสองครั้ง → ครั้งที่สอง 400
  - complete โดยไม่ยอมรับเงื่อนไข → 400
- [ ] **Step 2:** รันแล้วต้องล้ม
- [ ] **Step 3:** เขียน route และแก้ helper ตาม Interfaces
  - อ่านคุกกี้จาก `req.headers.cookie` เอง (ไม่เพิ่มแพ็กเกจ)
  - ข้อความ error ใน callback ห้ามมีข้อมูลดิบจากผู้ให้บริการ
- [ ] **Step 4:** รันเทสต์ แล้ว `npm test` → PASS

### Task 5: จัดการบัญชีที่เชื่อมไว้ (API)

**Files:**
- Modify: `routes/socialAuth.js`
- Test: `tests/social-login.test.js`

**Interfaces:**
- Produces:
  - `GET /linked` (authenticate) → `{ data: { has_password, providers: [{ provider, label, mode, linked: { email, display_name, created_at } | null }] } }`
  - `POST /:provider/link` (authenticate)
    - แอดมินได้ 403
    - เจ้านี้เชื่อมไว้แล้วได้ 409 "ยกเลิกการเชื่อมบัญชี Google เดิมก่อน"
    - สำเร็จได้ `{ url: '/api/auth/social/<p>/start?link=<ticket>' }`
  - callback ที่มี `linkUserId`:
    - ไอดีนี้เป็นของคนอื่น → error "บัญชี Google นี้เชื่อมกับบัญชีตลาดใจอื่นอยู่แล้ว"
    - สำเร็จ → insert, `notify` (title "เชื่อมบัญชี Google แล้ว"), ผลลัพธ์ `{ type:'linked', provider }`
  - `POST /exchange` กับผล linked → `{ success:true, linked:true, provider, message:'เชื่อมบัญชี Google เรียบร้อยแล้ว' }`
  - `DELETE /linked/:provider` (authenticate)
    - เป็นทางเข้าสู่ระบบสุดท้าย → 409 "กรุณาตั้งรหัสผ่านก่อน แล้วจึงยกเลิกการเชื่อมได้ เพื่อให้คุณยังเข้าบัญชีได้"
    - ไม่ได้เชื่อม → 404
    - สำเร็จ → 200

- [ ] **Step 1: เขียนเทสต์ที่ต้องล้ม**
  - user 4 เชื่อม mock google ได้ แล้ว `/linked` แสดงว่าเชื่อม
  - user 5 เชื่อมบัญชี mock เดียวกัน → error
  - user 1 (แอดมิน) link → 403
  - ผู้ใช้ไม่มีรหัสผ่านที่มีเจ้าเดียว ลบ → 409 ตั้งรหัสผ่านแล้วลบ → 200
  - link ticket ใช้ซ้ำ → start ได้ 400
- [ ] **Step 2:** รันแล้วต้องล้ม
- [ ] **Step 3:** เขียน route
- [ ] **Step 4:** รันเทสต์ แล้ว `npm test` → PASS

### Task 6: เปลี่ยนบัญชีผู้ซื้อเป็นผู้ขาย (API)

**Files:**
- Create: `services/storeApplication.js`
- Modify: `routes/auth.js` (`/register` ใช้ฟังก์ชันกลาง + `POST /become-seller`), `routes/admin.js` (verify → เปลี่ยน role, user detail แสดงร้านเมื่อมีร้าน)
- Test: `tests/become-seller.test.js`, `tests/seller-signup.test.js` (ต้องผ่านโดยไม่แก้)

**Interfaces:**
- Produces: `validateStoreApplication(req, { role }) -> Promise<{ error: string } | { disabilityType, disabilityConsent }>` (กฎตรวจเดิมทุกข้อจาก `/register`: กลุ่มความพิการ ความยินยอม เอกสาร)
- Produces: `createStoreApplication(userId, fullName, req, checked, { existingStoreId = null }) -> Promise<storeId>`
  - insert หรือ update ร้านเป็น `pending` บันทึกเอกสาร ให้ความยินยอม และแจ้งแอดมิน (ข้อความเดิม)
  - update เคลียร์ `rejection_reason`
- Produces: `POST /api/auth/become-seller` (authenticate, documentUpload)
  - ไม่ใช่ buyer → 403
  - ร้าน pending มีอยู่แล้ว → 409 "คุณส่งคำขอเปิดร้านไว้แล้ว กำลังรอผู้ดูแลตรวจสอบ"
  - ร้าน rejected → update แถวเดิม
  - ใช้ `phone` จาก body ถ้าบัญชียังไม่มี (ตรวจด้วย `cleanPhone`)
  - สำเร็จ → 201 `{ success:true, pending:true, message:'ส่งคำขอเปิดร้านเรียบร้อยแล้ว ระหว่างรอผู้ดูแลตรวจสอบ คุณยังซื้อสินค้าได้ตามปกติ' }`
- Produces: `GET /api/auth/me` สำหรับ buyer ที่มีร้าน มี `store_application: { status, rejection_reason, store_name }` (ไม่ผ่าน middleware ของ seller เพราะ role ยังเป็น buyer)
- Produces: `PUT /api/admin/stores/:id/verify` approved → `UPDATE users SET role='seller' WHERE id = store.user_id AND role = 'buyer'`

- [ ] **Step 1: เขียนเทสต์ที่ต้องล้ม** โดยใช้ FormData แบบเดียวกับ `seller-signup.test.js`
  - user 4 ส่งคำขอ → 201 และ role ยังเป็น buyer และ `GET /cart` เป็น user 4 ยังได้ 200
  - ส่งซ้ำ → 409
  - ไม่แนบเอกสาร → 400 ข้อความ "กรุณาแนบบัตรประจำตัวคนพิการ"
  - เลือก `disability_type` โดยไม่ยินยอม → 400
  - แอดมิน (user 1) approve → role ของ user 4 เป็น seller และ `GET /auth/me` ได้ 200
  - user 5 ถูก reject แล้วส่งใหม่ → 201 และสถานะ `pending`, `rejection_reason` เป็น NULL
  - user 2 (seller) และ user 1 เรียก become-seller → 403
  - `/me` ของ buyer ที่มีคำขอมี `store_application.status === 'pending'`
- [ ] **Step 2:** รันแล้วต้องล้ม
- [ ] **Step 3:** แยกโค้ดจาก `/register` ไปไว้ใน `services/storeApplication.js` แล้วเขียน endpoint และแก้ admin
- [ ] **Step 4:** `node --test tests/become-seller.test.js tests/seller-signup.test.js` แล้ว `npm test` → PASS

### Task 7: หน้า login — ปุ่ม, รับผล, ยืนยันการสมัคร, โหมดเปิดร้าน

**Files:**
- Modify: `public/login.html`, `public/js/login.js`
- Create: `public/js/social-login.js` (โค้ดฝั่งหน้าเว็บที่ login และ profile ใช้ร่วมกัน)
- Test: Playwright `/private/tmp/claude-501/s/202306392693/scratchpad/social.js`

**Interfaces:**
- Consumes: `/providers`, `/exchange`, `/complete` (Task 4), `/become-seller` (Task 6)
- Produces: `SocialLogin.renderButtons(container, { purpose: 'login' | 'register' })` สร้าง `<a class="btn btn-outline-dark social-btn" href="/api/auth/social/<p>/start">` พร้อมโลโก้ SVG `aria-hidden` ข้อความ "เข้าสู่ระบบด้วย Google" / "สมัครด้วย Google" และ " (จำลอง)" ในโหมด mock ถ้าไม่มีเจ้าไหนเปิด ซ่อนทั้งส่วน
- Produces: `SocialLogin.readFragment(key) -> code|null` ลบ fragment ด้วย `history.replaceState` ทันที

- [ ] **Step 1: เขียน Playwright ที่ต้องล้ม** (`social.js` กลุ่ม `login`) ตรวจว่า:
  - หน้า login มีลิงก์ 3 ลิงก์ชื่อ "เข้าสู่ระบบด้วย Google (จำลอง)" …
  - กด LINE → หน้า mock → กรอกชื่อ "zz-ทดสอบ ไลน์" → กลับมาเห็นส่วน "ยืนยันการสมัครด้วย LINE" ที่มีช่องชื่อกรอกไว้แล้ว และ "ไม่มีอีเมล"
  - ส่งโดยไม่ติ๊ก → error ใต้ช่องติ๊กและ focus ไปที่สรุปข้อผิดพลาด
  - ติ๊กแล้วส่ง → ไปหน้าแรกและเข้าสู่ระบบแล้ว
  - URL ไม่มี `#social=`
  - รีเฟรช login หลังเข้าแล้ว → เห็นกล่อง "คุณเข้าสู่ระบบแล้ว" ไม่ใช่ข้อผิดพลาด
  - กด "ยกเลิก" ในหน้า mock → กลับมาเห็นข้อความใน `#login-status` และกล่องแจ้งที่มองเห็น
  - แท็บสมัคร: เลือกผู้ขายแล้วปุ่มซ่อน เลือกผู้ซื้อแล้วปุ่มแสดง
  - ผู้ซื้อที่เข้าสู่ระบบแล้วเปิด `/login.html?tab=register&role=seller` → เห็นหัวข้อ "เปิดร้านด้วยบัญชี …", ไม่มีช่องอีเมลหรือรหัสผ่าน, ปุ่ม "ส่งคำขอเปิดร้าน"
- [ ] **Step 2:** รันแล้วต้องล้ม
- [ ] **Step 3: เขียนหน้าเว็บ**
  - ส่วน `<div class="social-login" aria-labelledby="social-login-title">` ใต้ปุ่ม submit ของทั้งสองฟอร์ม มีเส้นคั่นและคำว่า "หรือ" (`<p class="social-divider"><span>หรือ</span></p>`)
  - ส่วนยืนยันการสมัคร `#social-signup` (ซ่อนไว้ก่อน มี h2, ใช้ `FormErrors`) แทนฟอร์มทั้งสองแท็บเมื่อแสดง
  - โหมดเปิดร้าน: ใน `initLoginPage` ถ้าเป็น buyer และ URL มี `role=seller` ให้แสดงฟอร์มสมัครในแท็บสมัคร ซ่อน fieldset ข้อมูลบัญชี (ยกเว้นเบอร์ถ้ายังไม่มี) และส่งไป `/auth/become-seller` แทน `/auth/register`
  - seller/admin เห็นกล่อง "คุณเข้าสู่ระบบแล้ว" เดิม
  - CSS ใช้ตัวแปรสีเดิม
- [ ] **Step 4:** รัน Playwright `login` ที่ 375/768/1440 × ปกติ/ตัวใหญ่มาก/คอนทราสต์สูง → axe 0, ไม่ล้นจอ, ปุ่มสูง ≥ 44px

### Task 8: หน้า `social-mock.html`

**Files:**
- Create: `public/social-mock.html`, `public/js/social-mock.js`
- Test: Playwright `social.js` กลุ่ม `mock`

**Interfaces:**
- Consumes: query `provider`, `state`
- Produces: ฟอร์ม GET ไป `/api/auth/social/<provider>/callback` ส่ง `state`, `mock_name` (บังคับ 1–150 ตัว), `mock_email` (ไม่บังคับ ตรวจรูปแบบ) ปุ่ม "ยกเลิก" ส่ง `state` + `error=access_denied`

- [ ] **Step 1: เขียน Playwright ที่ต้องล้ม**
  - หน้ามี h1 "โหมดจำลอง: เข้าสู่ระบบด้วย LINE"
  - ข้อความอธิบายว่ายังไม่ได้เชื่อมกับ LINE จริง
  - ส่งชื่อว่าง → error ใต้ช่อง
  - ไม่มี `provider` ที่ถูกต้อง → ข้อความ "ลิงก์ไม่ถูกต้อง" พร้อมลิงก์กลับหน้าเข้าสู่ระบบ
  - axe 0 ทุกขนาด และ skip link กับเมนูช่วยการเข้าถึงใช้ได้
- [ ] **Step 2:** รันแล้วต้องล้ม
- [ ] **Step 3:** เขียนหน้า ใช้โครง head/header/footer จาก `accessibility.html` และไม่ใช้สีหรือโลโก้ใหญ่ของผู้ให้บริการ
- [ ] **Step 4:** รัน → ผ่าน

### Task 9: หน้าโปรไฟล์ — บัญชีที่เชื่อมไว้, ตั้งรหัสผ่าน, ลบบัญชี, คำขอเปิดร้าน

**Files:**
- Modify: `public/profile.html`, `public/js/profile.js`, `public/js/privacy-settings.js`
- Test: Playwright `social.js` กลุ่ม `profile`

**Interfaces:**
- Consumes: `/linked`, `/:provider/link`, `DELETE /linked/:provider`, `/exchange` (Task 5), `has_password` และ `store_application` (Task 2, 6)

- [ ] **Step 1: เขียน Playwright ที่ต้องล้ม** ด้วยบัญชี `zz-` ที่สร้างผ่าน mock LINE ตรวจว่า:
  - แท็บบัญชีมีส่วน h2 "บัญชีที่เชื่อมไว้" แสดง LINE "เชื่อมแล้ว"
  - ยกเลิก LINE → ข้อความ "กรุณาตั้งรหัสผ่านก่อน…" ประกาศใน live region
  - ฟอร์มรหัสผ่านมีหัวข้อ "ตั้งรหัสผ่าน" ไม่มีช่องรหัสปัจจุบัน → ตั้งได้ → หัวข้อกลับเป็น "เปลี่ยนรหัสผ่าน"
  - เชื่อม Google (mock) → กลับมาที่โปรไฟล์ เห็นข้อความสำเร็จ และ focus อยู่ที่หัวข้อ "บัญชีที่เชื่อมไว้"
  - อีเมลแสดง "ไม่มีอีเมล"
  - ปุ่ม "เปิดร้านกับตลาดใจ" ลิงก์ไป `/login.html?tab=register&role=seller`
  - หลังส่งคำขอเห็น "คำขอเปิดร้านรอตรวจสอบ"
  - dialog ลบบัญชีของบัญชีที่ไม่มีรหัสผ่าน (สร้างใหม่อีกบัญชี) มีช่อง "พิมพ์คำว่า ลบบัญชี เพื่อยืนยัน" และลบได้จริง
  - แอดมินไม่เห็นส่วน "บัญชีที่เชื่อมไว้"
- [ ] **Step 2:** รันแล้วต้องล้ม
- [ ] **Step 3: เขียนหน้าเว็บ**
  - ส่วนใหม่วางหลังฟอร์มรหัสผ่านใน `#tab-content-account` ใช้ class `profile-section-heading` และปุ่มเดิม
  - ยืนยันการยกเลิกการเชื่อมด้วย `openOrderDialog`-style dialog เดิม หรือ `<dialog>` แบบที่ `privacy-settings.js` ใช้
  - `profile.js` อ่าน `#social-link=` ผ่าน `SocialLogin.readFragment`
- [ ] **Step 4:** รัน Playwright `profile` ทุกขนาดและทุกโหมด → axe 0

### Task 10: แอดมิน, ค่าตั้ง, เอกสาร และตรวจรวม

**Files:**
- Modify: `public/js/admin-user-detail.js`, `public/js/admin.js`, `public/js/admin-complaints.js`, `public/js/admin-reviews.js` (แสดง "ไม่มีอีเมล" เมื่อ email เป็น NULL, ตรวจด้วย `grep -n "\.email" public/js/*.js`)
- Modify: `.env.example`, `README.md`

- [ ] **Step 1: ค่าตั้งและเอกสาร**
  - `.env.example` เพิ่ม `SOCIAL_LOGIN_MOCK=true` (คอมเมนต์: ตั้ง false เพื่อซ่อนปุ่มของเจ้าที่ยังไม่มีคีย์), `PUBLIC_BASE_URL=http://localhost:3000`, `GOOGLE_CLIENT_ID=`, `GOOGLE_CLIENT_SECRET=`, `FACEBOOK_APP_ID=`, `FACEBOOK_APP_SECRET=`, `LINE_CHANNEL_ID=`, `LINE_CHANNEL_SECRET=` พร้อมคอมเมนต์ภาษาไทย
  - ห้ามแตะไฟล์ `.env` ของผู้ใช้ แต่ต้องตรวจว่า `docker-compose.yml` ส่งตัวแปรใหม่เข้า container (ถ้าใช้ `env_file` ก็ใช้ได้เลย)
  - README หัวข้อใหม่ตาม spec พร้อม redirect URI และหมายเหตุสิทธิ์อีเมลของ LINE
  - README ส่วนหน้าเว็บทั้งหมดเพิ่ม `social-mock.html` และจำนวนตารางเป็น 51
- [ ] **Step 2:** `npm test` ผ่านทั้งหมด และ `node scripts/check-contrast.js` ผ่าน
- [ ] **Step 3: ตรวจบนเว็บจริง**
  - `docker compose restart app` (`.env` ของผู้ใช้ไม่ต้องแก้ เพราะไม่ตั้งค่า = โหมดจำลอง)
  - รัน `social.js` ทุกกลุ่ม + ชุดเดิม acc, acc5, fx, lo, tab, anim, tt → ผ่านเท่าเดิม (tab ยังมี 1 ข้อเดิมจากประกาศ id 4)
- [ ] **Step 4: ทดสอบการเปิดร้านแบบครบวงจร**
  - ผู้ซื้อ `zz-` ส่งคำขอจาก sell.html
  - แอดมินอนุมัติในหน้า admin-stores
  - ผู้ซื้อคนนั้นเปิดแดชบอร์ดผู้ขายได้
- [ ] **Step 5: เก็บกวาด**
  - ลบผู้ใช้ `zz-%@example.invalid` ร้านของพวกเขา ไฟล์เอกสารที่อัปโหลด และแถว social ของพวกเขา
  - ตรวจว่า `SELECT COUNT(*) FROM users WHERE full_name LIKE 'zz-%' OR email LIKE 'zz-%'` = 0
  - ยืนยันว่า phpMyAdmin เห็น `user_social_accounts`
