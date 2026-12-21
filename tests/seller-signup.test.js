// Seller sign-up: what the seller leaves blank stays blank (no made-up funding goal or story)
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { startApi } = require('./helpers/api');

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');

test('seller sign-up and store profile never invent a goal', async t => {
    const api = await startApi();
    t.after(async () => {
        // Same folder as the real site: remove only the files this test saved (listed in its own in-memory database)
        for (const doc of await api.db.all('SELECT file_path FROM store_documents')) {
            fs.rmSync(path.join(__dirname, '../private-uploads/store-documents', path.basename(doc.file_path)), { force: true });
        }
        await api.close();
    });
    const { base, db, call } = api;
    const signUp = async (email, extra = {}) => {
        const form = new FormData();
        for (const [key, value] of Object.entries({ role: 'seller', email, password: 'Password123', full_name: 'ช่าง ทดสอบ', phone: '', accept_terms: 'true', store_name: 'ร้านทดสอบ', ...extra })) form.append(key, value);
        form.append('id_document', new Blob([PNG], { type: 'image/png' }), 'card.png');
        const res = await fetch(`${base}/auth/register`, { method: 'POST', body: form });
        return { code: res.status, ...await res.json() };
    };
    const storeOf = email => db.get('SELECT s.* FROM stores s JOIN users u ON u.id = s.user_id WHERE u.email = ?', [email]);

    assert.equal((await signUp('blank@example.com', { support_goal_title: '', support_goal_target: '' })).code, 201);
    const blank = await storeOf('blank@example.com');
    assert.deepEqual([blank.support_goal_title, Number(blank.support_goal_target), blank.story, blank.craft_technique], [null, 0, '', null]);

    assert.equal((await signUp('goal@example.com', { support_goal_title: 'ซื้อจักรเย็บผ้า', support_goal_target: '7500' })).code, 201);
    const goal = await storeOf('goal@example.com');
    assert.deepEqual([goal.support_goal_title, Number(goal.support_goal_target)], ['ซื้อจักรเย็บผ้า', 7500]);

    const noPolicy = await signUp('policy@example.com', { accept_terms: 'false' });
    assert.equal(noPolicy.code, 400);
    assert.ok(!noPolicy.message.includes('เงื่อนไขการใช้งาน'), 'the site has no terms page to accept');

    // The seller can set a goal, keep it when the field is not sent, and remove it again (user 2 owns store 1)
    const goalNow = async () => { const s = await db.get('SELECT support_goal_title t, support_goal_target g FROM stores WHERE id = 1'); return [s.t, Number(s.g)]; };
    await call('PUT', '/stores/my-store', { support_goal_title: 'ซื้อกี่ทอผ้า', support_goal_target: 9000 }, 2);
    assert.deepEqual(await goalNow(), ['ซื้อกี่ทอผ้า', 9000]);
    await call('PUT', '/stores/my-store', { story: 'เรื่องใหม่' }, 2);
    assert.deepEqual(await goalNow(), ['ซื้อกี่ทอผ้า', 9000]);
    await call('PUT', '/stores/my-store', { support_goal_title: '', support_goal_target: 0 }, 2);
    assert.deepEqual(await goalNow(), ['', 0]);
});
