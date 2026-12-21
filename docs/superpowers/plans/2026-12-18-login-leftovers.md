# เก็บงานค้างหน้า login และการกู้บัญชีที่ไม่มีเบอร์ Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** เพิ่มช่องทาง "อีเมล" ในคำขอลืมรหัสผ่าน เพิ่มแถบเตือนเบอร์ในโปรไฟล์ และแก้ข้อ 7, 9, 10, 11 กับเหตุผลปฏิเสธร้าน

**Architecture:** ค่า `email` ต้องเพิ่มใน 5 ที่ ได้แก่ ENUM `password_resets.contact_by`, `CONTACT_WAYS`, หน้าต่างลืมรหัสผ่าน, ตารางแอดมิน และข้อความแนะนำแอดมิน ส่วนที่เหลือแก้แค่ HTML/JS ของแต่ละหน้า ไม่มี API ใหม่

**Tech Stack:** Express, MariaDB 10.11 (Docker) / SQLite (test), HTML + vanilla JS, node:test, Playwright (`channel:'chrome'`) + axe

**Spec:** `docs/superpowers/specs/2026-12-18-login-leftovers-design.md`

## Global Constraints
- ห้าม commit และห้าม push ตามคำสั่งผู้ใช้ ขั้นตอน commit ใน template ถูกแทนด้วย "ไม่ commit"
- ใช้โทนเขียว ฟอนต์ Sarabun และ class หรือ component เดิม ห้ามเพิ่มสีใหม่ กล่องแจ้งเตือนใช้ `.form-voice-note` (accessibility.css:530)
- ปุ่มและตัวควบคุมสูงอย่างน้อย 44px, focus ring ยังเห็น, คอนทราสต์อย่างน้อย 4.5:1
- axe = 0 ที่ 375/768/1440 และไม่ล้นจอในโหมดตัวใหญ่มากและคอนทราสต์สูง
- แผงเขียวหน้า login ต้องสูงเท่าฟอร์ม และข้อความในแผงต้องไม่เลื่อนตาม
- การเปลี่ยนฐานข้อมูลต้องลง Docker MariaDB และเห็นใน phpMyAdmin
- migration ห้ามใช้ stored procedure
- ห้ามมี `;` ในคอมเมนต์ของ schema.sql
- ทดสอบบน DB จริงด้วยบัญชี `zz-…@example.invalid` เท่านั้น และลบทิ้งเมื่อเสร็จ
- ห้ามแต่งตัวเลข

## Review Focus
1. ส่งคำขอซ้ำโดยเปลี่ยนจาก call เป็น email ต้องเปลี่ยน `contact_by` ของคำขอเดิม ไม่สร้างแถวใหม่ (Task 1 test)
2. ใช้ `contact_by:'email'` กับอีเมลที่ไม่มีบัญชีหรืออีเมลแอดมิน คำตอบต้องเหมือนกรณีที่มีบัญชีทุกตัวอักษร (Task 1 test)
3. ถ้า MariaDB จริงยังไม่ได้ขยาย ENUM การ insert ค่า `'email'` จะล้มเหลวและผู้ใช้เห็น error (Task 1 Step 6 ตรวจบน Docker ด้วยบัญชี zz-)
4. ถ้าเลือกช่างฝีมือแล้วสลับกลับไปแท็บเข้าสู่ระบบ ขั้นตอนในแผงเขียวต้องหายไป (Task 3 Playwright)
5. บันทึกเบอร์ในโปรไฟล์แล้วแถบเตือนต้องหาย ถ้าลบเบอร์ออกต้องกลับมา (Task 2 Playwright)

---

### Task 1: ช่องทางติดต่อกลับ "อีเมล"

**Files:**
- Create: `db/migrations/20261218_password_reset_email.sql`, `db/migrations/20261218_password_reset_email_rollback.sql`
- Modify: `db/schema.sql:618`, `db/schema.sqlite.sql:520`, `config/database.js:99-107`, `services/passwordReset.js:1-2,13`, `routes/auth.js:257,266`, `public/login.html:983-1001`, `public/js/admin.js:247,259-265,279-282`
- Test: `tests/new-tables-api.test.js`

