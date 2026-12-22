// A signed-in buyer applies to open a store: stays a buyer while waiting, becomes a seller when an admin approves
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const jwt = require('jsonwebtoken');
const { startApi } = require('./helpers/api');
const { JWT_SECRET } = require('../middleware/auth');

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');

test('buyer applies to become a seller', async t => {
    const api = await startApi();
    t.after(async () => {
        for (const doc of await api.db.all('SELECT file_path FROM store_documents')) {
            fs.rmSync(path.join(__dirname, '../private-uploads/store-documents', path.basename(doc.file_path)), { force: true });
        }
        await api.close();
    });
    const { base, db, call } = api;
    const apply = async (userId, fields = {}, { withDocument = true } = {}) => {
        const form = new FormData();
        for (const [key, value] of Object.entries({ store_name: 'ร้านใหม่ของผู้ซื้อ', story: '', ...fields })) form.append(key, value);
        if (withDocument) form.append('id_document', new Blob([PNG], { type: 'image/png' }), 'card.png');
        const res = await fetch(`${base}/auth/become-seller`, { method: 'POST', body: form, headers: { Authorization: `Bearer ${jwt.sign({ id: userId }, JWT_SECRET)}` } });
        return { code: res.status, ...await res.json() };
    };
    const roleOf = async id => (await db.get('SELECT role FROM users WHERE id = ?', [id])).role;

    const missingDoc = await apply(4, {}, { withDocument: false });
    assert.equal(missingDoc.code, 400);
    assert.match(missingDoc.message, /กรุณาแนบบัตรประจำตัวคนพิการ/);
    assert.equal((await apply(4, { disability_type: 'visual' })).code, 400, 'a disability group needs consent, same as sign-up');

    const sent = await apply(4, { phone: '0812345678' });
    assert.equal(sent.code, 201);
    assert.equal(sent.pending, true);
    assert.equal(await roleOf(4), 'buyer', 'still a buyer while waiting');
    assert.equal((await call('GET', '/notifications', undefined, 4)).code, 200, 'the account keeps working while waiting');
    const me = await call('GET', '/auth/me', undefined, 4);
    assert.equal(me.user.store_application.status, 'pending');
    assert.equal(me.user.store_application.store_name, 'ร้านใหม่ของผู้ซื้อ');
    assert.equal((await db.get('SELECT phone FROM users WHERE id = 4')).phone, '0812345678', 'phone saved when the account had none');
    assert.ok(await db.get("SELECT id FROM notifications WHERE user_id = 1 AND type = 'store_application'"), 'admins are told');

    const twice = await apply(4);
    assert.equal(twice.code, 409);
    assert.match(twice.message, /ส่งคำขอเปิดร้านไว้แล้ว/);

    const storeId = (await db.get('SELECT id FROM stores WHERE user_id = 4')).id;
    assert.equal((await call('PUT', `/admin/stores/${storeId}/verify`, { status: 'approved' }, 1)).code, 200);
    assert.equal(await roleOf(4), 'seller', 'approved = seller');
    assert.equal((await call('GET', '/auth/me', undefined, 4)).code, 200, 'approved seller passes the seller check');

    // Refused, then applies again with changes
    assert.equal((await apply(5)).code, 201);
    const store5 = (await db.get('SELECT id FROM stores WHERE user_id = 5')).id;
    assert.equal((await call('PUT', `/admin/stores/${store5}/verify`, { status: 'rejected', reason: 'เอกสารไม่ชัดเจน' }, 1)).code, 200);
    assert.equal(await roleOf(5), 'buyer');
    assert.equal((await call('GET', '/auth/me', undefined, 5)).user.store_application.rejection_reason, 'เอกสารไม่ชัดเจน');
    const retry = await apply(5, { store_name: 'ร้านแก้ไขแล้ว' });
    assert.equal(retry.code, 201);
    const again = await db.get('SELECT id, verification_status, rejection_reason, store_name FROM stores WHERE user_id = 5');
    assert.deepEqual([again.id, again.verification_status, again.rejection_reason, again.store_name], [store5, 'pending', null, 'ร้านแก้ไขแล้ว']);

    assert.equal((await apply(2)).code, 403, 'sellers already have a store');
    assert.equal((await apply(1)).code, 403, 'admins cannot open a store');
    assert.equal((await call('GET', '/admin/users/5/activity', undefined, 1)).data.store.store_name, 'ร้านแก้ไขแล้ว', 'admin sees the application of a buyer');
});
