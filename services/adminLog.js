const db = require('../config/database');

const ACTIONS = {
    store_approve: 'อนุมัติร้านค้า',
    store_reject: 'ระงับ / ไม่อนุมัติร้านค้า',
    user_edit: 'แก้ไขข้อมูลสมาชิก',
    user_delete: 'ลบบัญชีสมาชิก',
    password_issue: 'ออกรหัสตั้งรหัสผ่านใหม่',
    password_cancel: 'ยกเลิกคำขอตั้งรหัสผ่านใหม่',
    product_edit: 'แก้ไขสินค้า',
    product_remove: 'นำสินค้าออก',
    product_restore: 'คืนสถานะสินค้า',
    product_delete: 'ลบสินค้าถาวร',
    product_model3d_generate: 'สร้างโมเดล 3D',
    product_model3d_publish: 'เผยแพร่โมเดล 3D',
    product_model3d_reject: 'ปฏิเสธคำขอโมเดล 3D',
    review_show: 'แสดงรีวิว',
    review_hide: 'ซ่อนรีวิว',
    review_delete: 'ลบรีวิว',
    question_show: 'แสดงคำถามใต้สินค้า',
    question_hide: 'ซ่อนคำถามใต้สินค้า',
    complaint_update: 'จัดการเรื่องร้องเรียน',
    report_update: 'จัดการรายงานเนื้อหา',
    campaign_create: 'สร้างแคมเปญ',
    campaign_edit: 'แก้ไขแคมเปญ',
    campaign_close: 'ปิดแคมเปญ',
    campaign_open: 'เปิดแคมเปญอีกครั้ง',
    feedback_update: 'จัดการรายงานปัญหาการเข้าถึง',
    faq_create: 'เพิ่มคำถามที่พบบ่อย',
    faq_edit: 'แก้ไขคำถามที่พบบ่อย',
    faq_delete: 'ลบคำถามที่พบบ่อย',
    announcement_create: 'เพิ่มประกาศหน้าแรก',
    announcement_edit: 'แก้ไขประกาศหน้าแรก',
    announcement_delete: 'ลบประกาศหน้าแรก'
};
const TARGETS = {
    store: 'ร้านค้า', user: 'สมาชิก', product: 'สินค้า', review: 'รีวิว', question: 'คำถาม',
    complaint: 'เรื่องร้องเรียน', report: 'รายงาน', campaign: 'แคมเปญ', feedback: 'รายงานปัญหาการเข้าถึง', faq: 'คำถามที่พบบ่อย', announcement: 'ประกาศหน้าแรก'
};

// Call it after the action succeeded. `action` starts with the target: 'store_approve' is about a store.
// Never put a member's name, e-mail or a code in `detail`. A failed log must not undo the action.
async function logAdmin(req, action, targetId, detail = null) {
    try {
        const target = action === 'password_issue' || action === 'password_cancel' ? 'user' : action.split('_')[0];
        await db.run('INSERT INTO admin_actions (admin_id, action, target_type, target_id, detail) VALUES (?, ?, ?, ?, ?)',
            [req.user.id, action, target, targetId, detail ? String(detail).slice(0, 500) : null]);
    } catch (err) {
        console.warn('[AdminLog] Not saved:', err.message);
    }
}

module.exports = { logAdmin, ACTIONS, TARGETS };