**Interfaces:**
- Produces: `CONTACT_WAYS = ['call', 'sms', 'email']` และค่าที่ `GET /admin/password-resets` ส่งกลับใน `contact_by` เพิ่ม `'email'`

- [ ] **Step 1: Write the failing test** ใน test `password reset…` ต่อจากบรรทัด 30

```js
await call('POST', '/auth/forgot-password', { email: 'u4@example.com', contact_by: 'email' });
assert.equal((await requests())[0].contact_by, 'email', 'e-mail is a way of contact for members without a phone');
assert.equal(await count('password_resets'), 1);
assert.deepEqual(await call('POST', '/auth/forgot-password', { email: 'nobody@example.com', contact_by: 'email' }), known, 'same answer for an unknown e-mail');
```
(ใส่ก่อน `assert.equal(await count('password_resets'), 1);` เดิม และแก้ assertion ถัดไปที่คาดว่า `'sms'` ให้ยังถูกลำดับ)

- [ ] **Step 2:** `node --test tests/new-tables-api.test.js` ควร FAIL ด้วย 400 หรือค่ายังเป็น `'sms'`

- [ ] **Step 3: Implement**
  - `CONTACT_WAYS = ['call', 'sms', 'email']` แก้คอมเมนต์หัวไฟล์ service ให้รวมอีเมล
  - ENUM/CHECK ใน schema ทั้งสองไฟล์ ให้เป็น `('call', 'sms', 'email')`
  - `database.js` ให้ ensureColumn ใช้ ENUM ใหม่ แล้วเพิ่มบรรทัดในบล็อก `if (dbDriver === 'mysql')` แบบเดียวกับ `stores.disability_type`:
    `ALTER TABLE password_resets MODIFY contact_by ENUM('call', 'sms', 'email') NOT NULL DEFAULT 'call'`
  - migration: `SET NAMES utf8mb4` + MODIFY เดียวกัน
  - rollback: `UPDATE password_resets SET contact_by = 'call' WHERE contact_by = 'email'` แล้ว MODIFY กลับเป็น `('call', 'sms')`
  - `routes/auth.js` ข้อความตอบกลับ: `'รับคำขอแล้ว ถ้าอีเมลนี้มีบัญชีอยู่ ผู้ดูแลระบบจะติดต่อกลับตามช่องทางที่เลือก เพื่อยืนยันตัวตนและแจ้งรหัส'` และแก้คอมเมนต์ที่บรรทัด 257
  - `login.html` หน้าต่างลืมรหัส
    - ข้อ 2: "ผู้ดูแลระบบติดต่อกลับตามช่องทางที่คุณเลือก เพื่อยืนยันตัวตนและแจ้งรหัส 8 ตัว (ใช้ได้ 30 นาที)"
    - field-hint: "ถ้าบัญชีไม่มีเบอร์โทรศัพท์ ให้เลือกอีเมล ผู้ดูแลจะตอบกลับทางอีเมลที่ใช้สมัครเท่านั้น"
    - radio ที่สาม: `value="email"` ข้อความ "อีเมล (ผู้ดูแลตอบกลับทางอีเมลที่ใช้สมัคร)"
  - `admin.js`
    - `const contactLabels = { call: 'โทรศัพท์', sms: 'SMS เท่านั้น', email: 'อีเมล' }`
    - คอลัมน์ติดต่อกลับ: ถ้าเป็น email แสดงอีเมลบัญชี ถ้าไม่ใช่แสดงเบอร์หรือ "ไม่มีเบอร์ในระบบ"
  - `askResetCode` เลือกข้อความตามลำดับนี้
    1. `contact_by==='email'` หรือไม่มีเบอร์: "ส่งอีเมลจากกล่องอีเมลของผู้ดูแลไปที่ ${email} ซึ่งเป็นอีเมลของบัญชีเท่านั้น ถามข้อมูลที่เจ้าของบัญชีเท่านั้นรู้ เช่น สินค้าที่สั่งล่าสุด และรอคำตอบจากอีเมลเดียวกันก่อนออกรหัส อย่าส่งไปอีเมลอื่นที่ผู้ขอแจ้งมา" ถ้าไม่มีเบอร์ทั้งที่ขอให้โทรหรือ SMS ให้ขึ้นต้นด้วย "${name} ไม่มีเบอร์โทรในระบบ"
    2. กรณี sms และ call ใช้ข้อความเดิม
  - `issueResetCode` เลือกคำตามช่องทาง: "ทาง SMS", "ทางอีเมล" หรือ "ทางโทรศัพท์"

