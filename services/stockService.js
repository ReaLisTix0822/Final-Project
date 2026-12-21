const db = require('../config/database');

const STOCK_REASONS = {
    initial: 'ยอดเริ่มต้น',
    sale: 'ขายสินค้า',
    cancel: 'คืนสต็อกจากคำสั่งซื้อที่ยกเลิก',
    adjust: 'แก้ไขจำนวนเอง'
};

// One line in the stock history. Call it inside the transaction that changed products.stock, right after
// the change: the row is still locked, so stock_after is the stock that this change left behind.
async function recordStock(productId, change, reason, { orderId = null, userId = null } = {}) {
    await db.run(`
        INSERT INTO stock_movements (product_id, change_qty, stock_after, reason, order_id, changed_by)
        SELECT id, ?, stock, ?, ?, ? FROM products WHERE id = ?`, [change, reason, orderId, userId, productId]);
}

module.exports = { recordStock, STOCK_REASONS };
