// Product tags (tables product_tags + product_tag_map): short words a seller adds so buyers can find
// similar work, for example "ทำมือ" or "ผ้าฝ้าย". At most 5 tags of 30 characters per product.
const db = require('../config/database');

const MAX_TAGS = 5;
const MAX_LENGTH = 30;

function badTags(message) {
    const err = new Error(message);
    err.status = 400;
    return err;
}

// Array or comma-separated text -> clean list: trimmed, spaces squeezed, blanks and duplicates dropped
function cleanTags(input) {
    if (input === undefined || input === null) return [];
    const parts = Array.isArray(input) ? input : String(input).split(',');
    const seen = new Set();
    const tags = [];
    for (const part of parts) {
        if (typeof part !== 'string' && typeof part !== 'number') throw badTags('แท็กต้องเป็นข้อความ');
        const name = String(part).replace(/\s+/g, ' ').trim();
        if (!name) continue;
        if (name.length > MAX_LENGTH) throw badTags(`แท็กแต่ละคำยาวได้ไม่เกิน ${MAX_LENGTH} ตัวอักษร ("${name.slice(0, 12)}…" ยาวเกิน)`);
        const key = name.toLowerCase();
        if (seen.has(key)) continue;
        seen.add(key);
        tags.push(name);
    }
    if (tags.length > MAX_TAGS) throw badTags(`ใส่แท็กได้ไม่เกิน ${MAX_TAGS} คำ`);
    return tags;
}

const isDuplicate = err => err.code === 'ER_DUP_ENTRY' || (err.code === 'SQLITE_CONSTRAINT' && /UNIQUE/i.test(err.message)) || /UNIQUE constraint/i.test(err.message);

async function tagId(name) {
    const find = () => db.get('SELECT tag_id FROM product_tags WHERE LOWER(name) = LOWER(?)', [name]);
    const found = await find();
    if (found) return found.tag_id;
    try {
        return (await db.run('INSERT INTO product_tags (name) VALUES (?)', [name])).insertId;
    } catch (err) {
        if (!isDuplicate(err)) throw err;
        return (await find()).tag_id;   // another request added the same tag a moment ago
    }
}

// Replace every tag of the product with `names` (already cleaned)
async function setProductTags(productId, names) {
    const ids = [];
    for (const name of names) ids.push(await tagId(name));
    await db.run('DELETE FROM product_tag_map WHERE product_id = ?', [productId]);
    for (const id of ids) await db.run('INSERT INTO product_tag_map (product_id, tag_id) VALUES (?, ?)', [productId, id]);
}

async function getProductTags(productId) {
    const rows = await db.all(`
        SELECT t.name FROM product_tag_map m JOIN product_tags t ON t.tag_id = m.tag_id
        WHERE m.product_id = ? ORDER BY t.tag_id`, [productId]);
    return rows.map(row => row.name);
}

module.exports = { cleanTags, setProductTags, getProductTags, MAX_TAGS, MAX_LENGTH };