- [ ] **Step 4:** `npm test` ต้อง PASS ทั้งหมด (เดิม 61)

- [ ] **Step 5:** รอให้ `node --watch` restart แอปใน Docker จากนั้นตรวจใน MariaDB ด้วย `SHOW COLUMNS FROM password_resets LIKE 'contact_by'` ต้องเห็น `enum('call','sms','email')`

- [ ] **Step 6:** สร้างผู้ใช้ `zz-reset@example.invalid` บน :3000 แล้วส่ง forgot-password ด้วย `contact_by:'email'` ต้องได้ 200 และแถวใน DB เป็น `email` แอดมินต้องเห็นคำว่า "อีเมล" ในตาราง จากนั้นลบผู้ใช้และคำขอนั้น

- [ ] **Step 7:** ไม่ commit

### Task 2: แถบเตือนบัญชีที่ไม่มีเบอร์ (profile)

**Files:**
- Modify: `public/profile.html` (ใน `.profile-account-card` ก่อน `<form id="profile-form">`), `public/js/profile.js:115-123`

- [ ] **Step 1:** เพิ่ม `<div id="profile-phone-note" class="form-voice-note" hidden>` ภายในมีไอคอนโทรศัพท์ SVG แบบ `aria-hidden` ข้อความ "ยังไม่มีเบอร์โทรศัพท์ในบัญชี ถ้าลืมรหัสผ่าน ผู้ดูแลจะติดต่อกลับได้ทางอีเมลเท่านั้น" และ `<a href="#edit-phone" class="btn btn-outline btn-sm">เพิ่มเบอร์โทรศัพท์</a>` ที่สูงอย่างน้อย 44px
- [ ] **Step 2:** ใน `populateUserData` ใส่ `document.getElementById('profile-phone-note').hidden = !!user.phone` เมื่อกดลิงก์ให้ `preventDefault` แล้ว focus `#edit-phone`
- [ ] **Step 3:** Playwright ด้วยผู้ใช้ zz- ที่ไม่มีเบอร์: เห็นแถบ → กดลิงก์แล้ว focus อยู่ที่ช่องเบอร์ → บันทึกเบอร์แล้วแถบหาย → ลบเบอร์แล้วบันทึก แถบกลับมา ตรวจ axe = 0 ที่ 3 ขนาดจอ
- [ ] **Step 4:** ไม่ commit

### Task 3: หน้า login ข้อ 7, 9, 10, 11

**Files:**
- Modify: `public/login.html` (แผงเขียว 630-648, voice note 723-726, `#reg-fullname` 755, CSS ใน `<style>`), `public/js/login.js` (`setAuthTab` 91, `onRoleChange`/`toggleSellerFields` 257-266)

**Interfaces:**
- Produces: `updateShowcaseSteps()` ใน login.js ทำให้ `#showcase-seller-steps` แสดงเฉพาะเมื่อแท็บสมัครเปิดอยู่และ `isSeller()` เป็นจริง

- [ ] **Step 1: ข้อ 7** ต่อจาก `.showcase-features-list` เพิ่ม `<div id="showcase-seller-steps" hidden>` ภายในมี `<h3>` "สมัครแล้วเกิดอะไรขึ้น" และ `<ol>` 4 ข้อ ใช้หัวข้อจาก sell.html:106-118 แบบย่อ
  1. สมัครบัญชีและกรอกชื่อร้าน
  2. แนบเอกสารยืนยันตัวตน (ผู้ดูแลระบบเท่านั้นที่เห็น)
  3. รอผู้ดูแลระบบอนุมัติ ถ้าไม่ผ่านจะเห็นเหตุผลตอนเข้าสู่ระบบ
  4. เข้าสู่ระบบแล้วลงสินค้าชิ้นแรก

  สีใช้ `var(--color-on-primary)` เหมือนข้อความเดิมในแผง ใส่ `[hidden]{display:none}` เรียก `updateShowcaseSteps()` ท้าย `setAuthTab` และท้าย `toggleSellerFields`
