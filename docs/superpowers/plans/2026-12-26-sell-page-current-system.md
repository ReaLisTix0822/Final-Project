# ปรับหน้า "เปิดร้านกับตลาดใจ" ให้ตรงกับระบบตอนนี้ Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** ให้ `sell.html` อธิบายทางเปิดร้านครบทั้งสองทาง และให้ปุ่มสมัครเปลี่ยนตามสถานะบัญชีที่เข้าสู่ระบบอยู่

**Architecture:** แก้เฉพาะหน้าเว็บฝั่งผู้ใช้ `sell.js` แสดงปุ่มจากข้อมูลในเครื่องทันที แล้วถ้าเป็นผู้ซื้อจึงเรียก `Auth.checkCurrentUser()` ที่มีอยู่ (เรียก `/api/auth/me` และล้างเซสชันที่หมดอายุให้) เพื่อเอาสถานะจริงมาแสดงใหม่

**Tech Stack:** HTML, CSS และ JavaScript ล้วน (ไม่มี build), `node --test` กับ `node:vm`, Playwright กับ axe

**Spec:** `docs/superpowers/specs/2026-12-26-sell-page-current-system-design.md`

## Global Constraints

- ทำบน branch ใหม่ `sell-page-update` ที่แตกจาก `main` (`50172ed`)
- **ไม่ commit และไม่ push** จนกว่าผู้ใช้จะสั่ง แผนนี้จึงไม่มีขั้น commit
- ห้ามแตะ API, ฐานข้อมูล, ระบบชำระเงิน, `login.html`, `login.js` และ `public/p12/`
- คงโครงหน้า โทนเขียว และฟอนต์ Sarabun เดิม ใช้ตัวแปรสีที่มีอยู่ ไม่เพิ่มสีใหม่
- ห้ามใส่ตัวเลขหรือรีวิวที่แต่งขึ้นเอง
- ชื่อร้านและเหตุผลใส่ด้วย `textContent` เท่านั้น
- ปุ่มสูงอย่างน้อย 44px, คอนทราสต์อย่างน้อย 4.5:1, axe = 0
- บัญชีทดสอบชื่อ `zz-…@example.invalid` และลบใน `finally` ห้ามใช้หรือลบแถวจริง ห้ามพิมพ์ token หรือรหัสผ่านออกมา
- ไฟล์ชั่วคราวอยู่ใน `/private/tmp/claude-501/s/202306392693/scratchpad` เท่านั้น

## Review Focus

ทุกข้อมี test อยู่ใน Task 2

1. **ผู้ดูแลอนุมัติร้านแล้ว แต่เครื่องยังจำว่าเป็นผู้ซื้อ:** ต้องเห็น "ไปที่แดชบอร์ดร้านค้า"
2. **เซสชันหมดอายุ:** ปุ่มต้องกลับเป็น "สมัครเปิดร้าน"
3. **โหลดสถานะไม่ได้ แต่ในเครื่องมีสถานะเก่าค้างอยู่** (`saveSession` เก็บ `store_application` ลง localStorage ด้วย): ห้ามแสดงสถานะเก่า
4. **เหตุผลที่ไม่ผ่านเป็นค่าว่าง มีเครื่องหมาย HTML หรือยาวถึง 500 ตัวอักษร:** ข้อความไม่จบด้วย ":" ลอยๆ ไม่ถูกอ่านเป็น HTML และไม่ล้นจอ
5. **เน็ตช้า:** ก่อนข้อมูลกลับมา ปุ่มต้องเป็น "เปิดร้านด้วยบัญชีนี้" และกดได้ทันที

---

### Task 1: เนื้อหาและลิงก์ใน footer

**Files:**
- Modify: `public/sell.html` (ขั้นตอนที่ 1, 3, 4 และคำถามที่พบบ่อย)
- Modify: `public/css/sell.css`
- Modify: `public/products.html`, `public/stores.html` (footer คอลัมน์ "ชุมชนตลาดใจ")
- Create: `tests/sell-page.test.js`

**Interfaces:**
- Produces: `tests/sell-page.test.js` ซึ่ง Task 2 จะเพิ่ม test ต่อท้าย

