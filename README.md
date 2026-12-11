# ตลาดใจ: ตลาดกลางออนไลน์เพื่อผู้ที่มีความพิการ

**แพลตฟอร์มตลาดกลางออนไลน์สำหรับส่งเสริมการจำหน่ายสินค้าและสร้างรายได้ให้แก่ผู้พิการ**
Inclusive Handicraft Marketplace for People with Disabilities (IT 2569/WEB06)
สาขาวิชาวิทยาการคอมพิวเตอร์ วิทยาลัยการคอมพิวเตอร์ มหาวิทยาลัยขอนแก่น

เว็บตลาดออนไลน์ที่ให้ช่างฝีมือผู้ที่มีความพิการ (และองค์กรที่ทำงานร่วมกับผู้ที่มีความพิการ) เปิดร้านขายงานฝีมือ
พร้อมเล่าเรื่องราวของชิ้นงาน ผู้ซื้อสนับสนุนได้ทั้งการซื้อสินค้าและเงินสมทบเพื่อพัฒนาอาชีพ
ทั้งเว็บออกแบบตามมาตรฐาน **WCAG 2.1 ระดับ AA**

---

## สารบัญ

1. [เริ่มใช้งานใน 5 นาที](#1-เริ่มใช้งานใน-5-นาที)
2. [บัญชีทดลอง](#2-บัญชีทดลอง)
3. [ตั้งค่าไฟล์ .env](#3-ตั้งค่าไฟล์-env)
4. [ฐานข้อมูล](#4-ฐานข้อมูล)
5. [โครงสร้างโปรเจกต์](#5-โครงสร้างโปรเจกต์)
6. [หน้าเว็บทั้งหมด](#6-หน้าเว็บทั้งหมด)
7. [ระบบช่วยการเข้าถึง (Accessibility)](#7-ระบบช่วยการเข้าถึง-accessibility)
8. [ความสามารถหลักของระบบ](#8-ความสามารถหลักของระบบ)
9. [การทดสอบ](#9-การทดสอบ)
10. [ปัญหาที่พบบ่อย](#10-ปัญหาที่พบบ่อย)

---

## 1. เริ่มใช้งานใน 5 นาที (Docker)

วิธีหลักของโปรเจกต์คือ Docker: คำสั่งเดียวได้ทั้งเว็บ ฐานข้อมูล MariaDB 10.11 และ phpMyAdmin ไม่ต้องติดตั้ง Node.js หรือ XAMPP เอง

### สิ่งที่ต้องมี

| โปรแกรม | จำเป็นไหม | หมายเหตุ |
|---|---|---|
| [Docker Desktop](https://www.docker.com/products/docker-desktop/) | จำเป็น | macOS: ถ้าโปรเจกต์อยู่ใน Desktop/Documents ต้องอนุญาตให้ Docker เข้าถึงโฟลเดอร์นั้น (System Settings → Privacy & Security → Files and Folders → Docker) |
| Google Chrome หรือ Microsoft Edge | แนะนำ | ใช้ทดสอบการสั่งงานด้วยเสียง |

### ขั้นตอน

```bash
# 1. ดาวน์โหลดโปรเจกต์
git clone https://github.com/ReaLisTix0822/Final-Project.git
cd Final-Project

# 2. สร้างไฟล์ตั้งค่าจากตัวอย่าง (Windows ใช้: copy .env.example .env)
cp .env.example .env
#    แล้วใส่ค่าสุ่มให้ JWT_SECRET, MARIADB_ROOT_PASSWORD และ DB_PASSWORD (สร้างค่าละครั้งด้วยคำสั่งนี้)
#    node -e "console.log(require('crypto').randomBytes(24).toString('hex'))"
#    หรือถ้าไม่มี Node: openssl rand -hex 24

# 3. เปิดทั้งระบบ (ครั้งแรกจะดาวน์โหลดและ build นานหน่อย)
docker compose up -d
```

| เปิดที่ | คืออะไร |
|---|---|
| http://localhost:3000 | เว็บไซต์ |
| http://localhost:8080 | phpMyAdmin (เข้าเป็น root ให้อัตโนมัติ เปิดได้จากเครื่องตัวเองเท่านั้น) |
| `127.0.0.1:3307` | ต่อฐานข้อมูลจากโปรแกรมในเครื่อง (ผู้ใช้/รหัสผ่านตาม `.env`) |

ครั้งแรกที่เปิด ระบบจะ**สร้างตารางและข้อมูลตัวอย่างให้อัตโนมัติ** ดูว่าพร้อมหรือยังด้วย `docker compose logs -f app`:

```
✅ [Database] Connected successfully to MySQL (db:3306/inclusive_marketplace)
🌟 Inclusive Marketplace Server running on port 3000
```

### คำสั่งที่ใช้บ่อย

| คำสั่ง | ทำอะไร |
|---|---|
| `docker compose up -d` | เปิดทั้งระบบ |
| `docker compose down` | ปิดทั้งระบบ (ข้อมูลยังอยู่ใน volume `db-data`) |
| `docker compose logs -f app` | ดู log ของเว็บ |
| `docker compose restart app` | รีสตาร์ทเว็บ (ปกติแก้โค้ดแล้วรีสตาร์ทเองอยู่แล้ว) |
| `docker compose up -d --build -V app` | หลังแก้ `package.json` (ติดตั้งแพ็กเกจใหม่) |
| `docker compose exec db sh -c 'mariadb -uroot -p"$MARIADB_ROOT_PASSWORD" inclusive_marketplace'` | เปิด MySQL console |

ทางลัดผ่าน npm: `npm run docker:up`, `docker:down`, `docker:logs`, `docker:restart`, `docker:ps` (ทำงานเหมือนคำสั่งในตาราง)

> **อย่าใช้ `docker compose down -v`** เว้นแต่ตั้งใจล้างฐานข้อมูลทิ้งทั้งหมด (`-v` ลบ volume ที่เก็บข้อมูล)

- โค้ดในเครื่องถูกต่อเข้า container โดยตรง แก้ไฟล์แล้วเซิร์ฟเวอร์รีสตาร์ทเอง (`node --watch`)
- ไฟล์อัปโหลด (`public/uploads/`, `private-uploads/`) อยู่บนเครื่องของคุณ ไม่หายเมื่อปิด container
- ใน Docker ถ้าต่อฐานข้อมูลไม่ได้ เว็บจะรอประมาณ 1 นาที แล้วหยุดพร้อมข้อความ error แทนที่จะแอบใช้ SQLite

### ไม่ใช้ Docker (ทางเลือกสำรอง)

ต้องมี [Node.js](https://nodejs.org) 18 ขึ้นไป (ทดสอบกับ Node 22) และจะใช้ MySQL/MariaDB ในเครื่อง (เช่น XAMPP) หรือไม่ก็ได้

1. ใน `.env` ตั้ง `DB_USER` / `DB_PASSWORD` ให้ตรงกับ MySQL ในเครื่อง (XAMPP: `root` และรหัสผ่านว่าง)
2. `npm install` แล้ว `npm start` จากนั้นเปิด http://localhost:3000

ถ้าเชื่อมต่อ MySQL ไม่ได้ จะเห็น `MySQL not reachable locally ... Using embedded SQLite` และข้อมูลจะไปอยู่ในไฟล์ `db/marketplace.sqlite` แทน

---

## 2. บัญชีทดลอง

หน้า **เข้าสู่ระบบ** มีปุ่มเข้าสู่ระบบด่วน (เปิดอยู่เมื่อ `DEMO_MODE=true`) หรือพิมพ์เองตามตารางนี้

| บทบาท | อีเมล | รหัสผ่าน | ใช้ทดลองอะไร |
|---|---|---|---|
| ผู้ดูแลระบบ | `admin@inclusive-market.org` | `admin123` | ภาพรวมการขาย อนุมัติร้านค้า จัดการสมาชิก สินค้า รีวิว เรื่องร้องเรียน แคมเปญ |
| ผู้ซื้อ / ผู้สนับสนุน | `buyer.anurak@gmail.com` | `password123` | ค้นหา ตะกร้า สั่งซื้อ เงินสมทบ ติดตามพัสดุ ระบบจับคู่ร้าน |
| ผู้ขาย: ผู้บกพร่องทางสายตา | `somchai.blindcraft@gmail.com` | `password123` | ร้านแสงสว่างจักสาน (งานจักสานผักตบชวา) |
| ผู้ขาย: ผู้บกพร่องทางการได้ยิน | `wilai.deafcraft@gmail.com` | `password123` | ร้านทอมือยินดี (ผ้าไหมและขนมไทย) |
| ผู้ขาย: ผู้บกพร่องทางร่างกาย | `ekkachai.woodart@gmail.com` | `password123` | ร้านเอกชัยศิลป์ไม้ (งานไม้และเครื่องหนัง) |
| ผู้ขาย: องค์กร | `nattapong.artheart@gmail.com` | `password123` | ร้านโลกสดใสด้วยใจศิลป์ (องค์กรที่ขายผลงานของเยาวชนออทิสติก) |

> กลุ่มผู้ขาย "ผู้ที่มีความบกพร่องทางสติปัญญาและการเรียนรู้" ถูกปิดแล้ว เพราะกลุ่มนี้ลงขายเองไม่ได้
> ผลงานของพวกเขาขายผ่านร้านขององค์กรแทน ส่วนการใช้งานในฐานะผู้ซื้อยังทำได้ตามปกติ

---

## 3. ตั้งค่าไฟล์ .env

ไฟล์ `.env` **ไม่ถูกอัปขึ้น GitHub** (มีอยู่ใน `.gitignore`) ทุกคนต้องสร้างเองจาก `.env.example`

| ตัวแปร | ค่าเริ่มต้น | ความหมาย |
|---|---|---|
| `PORT` | `3000` | พอร์ตของเว็บ |
| `NODE_ENV` | `development` | ตั้งเป็น `production` ตอนขึ้นระบบจริง (ปิดตัวดูฐานข้อมูล และบังคับ `JWT_SECRET`) |
| `JWT_SECRET` | (ว่าง) | ใช้เซ็น token เข้าสู่ระบบ ต้องเป็นค่าสุ่มยาวอย่างน้อย 32 ตัวอักษร |
| `MARIADB_ROOT_PASSWORD` | (ว่าง) | รหัสผ่าน root ของฐานข้อมูลใน Docker (ใช้กับ phpMyAdmin และ MySQL console) |
| `DB_USER` `DB_PASSWORD` `DB_NAME` | `taladjai` (ว่าง) `inclusive_marketplace` | บัญชีที่เว็บใช้ต่อฐานข้อมูล Docker สร้างให้ตามค่านี้ตอนเปิดครั้งแรก |
| `DB_HOST` `DB_PORT` | `localhost` `3306` | ใช้เมื่อไม่ได้รันผ่าน Docker (ใน Docker ถูกตั้งเป็น `db` `3306` ให้อัตโนมัติ) |
| `DEMO_MODE` | `true` | แสดงปุ่มบัญชีทดลองในหน้าเข้าสู่ระบบ (ปิดเมื่อใช้งานจริง) |
| `GEMINI_API_KEY` | (ว่าง) | ไม่บังคับ: แชทบอทน้องใจดีและผู้ช่วย AI ถ้าไม่ใส่ ระบบตอบด้วยคำตอบสำรองในเครื่อง ขอคีย์ฟรีที่ [Google AI Studio](https://aistudio.google.com/apikey) |
| `GEMINI_MODEL` `GEMINI_CAPTION_MODEL` | `gemini-3.6-flash` | ชื่อโมเดล Gemini ที่ใช้ |
| `TRELLIS_API_KEY` `TRELLIS_ENDPOINT` | (ว่าง) | ไม่บังคับ: สร้างโมเดล 3D จากรูปสินค้า |

> **ห้ามใส่คีย์จริงลงใน `.env.example`** และห้าม commit ไฟล์ `.env`

---

## 4. ฐานข้อมูล

### ระบบเลือกฐานข้อมูลให้เอง

ตอนเปิดเซิร์ฟเวอร์ `config/database.js` จะทำตามลำดับนี้

1. ลองเชื่อมต่อ MySQL ตามค่าใน `.env` ถ้าสำเร็จจะสร้างฐานข้อมูลให้ (ถ้ายังไม่มี) แล้วรัน `db/schema.sql`
2. ถ้าเชื่อมต่อไม่ได้ จะใช้ SQLite ที่ไฟล์ `db/marketplace.sqlite` และรัน `db/schema.sqlite.sql`
3. ถ้ายังไม่มีข้อมูล จะใส่ข้อมูลตัวอย่างจาก `db/seed.js`
4. เพิ่มคอลัมน์ที่ขาดให้อัตโนมัติ (ปลอดภัย รันซ้ำได้ ไม่ลบข้อมูล)

ดังนั้น**ติดตั้งใหม่ไม่ต้องรัน migration เอง**

### ถ้ามีฐานข้อมูลเก่าอยู่แล้ว

ไฟล์ใน `db/migrations/` ใช้ปรับฐานข้อมูลที่สร้างไว้ก่อนหน้าให้ตรงกับโค้ดล่าสุด รันตามลำดับชื่อไฟล์ (รันซ้ำได้ ไม่ลบข้อมูล):

```bash
# Docker
docker compose exec -T db sh -c 'mariadb -uroot -p"$MARIADB_ROOT_PASSWORD" inclusive_marketplace' < db/migrations/20261028_accessibility_line_height.sql

# XAMPP บน macOS (Windows: C:\xampp\mysql\bin\mysql.exe)
/Applications/XAMPP/xamppfiles/bin/mysql -uroot inclusive_marketplace < db/migrations/20261028_accessibility_line_height.sql
```

| ไฟล์ | ทำอะไร |
|---|---|
| `2026-10-15-pdpa-consent.sql` | ความยินยอมเก็บข้อมูลความพิการ (PDPA มาตรา 26) และการปิดบัญชี |
| `2026-10-18-*.sql` | แก้ข้อมูลตัวอย่าง และผูกโมเดล 3D กับสินค้า |
| `20261019_align_32_tables*.sql` | ปรับให้ตรงกับการออกแบบ 32 ตารางในรายงาน (คำอธิบายใน `20261019_align_32_tables.md`) |
| `20261022_watermarked_images_placeholder.sql` | ซ่อนรูปสินค้าที่มีลายน้ำของเว็บอื่น ใช้รูปชั่วคราวแทน (ไม่ลบไฟล์) |
| `20261027_accessibility_settings_columns.sql` | เก็บการตั้งค่าช่วยการเข้าถึงทุกตัวลงบัญชีผู้ใช้ |
| `20261027_close_intellectual_seller_group.sql` | ปิดกลุ่มผู้ขายบกพร่องทางสติปัญญา ย้ายร้านไปกลุ่มองค์กร |
| `20261027_accessibility_tooltips.sql` | ตัวเลือก "คำอธิบายปุ่ม (Tooltips)" แทนโหมดเข้าใจง่าย |
| `20261028_accessibility_line_height.sql` | ตัวเลือก "ระยะห่างบรรทัด" |

### ดูข้อมูลในฐานข้อมูล

- **phpMyAdmin**: http://localhost:8080 (Docker) หรือ http://localhost/phpmyadmin (XAMPP)
- **คำสั่ง**: `npm run view-db` หรือ `node view-db.js products`
- **ในเว็บ**: เข้าสู่ระบบเป็นผู้ดูแลระบบ แล้วเปิด http://localhost:3000/db-viewer.html

### สำรองและย้ายข้อมูล

```bash
# สำรองฐานข้อมูลใน Docker (โฟลเดอร์ db/backups/ ไม่ขึ้น Git เพราะมีข้อมูลผู้ใช้)
docker compose exec -T db sh -c 'mariadb-dump -uroot -p"$MARIADB_ROOT_PASSWORD" --single-transaction --triggers inclusive_marketplace' > db/backups/backup-$(date +%Y%m%d).sql

# ย้ายข้อมูลจาก XAMPP เข้า Docker (เปิด MySQL ใน XAMPP ก่อน และ docker compose up -d db)
/Applications/XAMPP/xamppfiles/bin/mysqldump -uroot --single-transaction --triggers --skip-routines --default-character-set=utf8mb4 inclusive_marketplace > db/backups/xampp.sql
docker compose exec -T db sh -c 'mariadb -uroot -p"$MARIADB_ROOT_PASSWORD" inclusive_marketplace' < db/backups/xampp.sql
```

### ข้อควรรู้

- XAMPP บางเวอร์ชันสร้าง stored procedure ไม่ได้ (ตาราง `mysql.proc` เก่า) migration ทุกไฟล์จึงไม่ใช้ stored procedure (MariaDB ใน Docker ไม่มีปัญหานี้ แต่ให้คงแนวทางเดิมไว้เพื่อให้ทั้งสองแบบใช้ได้)
- ไฟล์ที่ผู้ใช้อัปโหลด (`public/uploads/`) และเอกสารยืนยันตัวตนผู้ขาย (`private-uploads/`) **ไม่อยู่ใน Git**
  รูปสินค้าในข้อมูลตัวอย่างจึงมาจาก `public/images/` และลิงก์ภายนอก ถ้ารูปไหนหาไม่เจอ หน้าเว็บจะแสดงรูปสำรองแทน

---

## 5. โครงสร้างโปรเจกต์

```
Final-Project/
├── docker-compose.yml        เปิดเว็บ + MariaDB + phpMyAdmin ด้วย docker compose up
├── Dockerfile                image ของเว็บ (Node 22)
├── server.js                 จุดเริ่มต้นของเซิร์ฟเวอร์ (Express) และการผูกเส้นทาง API ทั้งหมด
├── config/database.js        เชื่อมต่อ MySQL / SQLite สร้างตาราง ใส่ข้อมูลตัวอย่าง
├── middleware/auth.js        ตรวจ token (JWT) และสิทธิ์ตามบทบาท
├── routes/                   REST API แยกตามเรื่อง (/api/...)
│   ├── auth.js               สมัครสมาชิก เข้าสู่ระบบ บัญชีของฉัน ความยินยอม PDPA
│   ├── products.js stores.js สินค้าและร้านค้า
│   ├── orders.js cart.js     ตะกร้าและคำสั่งซื้อ
│   ├── admin.js              หน้าผู้ดูแลระบบ
│   ├── accessibilitySettings.js  บันทึกการตั้งค่าช่วยการเข้าถึงลงบัญชี
│   └── ...                   (ai, chatbot, matching, reviews, campaigns, notifications ฯลฯ)
├── services/                 โค้ดที่หลายเส้นทางใช้ร่วมกัน (Gemini, ความยินยอม, สถิติยอดขาย ฯลฯ)
├── db/
│   ├── schema.sql            โครงสร้างตาราง MySQL
│   ├── schema.sqlite.sql     โครงสร้างตาราง SQLite
│   ├── seed.js               ข้อมูลตัวอย่าง
│   └── migrations/           ไฟล์ปรับฐานข้อมูลเก่า (ดูหัวข้อ 4)
├── public/                   หน้าเว็บทั้งหมด (HTML, CSS, JavaScript ฝั่งเบราว์เซอร์ ไม่มีขั้นตอน build)
│   ├── *.html                หน้าเว็บ (ดูหัวข้อ 6)
│   ├── css/main.css          ชุดสีหลัก (CSS variables) และสไตล์ทั้งเว็บ
│   ├── css/accessibility.css โหมดคอนทราสต์สูง ขนาดตัวอักษร และตัวช่วยการเข้าถึงอื่น ๆ
│   ├── js/accessibility.js   เมนูช่วยการเข้าถึง เสียงอ่าน สั่งงานด้วยเสียง
│   ├── js/api.js auth.js     เรียก API และจัดการการเข้าสู่ระบบฝั่งเบราว์เซอร์
│   ├── models/               โมเดล 3D ของสินค้า (.glb)
│   └── videos/               วิดีโอเรื่องราวร้านค้า
├── scripts/check-contrast.js ตรวจค่าความต่างของสีในชุดสีทั้งหมด (WCAG)
├── tests/                    การทดสอบอัตโนมัติ (node:test)
└── tools/                    สคริปต์ Python ที่ใช้สร้างโมเดล 3D ของสินค้า
```

ไม่มี framework ฝั่งหน้าเว็บ (ไม่มี React / build step) แก้ไฟล์ใน `public/` แล้วรีเฟรชเบราว์เซอร์ได้เลย
ส่วนไฟล์ฝั่งเซิร์ฟเวอร์ (`server.js`, `routes/`, `services/`, `config/`) ต้องหยุดแล้วรัน `npm start` ใหม่ทุกครั้ง

---

## 6. หน้าเว็บทั้งหมด

| กลุ่ม | หน้า |
|---|---|
| ทุกคน | `index.html` หน้าแรก, `products.html` สินค้าทั้งหมด, `product-detail.html` รายละเอียดสินค้า (มีโมเดล 3D), `stores.html` ร้านค้า, `store-detail.html` หน้าร้าน, `campaigns.html` / `campaign-detail.html` กิจกรรมออกบูธ, `matching.html` จับคู่ผู้สนับสนุน, `login.html` เข้าสู่ระบบ / สมัครสมาชิก, `privacy.html` นโยบายความเป็นส่วนตัว |
| ผู้ซื้อ | `cart.html` ตะกร้า, `shipping.html` ที่อยู่จัดส่ง, `payment.html` ชำระเงิน, `payment-success.html`, `profile.html` บัญชีของฉันและติดตามพัสดุ, `favorites.html` รายการโปรด, `messages.html` ข้อความกับร้าน, `complaints.html` แจ้งเรื่องร้องเรียน |
| ผู้ขาย | `seller-dashboard.html` ศูนย์ผู้ขาย (ภาพรวม สินค้า คำสั่งซื้อ ผู้ติดตาม เป้าหมายระดมทุน โปรไฟล์ร้าน), `seller-order.html` รายละเอียดคำสั่งซื้อ, `product-add.html` เพิ่มสินค้า |
| ผู้ดูแลระบบ | `admin-dashboard.html` ภาพรวม, `admin-stores.html`, `admin-products.html`, `admin-users.html`, `admin-user-detail.html`, `admin-complaints.html`, `admin-reviews.html`, `admin-campaigns.html`, `admin-ai-settings.html`, `admin-profile.html`, `db-viewer.html` |

---

## 7. ระบบช่วยการเข้าถึง (Accessibility)

เปิด **เมนูช่วยการเข้าถึง** ได้จากแถบสีเขียวด้านบนของทุกหน้า หรือกด `Alt + A`
ถ้าเข้าสู่ระบบอยู่ ค่าที่ตั้งจะบันทึกลงบัญชี (ตาราง `accessibility_settings`) ใช้ได้ทุกเครื่อง
ถ้ายังไม่เข้าสู่ระบบ จะเก็บไว้ในเบราว์เซอร์

| หมวด | ตัวเลือก |
|---|---|
| ขนาดตัวอักษร | ปกติ 100% / ใหญ่ 125% / ใหญ่มาก 150% (ปุ่ม "ก ก ก" บนแถบด้านบนใช้ค่าเดียวกัน) |
| ระยะห่างบรรทัด | ปกติ / ห่าง (2.0 เท่า) / ห่างมาก (2.4 เท่าของขนาดตัวอักษร) |
| การแสดงผล | ปกติ / คอนทราสต์สูง (เหลือง-ดำ) / ขาวดำ |
| ช่วยการอ่าน | เน้นลิงก์, ระยะห่างตัวอักษร, ฟอนต์อ่านง่าย (Atkinson Hyperlegible + Noto Sans Thai Looped), เคอร์เซอร์ใหญ่, หยุดภาพเคลื่อนไหว, คำอธิบายปุ่ม (Tooltips) |
| เสียง | อ่านออกเสียงตามโฟกัส, หยุดเสียงอ่าน, สั่งงานด้วยเสียง (ภาษาไทย), ความเร็วเสียงอ่าน ช้า / ปกติ / เร็ว |

ปุ่มลัดคีย์บอร์ด: `Alt + A` เมนูช่วยการเข้าถึง · `Alt + S` หยุดเสียงอ่าน · `Alt + B` แชทบอท · `Alt + H` หน้าแรก · `Esc` ปิดเมนู

ตัวอย่างคำสั่งเสียง: "หน้าแรก", "ดูสินค้า", "ค้นหา กระเป๋า", "ร้านค้า", "ตะกร้า", "จับคู่", "แชทบอท", "สมัครสมาชิก", "สมัครเป็นผู้ขาย"

หลักที่ใช้ทั้งเว็บ:
- ทุกสีมาจาก CSS variables ใน `public/css/main.css` โหมดคอนทราสต์สูงเปลี่ยนแค่ค่าตัวแปรเหล่านี้ (`public/css/accessibility.css`)
- ข้อความทุกจุดต้องมีความต่างของสีอย่างน้อย 4.5:1 (ข้อความใหญ่ 3:1) ตรวจด้วย `node scripts/check-contrast.js`
- ปุ่มและช่องกรอกสูงอย่างน้อย 44px ใช้คีย์บอร์ดได้ทุกจุด และมีกรอบโฟกัสสีเหลืองชัดเจน
- สถานะไม่บอกด้วยสีอย่างเดียว (มีไอคอนหรือข้อความประกอบเสมอ)

---

## 8. ความสามารถหลักของระบบ

- **ผู้ซื้อ**: ค้นหาด้วยข้อความหรือเสียง, กรองตามประเภทความพิการของช่างฝีมือ, ดูสินค้าแบบ 3D, ตะกร้า, สั่งซื้อพร้อมเงินสมทบให้ร้าน, ติดตามพัสดุ, รีวิว, ติดตามร้าน, แชทกับร้าน, ระบบจับคู่ร้านที่ตรงกับความสนใจ
- **ผู้ขาย**: สมัครพร้อมแนบเอกสารยืนยันตัวตน (รอผู้ดูแลอนุมัติ), จัดการสินค้า, ให้ AI ช่วยเขียนเรื่องราวสินค้าและกรอกข้อมูลจากรูป, จัดการคำสั่งซื้อและเลขพัสดุ, ตั้งเป้าหมายระดมทุนพัฒนาอาชีพ, ดูยอดขายย้อนหลัง
- **ผู้ดูแลระบบ**: ภาพรวมยอดขาย, อนุมัติ / ระงับร้านค้า, จัดการสมาชิก สินค้า รีวิว เรื่องร้องเรียน และแคมเปญ, ตั้งค่า AI
- **การชำระเงินเป็นแบบจำลอง** (PromptPay QR / บัตร / เก็บเงินปลายทาง) **ไม่มีการตัดเงินจริง**
- **ความเป็นส่วนตัว (PDPA)**: ข้อมูลประเภทความพิการเก็บเฉพาะเมื่อผู้ขายยินยอมโดยชัดแจ้ง, ผู้ใช้ขอปิดบัญชีและลบข้อมูลได้เอง, รายละเอียดอยู่ในหน้า `privacy.html`

---

## 9. การทดสอบ

```bash
# การทดสอบอัตโนมัติ (ใช้ node:test ที่มากับ Node.js)
node --test tests/

# ตรวจค่าความต่างของสีทุกคู่ในชุดสี (โหมดปกติและคอนทราสต์สูง)
node scripts/check-contrast.js
```

> **หมายเหตุ:** ไฟล์ใน `tests/` บางส่วนยังเขียนไว้สำหรับโค้ดรุ่นก่อน
> (เช่น ฟังก์ชันกราฟยอดขายที่ย้ายไป `public/js/dashboard-overview.js`) จึงมีบางกรณีไม่ผ่าน ต้องปรับให้ตรงกับโค้ดปัจจุบัน

---

## 10. ปัญหาที่พบบ่อย

| อาการ | วิธีแก้ |
|---|---|
| `EADDRINUSE: address already in use :::3000` | มีเซิร์ฟเวอร์เปิดอยู่แล้ว ปิดตัวเก่า หรือเปลี่ยน `PORT` ใน `.env` |
| `docker compose up` แจ้งว่า `set MARIADB_ROOT_PASSWORD in .env` | ยังไม่ได้ใส่ `MARIADB_ROOT_PASSWORD`, `DB_USER` หรือ `DB_PASSWORD` ใน `.env` |
| `docker compose up` ค้าง หรือเว็บใน Docker หาไฟล์ไม่เจอ (macOS) | อนุญาตให้ Docker เข้าถึงโฟลเดอร์ที่เก็บโปรเจกต์: System Settings → Privacy & Security → Files and Folders → Docker แล้วรีสตาร์ท Docker Desktop |
| log ขึ้น `MySQL is required ... is not reachable` | container ฐานข้อมูลไม่ทำงาน ดู `docker compose ps` และ `docker compose logs db` |
| เปลี่ยน `DB_PASSWORD` แล้วเว็บต่อฐานข้อมูลไม่ได้ | Docker ใช้รหัสผ่านนี้แค่ตอนสร้างฐานข้อมูลครั้งแรก ต้องเปลี่ยนในฐานข้อมูลด้วย (`ALTER USER`) หรือใส่ค่าเดิมกลับ |
| เทอร์มินัลขึ้นว่าใช้ SQLite แทน MySQL (ไม่ใช้ Docker) | ยังไม่ได้เปิด MySQL ในเครื่อง หรือค่า `DB_*` ใน `.env` ไม่ตรง (ใช้ SQLite ต่อได้ แต่จะไม่เห็นข้อมูลใน phpMyAdmin) |
| `npm install` ติดที่ `sqlite3` | ติดตั้ง Node.js เวอร์ชัน LTS ล่าสุดแล้วลองใหม่ (sqlite3 ใช้ไฟล์ที่คอมไพล์ไว้แล้วของ Node LTS) |
| แชทบอทตอบสั้น ๆ แบบเดิมทุกครั้ง | ยังไม่ได้ใส่ `GEMINI_API_KEY` ระบบจึงใช้คำตอบสำรองในเครื่อง |
| ปุ่มบัญชีทดลองไม่ขึ้นในหน้าเข้าสู่ระบบ | ตั้ง `DEMO_MODE=true` ใน `.env` แล้วเปิดเซิร์ฟเวอร์ใหม่ |
| สั่งงานด้วยเสียงไม่ทำงาน | ใช้ Chrome หรือ Edge เปิดผ่าน `http://localhost` (หรือ https) และกด "อนุญาต" ไมโครโฟน |
| แก้ไฟล์ใน `routes/` แล้วไม่เห็นผล | Docker รีสตาร์ทให้เอง ถ้าไม่ใช้ Docker ต้องหยุดเซิร์ฟเวอร์ (Ctrl + C) แล้ว `npm start` ใหม่ |
| รูปที่เคยอัปโหลดหายหลัง clone | ไฟล์ใน `public/uploads/` ไม่อยู่ใน Git ต้องอัปโหลดใหม่ หน้าเว็บจะแสดงรูปสำรองแทนระหว่างนี้ |
