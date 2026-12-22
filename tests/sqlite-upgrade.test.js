// An embedded SQLite file made before social sign-in still has users.email / password_hash NOT NULL: it is upgraded
const test = require('node:test');
const assert = require('node:assert/strict');
const db = require('../config/database');

test('old SQLite users table accepts members with no e-mail and no password', async () => {
    const log = console.log; console.log = () => {};
    await db.openSqlite(':memory:');
    await db.run(`CREATE TABLE users (id INTEGER PRIMARY KEY AUTOINCREMENT, email TEXT UNIQUE NOT NULL, password_hash TEXT NOT NULL,
        full_name TEXT NOT NULL, phone TEXT, role TEXT DEFAULT 'buyer', avatar_url TEXT, bio TEXT, created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME DEFAULT CURRENT_TIMESTAMP)`);
    await db.run("INSERT INTO users (id, email, password_hash, full_name, role) VALUES (9, 'old@example.com', 'h', 'เดิม', 'buyer')");
    db.seedAll = async () => {};
    await db.initSQLiteTables();
    console.log = log;
    await db.run("INSERT INTO users (email, password_hash, full_name, role) VALUES (NULL, NULL, 'ไลน์', 'buyer')");
    assert.equal((await db.get('SELECT email FROM users WHERE id = 9')).email, 'old@example.com', 'old rows kept');
    await db.run("INSERT INTO user_social_accounts (user_id, provider, provider_user_id) VALUES (9, 'line', 'U9')");
    await assert.rejects(db.run("INSERT INTO user_social_accounts (user_id, provider, provider_user_id) VALUES (999, 'line', 'U999')"), 'foreign keys still point at users');
});