- [ ] **Step 1: สร้าง branch**

Run: `git switch -c sell-page-update`

- [ ] **Step 2: เขียน test ที่ยังไม่ผ่าน**

```js
const page = f => fs.readFileSync(path.join(__dirname, '../public', f), 'utf8');
const steps = () => [...page('sell.html').matchAll(/<li class="sell-step">([\s\S]*?)<\/li>/g)].map(m => m[1]);

test('the steps cover both ways to open a store', () => {
    const [account, docs, wait, sell] = steps();
    assert.equal(steps().length, 4);
    assert.match(account, /ยังไม่มีบัญชี/);
    assert.match(account, /มีบัญชีผู้ซื้ออยู่แล้ว/);
    assert.match(account, /Google, Facebook หรือ LINE/);
    assert.match(docs, /บัตรประจำตัวคนพิการ/);
    assert.match(wait, /ยังเข้าสู่ระบบไม่ได้/);
    assert.match(wait, /ยังซื้อสินค้าได้ตามปกติ/);
    assert.match(sell, /บัญชีที่ใช้สมัคร/);
    assert.doesNotMatch(sell, /อีเมลและรหัสผ่าน/);
});

test('the questions say how to use a Google, Facebook or LINE account', () => {
    assert.match(page('sell.html'), /<summary>สมัครด้วย Google, Facebook หรือ LINE ได้ไหม/);
});

test('footers that offer seller sign-up also link to the guide', () => {
    for (const f of ['index.html', 'sell.html', 'products.html', 'stores.html']) {
        const footer = page(f).slice(page(f).indexOf('<footer'));
        assert.match(footer, /href="\/sell\.html"[^>]*>วิธีเปิดร้านกับตลาดใจ</, f);
    }
});
```

- [ ] **Step 3: รันให้เห็นว่าไม่ผ่าน**

Run: `node --test tests/sell-page.test.js`
Expected: ไม่ผ่านทั้ง 3 ข้อ (ไม่พบ "ยังไม่มีบัญชี", ไม่พบคำถามใหม่, `products.html` ไม่มีลิงก์)

- [ ] **Step 4: แก้ขั้นตอนใน `public/sell.html`** ใช้ข้อความนี้ (ขั้นตอนที่ 2 คงเดิม)

| ขั้น | หัวข้อ | ข้อความ (แต่ละบรรทัดคือหนึ่ง `<p>`) |
|---|---|---|
| 1 | สมัครหรือเข้าสู่ระบบ | `<strong>ยังไม่มีบัญชี:</strong> ในหน้าสมัครสมาชิก เลือก "ช่างฝีมือ / องค์กร" แล้วกรอกอีเมล รหัสผ่าน และชื่อร้าน จะใส่เป้าหมายที่อยากพัฒนาไว้ด้วยก็ได้`<br>`<strong>มีบัญชีผู้ซื้ออยู่แล้ว</strong> (รวมบัญชีที่ใช้ Google, Facebook หรือ LINE): เข้าสู่ระบบ แล้วกลับมากด "เปิดร้านด้วยบัญชีนี้" ในหน้านี้ ไม่ต้องสมัครใหม่` |
| 3 | รอผู้ดูแลระบบอนุมัติ | `<strong>บัญชีที่สมัครใหม่:</strong> ยังเข้าสู่ระบบไม่ได้จนกว่าจะอนุมัติ ถ้าไม่ผ่าน คุณจะเห็นเหตุผลตอนเข้าสู่ระบบ`<br>`<strong>บัญชีผู้ซื้อเดิม:</strong> ยังซื้อสินค้าได้ตามปกติ เราจะแจ้งผลผ่านการแจ้งเตือน และดูสถานะได้ในหน้าโปรไฟล์` |
| 4 | เข้าสู่ระบบแล้วลงสินค้า | `เมื่ออนุมัติแล้ว เข้าสู่ระบบด้วยบัญชีที่ใช้สมัคร เล่าเรื่องราวของร้าน และลงสินค้าชิ้นแรกได้จากแดชบอร์ดร้านค้า` |

เพิ่ม `.sell-step p + p { margin-top: .6rem; }` ใน `public/css/sell.css`

