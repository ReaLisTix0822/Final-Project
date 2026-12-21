// npm run db:restore -- db/backups/<date-time>
// Puts a backup made by "npm run db:backup" back. Asks first, and backs up the current data before replacing it.
const fs = require('fs');
const path = require('path');
const readline = require('readline');
const { ROOT, UPLOADS, inDatabase, checkDump, backup } = require('./db-backup');

function restoreDatabase(folder, database) {
    const file = path.join(folder, 'database.sql');
    checkDump(file);
    const input = fs.openSync(file, 'r');
    try {
        inDatabase('exec mariadb -uroot -p"$MARIADB_ROOT_PASSWORD" --default-character-set=utf8mb4 "$1"', [database], [input, 'pipe', 'pipe']);
    } finally {
        fs.closeSync(input);
    }
}

// Copies the saved files back; files added after the backup stay
function restoreUploads(folder, root = ROOT) {
    for (const dir of UPLOADS) {
        const saved = path.join(folder, dir);
        if (fs.existsSync(saved)) fs.cpSync(saved, path.join(root, dir), { recursive: true });
    }
}

// A closed input (no keyboard) counts as "no"
function ask(question) {
    return new Promise(resolve => {
        const input = readline.createInterface({ input: process.stdin, output: process.stdout });
        input.on('close', () => resolve(''));
        input.question(question, answer => { resolve(answer.trim()); input.close(); });
    });
}

async function main() {
    const given = process.argv[2];
    if (!given) throw new Error('ระบุโฟลเดอร์ที่จะกู้คืน เช่น npm run db:restore -- db/backups/20261214-090000');
    const folder = path.resolve(ROOT, given);
    const tables = checkDump(path.join(folder, 'database.sql'));
    const database = inDatabase('printf %s "$MARIADB_DATABASE"');

    console.log(`จะกู้คืน ${tables} ตารางจาก ${path.relative(ROOT, folder)}`);
    console.log(`ข้อมูลปัจจุบันในฐานข้อมูล "${database}" จะถูกแทนที่ (ระบบจะสำรองของปัจจุบันให้ก่อน)`);
    if (await ask('พิมพ์ yes เพื่อยืนยัน: ') !== 'yes') {
        console.log('\nยกเลิกแล้ว ไม่มีอะไรเปลี่ยน');
        return;
    }

    const before = path.relative(ROOT, backup('-before-restore').folder);
    console.log(`สำรองของปัจจุบันไว้ที่ ${before}`);
    try {
        restoreDatabase(folder, database);
        restoreUploads(folder);
    } catch (err) {
        throw new Error(`${err.message}\nข้อมูลอาจกลับมาไม่ครบ ย้อนกลับได้ด้วย npm run db:restore -- ${before}`);
    }
    console.log('กู้คืนเรียบร้อย');
}

module.exports = { restoreDatabase, restoreUploads };

if (require.main === module) {
    main().catch(err => {
        console.error(`กู้คืนไม่สำเร็จ: ${err.message}`);
        process.exitCode = 1;
    });
}