- [ ] **Step 2: ข้อ 9** ลบ attribute `placeholder` ของ `#reg-fullname`
- [ ] **Step 3: ข้อ 10** แยก `<p id="voice-input-note">` ให้เหลือ svg กับข้อความ "กดปุ่มไมค์ท้ายช่องชื่อเพื่อพูดแทนการพิมพ์ ตลาดใจไม่เก็บเสียงของคุณ" ต่อด้วย `<details class="form-voice-more" data-voice-input-note hidden>` ที่มี `<summary>` "เสียงถูกส่งไปที่ไหน" และข้อความ "เสียงจะถูกส่งไปแปลงเป็นข้อความผ่านบริการของเบราว์เซอร์ (เช่น Google) ตลาดใจเก็บเฉพาะข้อความที่อยู่ในช่อง" ไม่ต้องแก้ accessibility.js เพราะ JS เปิดทุก `[data-voice-input-note]` อยู่แล้ว และอ่าน id จากตัวแรก ซึ่งยังเป็น `<p>` เดิม summary ต้องสูงอย่างน้อย 44px และ focus ด้วยคีย์บอร์ดได้
- [ ] **Step 4: ข้อ 11** ใน `setAuthTab` ตั้ง `.auth-card-title` เป็น "ยินดีต้อนรับสู่ตลาดใจ" หรือ "สมัครสมาชิกตลาดใจ" ตามแท็บ
- [ ] **Step 5:** สร้าง `scratchpad/lo.js` (Playwright) ทดสอบที่ 320/375/768/1440 × ปกติ/XL/คอนทราสต์สูง
  - h1 เปลี่ยนตามแท็บ และ `#reg-fullname` ไม่มี placeholder
  - เมื่อแท็บสมัคร + ช่างฝีมือ ขั้นตอนในแผงเขียวมองเห็น แต่ถ้าเป็นผู้ซื้อหรือแท็บเข้าสู่ระบบต้องซ่อน
  - ความสูงแผงเท่าฟอร์ม (±1px) ที่ความกว้างมากกว่า 960
  - `details` เปิดปิดได้ด้วย Enter และ summary สูงอย่างน้อย 44px
  - axe = 0 ที่ 375/768/1440 และ `scrollWidth <= clientWidth`
- [ ] **Step 6:** ไม่ commit

### Task 4: เหตุผลปฏิเสธร้าน

**Files:** Modify `public/admin-stores.html:134`

- [ ] **Step 1:** เปลี่ยนปุ่ม "ละเมิดเงื่อนไข" เป็น "พฤติกรรมไม่เหมาะสม" และเปลี่ยน `data-reject-reason` เป็น "พบพฤติกรรมไม่เหมาะสม เช่น หลอกลวงผู้ซื้อ หรือใช้ถ้อยคำหยาบคายกับผู้ใช้อื่น"
- [ ] **Step 2:** `grep -rn "เงื่อนไขการใช้งาน" public routes services` ต้องไม่เหลือข้อความที่อ้างถึงหน้าเงื่อนไขที่ยังไม่มี
- [ ] **Step 3:** ไม่ commit

### Task 5: ตรวจรวม

- [ ] snapshot DB ก่อนเริ่ม Task 1 และหลัง Task 4 ต้องต่างกันแค่ ENUM ของ `contact_by`
- [ ] `npm test`, `node scripts/check-contrast.js`
- [ ] รัน `scratchpad/fx.js` (ชุดรอบก่อน) และ `lo.js`
- [ ] รันชุดเดิม acc / acc5 / tab / anim ต้องไม่มี FAIL เพิ่ม
- [ ] ตรวจว่าเหลือ zz- users = 0 และโฟลเดอร์ private-uploads ไม่เปลี่ยน
- [ ] ดูภาพหน้าจอจริงของหน้าต่างลืมรหัส, แผงเขียวตอนเลือกช่างฝีมือ, กล่องไมค์, แถบเตือนในโปรไฟล์ และหน้าต่างออกรหัสของแอดมิน