- [ ] **Step 5: เพิ่มคำถามเป็นข้อแรกใน `.sell-faq`** ใช้โครง `<details>` และไอคอนเดียวกับข้ออื่น

คำตอบ: `ได้ แต่ฟอร์มสมัครแบบช่างฝีมือใช้อีเมลกับรหัสผ่านเท่านั้น ถ้าอยากใช้บัญชี Google, Facebook หรือ LINE ให้เข้าสู่ระบบด้วยบัญชีนั้นก่อน แล้วเปิดร้านจากบัญชีเดียวกัน ระหว่างรอผู้ดูแลตรวจสอบยังซื้อสินค้าได้ตามปกติ`

- [ ] **Step 6: เพิ่ม `<li><a href="/sell.html">วิธีเปิดร้านกับตลาดใจ</a></li>`** ก่อนลิงก์สมัครผู้ขายใน footer ของ `products.html` และ `stores.html`

- [ ] **Step 7: รันให้ผ่าน**

Run: `node --test tests/sell-page.test.js tests/accessible-pages.test.js`
Expected: ผ่านทุกข้อ

---

### Task 2: ปุ่มสมัครเปลี่ยนตามสถานะบัญชี

**Files:**
- Modify: `public/js/sell.js` (แทน `showSellerShortcut`)
- Modify: `public/sell.html` (ที่แสดงสถานะ ต่อจาก `.hero-actions`)
- Modify: `public/css/sell.css`
- Test: `tests/sell-page.test.js`

**Interfaces:**
- Consumes (มีอยู่แล้วใน `public/js/auth.js`):
  - `Auth.isLoggedIn(): boolean`
  - `Auth.getUser(): object|null`
  - `Auth.checkCurrentUser(): Promise<user|null>` คืน `null` เมื่อโหลดไม่ได้ และถ้าเซสชันหมดอายุจะล้างผู้ใช้ในเครื่องให้
  - `user.store_application`: `{status, store_name, rejection_reason} | null`
- Produces: element `#sell-application-status`

- [ ] **Step 1: เขียน test ที่ยังไม่ผ่าน**

สร้าง `setup({ local, me })` ในไฟล์ test โดยรัน `sell.js` ใน `vm` แบบเดียวกับ `tests/home-search.test.js`
- `local` คือผู้ใช้ในเครื่อง (`null` = ไม่ได้เข้าสู่ระบบ)
- `me` คือฟังก์ชันที่ใช้แทน `checkCurrentUser` และรับ `session` ที่มี `session.user` ให้แก้ค่าได้ ค่าเริ่มต้นคืนผู้ใช้เดิม
- คืน `{ links, status, calls, settle }` โดย `links` คือลิงก์จำลอง 2 ตัวที่เริ่มจากข้อความและ href เดิม, `status` คือ `#sell-application-status`, `calls` คือ array ที่เพิ่มหนึ่งรายการทุกครั้งที่เรียก `checkCurrentUser`, `settle()` รอ promise ให้จบ

