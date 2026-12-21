// npm run db:backup
// Saves the Docker database and the uploaded files to db/backups/<date-time>/ (not in Git: it holds personal data).
const { spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const BACKUPS = path.join(ROOT, 'db', 'backups');
// Folders that are not in Git, and so exist only on this computer
const UPLOADS = ['public/uploads', 'private-uploads'];

// Runs a shell command in the database container. The password stays inside the container.
function inDatabase(script, args = [], stdio = ['ignore', 'pipe', 'pipe']) {
    const result = spawnSync('docker', ['compose', 'exec', '-T', 'db', 'sh', '-c', script, 'sh', ...args], { cwd: ROOT, stdio });
    if (result.error) throw new Error(`เรียกใช้ Docker ไม่ได้: ${result.error.message}`);
    if (result.status !== 0) throw new Error(`คำสั่งฐานข้อมูลไม่สำเร็จ ตรวจว่าเปิดระบบแล้ว (npm run docker:up)\n${result.stderr || ''}`.trim());
    return result.stdout ? result.stdout.toString().trim() : '';
}

// A complete dump ends with "Dump completed"; returns the number of tables in it
function checkDump(file) {
    if (!fs.existsSync(file)) throw new Error(`ไม่พบไฟล์ ${file}`);
    const sql = fs.readFileSync(file, 'utf8');
    const tables = (sql.match(/^CREATE TABLE /gm) || []).length;
    if (!tables || !/^-- Dump completed/m.test(sql.slice(-200))) throw new Error(`ไฟล์สำรองไม่ครบ ใช้ไม่ได้: ${file}`);
    return tables;
}

function countFiles(dir) {
    return fs.readdirSync(dir, { withFileTypes: true, recursive: true }).filter(entry => entry.isFile()).length;
}

function backup(suffix = '') {
    const now = new Date();
    const two = n => String(n).padStart(2, '0');
    const stamp = `${now.getFullYear()}${two(now.getMonth() + 1)}${two(now.getDate())}-${two(now.getHours())}${two(now.getMinutes())}${two(now.getSeconds())}`;
    const folder = path.join(BACKUPS, stamp + suffix);
    const partial = `${folder}.partial`;        // gets its real name only when everything is in it
    fs.mkdirSync(partial, { recursive: true, mode: 0o700 });
    try {
        const file = path.join(partial, 'database.sql');
        const out = fs.openSync(file, 'w', 0o600);
        try {
            inDatabase('exec mariadb-dump -uroot -p"$MARIADB_ROOT_PASSWORD" --single-transaction --triggers --default-character-set=utf8mb4 "$MARIADB_DATABASE"', [], ['ignore', out, 'pipe']);
        } finally {
            fs.closeSync(out);
        }
        const tables = checkDump(file);
        let files = 0;
        for (const dir of UPLOADS) {
            const source = path.join(ROOT, dir);
            if (!fs.existsSync(source)) continue;
            const copy = path.join(partial, dir);
            fs.cpSync(source, copy, { recursive: true });
            if (countFiles(copy) !== countFiles(source)) throw new Error(`คัดลอกไฟล์ใน ${dir} ไม่ครบ`);
            files += countFiles(copy);
        }
        fs.renameSync(partial, folder);
        return { folder, tables, files };
    } catch (err) {
        fs.rmSync(partial, { recursive: true, force: true });
        throw err;
    }
}

module.exports = { ROOT, UPLOADS, inDatabase, checkDump, backup };

if (require.main === module) {
    try {
        const { folder, tables, files } = backup();
        console.log(`สำรองเรียบร้อย: ${tables} ตาราง และไฟล์อัปโหลด ${files} ไฟล์`);
        console.log(`อยู่ที่ ${path.relative(ROOT, folder)}`);
        console.log('คัดลอกโฟลเดอร์นี้ไปไว้นอกเครื่องด้วย (USB หรือไดรฟ์ส่วนตัวที่ไม่แชร์) เพราะมีข้อมูลส่วนตัวของผู้ใช้');
    } catch (err) {
        console.error(`สำรองไม่สำเร็จ: ${err.message}`);
        process.exitCode = 1;
    }
}
