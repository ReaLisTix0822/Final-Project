// The 14 questions of the help page: new installs get them from db/faqs.js, older databases from the migration
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { startApi } = require('./helpers/api');

const sql = () => fs.readFileSync(path.join(__dirname, '../db/migrations/20270102_help_faqs.sql'), 'utf8').replace(/^--.*$/gm, '').replace(/^SET NAMES.*$/m, '').trim().replace(/;$/, '');
const pick = rows => rows.map(f => ({ category: f.category, question: f.question, answer: f.answer, sort_order: Number(f.sort_order) })).sort((a, b) => a.question.localeCompare(b.question));

test('a new install gets the 14 questions in 4 groups', async t => {
    const db = require('../config/database');
    t.mock.method(console, 'log', () => {});
    await db.openSqlite(':memory:');
    await db.initSQLiteTables();                 // the real sample data, before startApi() turns it off
    const faqs = await db.all('SELECT * FROM faqs WHERE is_published = 1');
    assert.equal(faqs.length, 14);
    assert.equal(new Set(faqs.map(f => f.category)).size, 4);
    assert.deepEqual(pick(faqs), pick(require('../db/faqs')));
    for (const f of faqs) assert.ok(f.question.length <= 200 && f.answer.length <= 3000 && f.category.length <= 50, f.question);
});

test('the migration adds the same questions once and leaves the questions of an admin alone', async t => {
    const api = await startApi();
    t.after(() => api.close());
    const { db } = api;
    await db.run('DELETE FROM faqs');
    await db.run(sql());
    await db.run(sql());
    assert.deepEqual(pick(await db.all('SELECT * FROM faqs')), pick(require('../db/faqs')));
    await db.run('DELETE FROM faqs');
    await db.run("INSERT INTO faqs (category, question, answer) VALUES ('อื่นๆ', 'คำถามของผู้ดูแล', 'คำตอบ')");
    await db.run(sql());
    assert.equal((await db.all('SELECT * FROM faqs')).length, 1);
});