```js
const SIGNUP = '/login.html?tab=register&role=seller';
const buyer = application => ({ id: 9, role: 'buyer', store_application: application });
const shows = (s, text, href, note = '') => {
    assert.deepEqual(s.links.map(l => [l.textContent, l.href]), [[text, href], [text, href]]);
    assert.equal(s.status.textContent, note);
};

test('a visitor, a seller and an admin are not asked for an application status', async () => {
    for (const [local, text, href] of [
        [null, 'สมัครเปิดร้าน', SIGNUP],
        [{ id: 1, role: 'admin' }, 'สมัครเปิดร้าน', SIGNUP],
        [{ id: 2, role: 'seller' }, 'ไปที่แดชบอร์ดร้านค้า', '/seller-dashboard.html']
    ]) { const s = setup({ local }); await s.settle(); shows(s, text, href); assert.equal(s.calls.length, 0); }
});

test('a buyer without an application opens a store with this account', async () => {
    const s = setup({ local: buyer(), me: async () => buyer(null) }); await s.settle();
    shows(s, 'เปิดร้านด้วยบัญชีนี้', SIGNUP);
});

test('a waiting application shows its status instead of the form', async () => {
    const s = setup({ local: buyer(), me: async () => buyer({ status: 'pending', store_name: 'ร้าน <b>ไผ่</b>' }) }); await s.settle();
    shows(s, 'ดูสถานะคำขอในหน้าโปรไฟล์', '/profile.html', 'คำขอเปิดร้าน "ร้าน <b>ไผ่</b>" กำลังรอผู้ดูแลตรวจสอบ ระหว่างนี้ยังซื้อสินค้าได้ตามปกติ');
});

test('a refused application shows the reason, and no loose colon without one', async () => {
    for (const [reason, note] of [['เอกสารไม่ชัดเจน', 'คำขอเปิดร้านไม่ผ่านการอนุมัติ: เอกสารไม่ชัดเจน'], [null, 'คำขอเปิดร้านไม่ผ่านการอนุมัติ']]) {
        const s = setup({ local: buyer(), me: async () => buyer({ status: 'rejected', store_name: 'x', rejection_reason: reason }) }); await s.settle();
        shows(s, 'แก้ไขและส่งคำขออีกครั้ง', SIGNUP, note);
    }
});

test('a store approved since the last visit leads to the dashboard', async () => {
    const s = setup({ local: buyer(), me: async () => ({ id: 9, role: 'seller' }) }); await s.settle();
    shows(s, 'ไปที่แดชบอร์ดร้านค้า', '/seller-dashboard.html');
});

test('before the answer, and when it fails, an old saved status is not shown', async () => {
    const s = setup({ local: buyer({ status: 'pending', store_name: 'เก่า' }), me: async () => null });
    shows(s, 'เปิดร้านด้วยบัญชีนี้', SIGNUP);
    await s.settle();
    shows(s, 'เปิดร้านด้วยบัญชีนี้', SIGNUP);
});

test('an expired session goes back to the visitor button', async () => {
    const s = setup({ local: buyer(), me: async session => { session.user = null; return null; } }); await s.settle();
    shows(s, 'สมัครเปิดร้าน', SIGNUP);
});

test('the status place is announced and stays in the page', () => {
    assert.match(page('sell.html'), /<div[^>]*id="sell-application-status"[^>]*role="status"[^>]*><\/div>/);
    assert.doesNotMatch(page('sell.html'), /id="sell-application-status"[^>]*hidden/);
});
```

- [ ] **Step 2: รันให้เห็นว่าไม่ผ่าน**

Run: `node --test tests/sell-page.test.js`
Expected: test ของผู้ซื้อทุกข้อและที่แสดงสถานะไม่ผ่าน (ปุ่มยังเป็น "สมัครเปิดร้าน") ส่วนข้อผู้เยี่ยมชม/ผู้ขาย/ผู้ดูแลอาจผ่านอยู่แล้ว เพราะเป็นพฤติกรรมเดิมที่ต้องคงไว้

- [ ] **Step 3: เพิ่มที่แสดงสถานะ** `<div id="sell-application-status" class="sell-application-status" role="status"></div>` ต่อจาก `.hero-actions`

ห้ามใช้ `hidden` เพราะโปรแกรมอ่านหน้าจอต้องเห็นพื้นที่นี้ก่อนข้อความมา ใน `sell.css` ใส่ `color: var(--color-on-photo)`, `max-width: 540px`, `overflow-wrap: anywhere` และปรับระยะเฉพาะ `:not(:empty)` ให้ข้อความอยู่ชิดใต้ปุ่ม ตอนว่างระยะของหน้าต้องเท่าเดิม

- [ ] **Step 4: เขียน `showSignupState(user, application)` และ `loadSignupState()` ใน `public/js/sell.js`** แทน `showSellerShortcut`

