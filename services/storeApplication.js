// Opening a store: shared by sign-up as a seller (/api/auth/register) and by a signed-in buyer who applies
// later (/api/auth/become-seller). Same checks, same pending store, same notice to the admins.
const db = require('../config/database');
const { notify } = require('./notificationService');
const { CONSENT_REQUIRED_MESSAGE, isConsentGiven, giveConsent } = require('./consent');
const { hasIdDocument, saveStoreDocuments } = require('./storeDocuments');

// -> { error } or { disabilityType, disabilityConsent }
async function validateStoreApplication(req) {
    const disabilityType = req.body.disability_type ? String(req.body.disability_type) : null;
    const disabilityConsent = isConsentGiven(req.body.disability_consent);
    // Disability type is optional sensitive data (PDPA s.26): only saved with explicit consent
    if (disabilityType && !disabilityConsent) return { error: CONSENT_REQUIRED_MESSAGE };
    if (disabilityType && !await db.get('SELECT id FROM disability_types WHERE code = ? AND COALESCE(is_active, 1) = 1', [disabilityType])) {
        return { error: 'กรุณาเลือกกลุ่มความพิการที่ระบบรองรับ' };
    }
    if (!hasIdDocument(req)) {
        return { error: disabilityType === 'organization' ? 'กรุณาแนบหนังสือรับรองการจดทะเบียนองค์กร' : 'กรุณาแนบบัตรประจำตัวคนพิการ' };
    }
    return { disabilityType, disabilityConsent };
}

// Creates (or, after a refusal, re-opens) a pending store. Returns the store id.
async function createStoreApplication(userId, fullName, req, checked, { existingStoreId = null, phone = null } = {}) {
    const b = req.body;
    const storeName = String(b.store_name || '').trim() || `ร้านค้าของ ${fullName}`;
    const values = [
        storeName,
        checked.disabilityType,
        // Left blank by the seller = stays blank (pages hide a missing story or goal; nothing is made up)
        String(b.story || '').trim(),
        String(b.craft_technique || '').trim() || null,
        String(b.support_goal_title || '').trim().slice(0, 200) || null,
        Math.max(0, parseFloat(b.support_goal_target) || 0),
        phone
    ];
    let storeId = existingStoreId;
    if (storeId) {
        await db.run(`UPDATE stores SET store_name = ?, disability_type = ?, story = ?, craft_technique = ?, support_goal_title = ?,
                      support_goal_target = ?, phone = COALESCE(?, phone), verification_status = 'pending', rejection_reason = NULL WHERE id = ?`,
            [...values, storeId]);
    } else {
        const result = await db.run(
            `INSERT INTO stores (user_id, store_name, disability_type, story, craft_technique, support_goal_title, support_goal_target, support_goal_current, verification_status, phone, avatar_image)
             VALUES (?, ?, ?, ?, ?, ?, ?, 0, 'pending', ?, ?)`,
            [userId, ...values, '/images/default-avatar.svg']);
        storeId = result.insertId;
    }
    if (checked.disabilityType) await giveConsent(userId);
    await saveStoreDocuments(storeId, req, checked.disabilityType === 'organization' ? 'organization_cert' : 'disability_card');

    const admins = await db.all("SELECT id FROM users WHERE role = 'admin'");
    for (const admin of admins) {
        await notify(admin.id, {
            type: 'store_application',
            title: 'มีคำขอสมัครเป็นผู้ขายใหม่',
            message: `${storeName} โดย ${fullName} รอการอนุมัติ`,
            link: '/admin-stores.html'
        });
    }
    return storeId;
}

module.exports = { validateStoreApplication, createStoreApplication };