- `showSignupState(user: object|null, application: object|null): void` ตั้งข้อความและ `href` ของทุก `[data-sell-signup]` และตั้ง `textContent` ของ `#sell-application-status` ตามตารางใน spec สถานะอื่นนอกจาก `pending` และ `rejected` ให้ถือว่าไม่มีคำขอ (เหมือน `profile.js`)
- `loadSignupState(): Promise<void>`
  1. ผู้ใช้ปัจจุบันคือ `Auth.isLoggedIn() ? Auth.getUser() : null` แสดงทันทีโดยส่ง `application` เป็น `null`
  2. ถ้าเป็นผู้ซื้อ เรียก `Auth.checkCurrentUser()`
  3. ได้ผู้ใช้กลับมา: แสดงใหม่ด้วย `store_application` ของคำตอบนั้น
  4. ได้ `null`: อ่านผู้ใช้ปัจจุบันอีกครั้ง แล้วแสดงโดยส่ง `application` เป็น `null`

- [ ] **Step 5: รันให้ผ่าน**

Run: `node --test tests/sell-page.test.js` แล้ว `npm test`
Expected: ผ่านทั้งหมด (ก่อนเริ่มงานนี้มี 152 ข้อ)

---

### Task 3: ตรวจบนเว็บจริง

**Files:**
- Modify (ไม่อยู่ใน git): `/private/tmp/claude-501/s/202306392693/scratchpad/sell-test.js`

**Interfaces:**
- Consumes: ปุ่ม `[data-sell-signup]` และ `#sell-application-status` จาก Task 2

- [ ] **Step 1: บันทึกฐานข้อมูลก่อนทดสอบ** นับแถว `users`, `stores`, `notifications`, `admin_actions` และผู้ใช้ `zz-%`

- [ ] **Step 2: เพิ่มกรณีใน `sell-test.js`** สร้างบัญชี `zz-sell-…` ด้วย SQL และลบใน `finally`

| กรณี | ต้องเห็น |
|---|---|
| ผู้ซื้อไม่มีคำขอ | "เปิดร้านด้วยบัญชีนี้" กดแล้วเจอฟอร์มเปิดร้านที่ไม่มีช่องอีเมลและรหัสผ่าน |
| ผู้ซื้อ `pending` | ปุ่มไป `/profile.html` ชื่อร้านตรงกับที่หน้าโปรไฟล์แสดง |
| ผู้ซื้อ `rejected` เหตุผลยาว 500 ตัวอักษรไม่เว้นวรรค | แสดงเหตุผลครบ ไม่ล้นจอ |
| ในเครื่องเป็นผู้ซื้อ แต่ฐานข้อมูลเป็นผู้ขายที่อนุมัติแล้ว | "ไปที่แดชบอร์ดร้านค้า" |
| `/api/auth/me` ตอบ 500 | "เปิดร้านด้วยบัญชีนี้" ไม่มีข้อความสถานะ |
| token ใช้ไม่ได้ | "สมัครเปิดร้าน" |

กรณี `pending` และ `rejected` ตรวจที่ 375, 768, 1440px × ปกติ, ตัวใหญ่มาก, คอนทราสต์สูง: axe = 0, ไม่ล้นจอ, ปุ่ม ≥ 44px, ไปถึงปุ่มและกดด้วยคีย์บอร์ดได้ และเก็บภาพหน้าจอ กรณีผู้เยี่ยมชมในไฟล์เดิมครอบคลุมเนื้อหาใหม่ทั้ง 9 แบบอยู่แล้ว

- [ ] **Step 3: รันและเปิดดูภาพ**

Run: `node sell-test.js` ใน scratchpad
Expected: ไม่มี FAIL ในภาพ ข้อความสถานะอยู่ชิดใต้ปุ่มและอ่านออกบนรูปพื้นหลัง

- [ ] **Step 4: ตรวจของเดิม**

Run: `npm test`, `node scripts/check-contrast.js` และใน scratchpad `node acc.js`, `node acc5.js`, `node tab.js`, `node anim.js`
Expected: ผ่านเท่าเดิม ข้อเดียวที่รู้อยู่แล้วคือ `tab.js` "log: more rows, focus on the first new one 14"

- [ ] **Step 5: เทียบฐานข้อมูลกับ Step 1** ทุกตัวเลขต้องเท่าเดิม และผู้ใช้ `zz-%` เป็น 0 แล้วรัน `git status --short` ต้องมีเฉพาะไฟล์ในแผนนี้ spec แผนนี้ และ `public/p12/`
