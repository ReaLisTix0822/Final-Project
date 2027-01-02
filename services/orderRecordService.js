const db = require('../config/database');
const { recordStock } = require('./stockService');

// Payment status derived from the order: COD is only paid once the parcel is delivered
function paymentStatusFor(method, orderStatus) {
    if (orderStatus === 'cancelled') return 'cancelled';
    if (method === 'cod') return ['delivered', 'completed'].includes(orderStatus) ? 'paid' : 'pending';
    return 'paid';
}

// Write the payments / tips / shipping_tracking rows that belong to a new order
async function recordNewOrder(order) {
    await db.run(
        'INSERT INTO payments (order_id, method, amount, status) VALUES (?, ?, ?, ?)',
        [order.id, order.payment_method, order.grand_total, paymentStatusFor(order.payment_method, order.status)]
    );

    if (Number(order.tip_amount) > 0) {
        await db.run(
            'INSERT INTO tips (buyer_id, store_id, order_id, amount) VALUES (?, ?, ?, ?)',
            [order.buyer_id, order.store_id, order.id, order.tip_amount]
        );
    }

    await db.run(
        'INSERT INTO shipping_tracking (order_id, carrier, tracking_number, status) VALUES (?, ?, ?, ?)',
        [order.id, order.courier_name, order.tracking_number || null, order.status]
    );
}

// SQL for queries that read a store as alias `s`: how many different people supported its goal
// (same rule as refreshSupportGoal below: tips from cancelled orders do not count)
const SUPPORTER_COUNT_SQL = `(SELECT COUNT(DISTINCT t.buyer_id) FROM tips t WHERE t.store_id = s.id
    AND (t.order_id IS NULL OR NOT EXISTS (SELECT 1 FROM orders o WHERE o.id = t.order_id AND o.status = 'cancelled')))`;

// Support goal progress = real tips received; tips from cancelled orders do not count
async function refreshSupportGoal(storeId) {
    if (!storeId) return;
    await db.run(`
        UPDATE stores SET support_goal_current = (
            SELECT COALESCE(SUM(t.amount), 0) FROM tips t
            WHERE t.store_id = ?
              AND (t.order_id IS NULL OR NOT EXISTS (SELECT 1 FROM orders o WHERE o.id = t.order_id AND o.status = 'cancelled'))
        ) WHERE id = ?`, [storeId, storeId]);
}

// Keep shipping_tracking and payments in step with the order after a status update
async function syncOrderStatus(order) {
    const tracking = await db.get('SELECT id FROM shipping_tracking WHERE order_id = ?', [order.id]);
    if (tracking) {
        await db.run(
            'UPDATE shipping_tracking SET carrier = ?, tracking_number = ?, status = ?, last_updated = CURRENT_TIMESTAMP WHERE id = ?',
            [order.courier_name, order.tracking_number || null, order.status, tracking.id]
        );
    } else {
        await db.run(
            'INSERT INTO shipping_tracking (order_id, carrier, tracking_number, status) VALUES (?, ?, ?, ?)',
            [order.id, order.courier_name, order.tracking_number || null, order.status]
        );
    }

    await db.run(
        'UPDATE payments SET status = ? WHERE order_id = ?',
        [paymentStatusFor(order.payment_method, order.status), order.id]
    );
    if (Number(order.tip_amount) > 0) await refreshSupportGoal(order.store_id);
}

// ---- Order status ----
// An order only moves forward. It can be cancelled until the parcel is handed to the courier.
// processing and preparing mean the same step, completed = parcel delivered, delivered = the buyer has it.
const STATUS_STEP = { pending: 0, paid: 1, processing: 2, preparing: 2, shipped: 3, completed: 4, delivered: 5 };
const RECEIVED_STATUSES = ['completed', 'delivered'];
const BUYER_CANCEL_STATUSES = ['pending', 'paid'];
const BUYER_RECEIVE_STATUSES = ['shipped', 'completed'];

function canChangeStatus(from, to) {
    if (from === to) return true;
    if (from === 'cancelled' || !Object.hasOwn(STATUS_STEP, from)) return false;
    if (to === 'cancelled') return STATUS_STEP[from] < STATUS_STEP.shipped;
    return Object.hasOwn(STATUS_STEP, to) && STATUS_STEP[to] >= STATUS_STEP[from] && from !== 'delivered';
}

const conflict = message => Object.assign(new Error(message), { status: 409 });

// The only place that changes the status of an order. Saves the status, gives the stock back on a cancel
// (once), keeps payments / shipping_tracking / the store goal in step and writes the history row.
async function changeOrderStatus(order, { status = order.status, tracking_number = null, courier_name = null, userId, note = null }) {
    if (!canChangeStatus(order.status, status)) {
        throw conflict('เปลี่ยนสถานะคำสั่งซื้อนี้ไม่ได้ เพราะขั้นตอนผ่านไปแล้วหรือคำสั่งซื้อสิ้นสุดแล้ว');
    }
    return db.withTransaction(async () => {
        // "AND status = ?": when two people save at the same time only the first one counts
        const saved = await db.run(`
            UPDATE orders SET
                status = ?,
                tracking_number = COALESCE(?, tracking_number),
                courier_name = COALESCE(?, courier_name),
                updated_at = CURRENT_TIMESTAMP
            WHERE id = ? AND status = ?`, [status, tracking_number, courier_name, order.id, order.status]);
        if (!saved.affectedRows) throw conflict('สถานะคำสั่งซื้อเพิ่งถูกเปลี่ยน กรุณาโหลดหน้าใหม่แล้วลองอีกครั้ง');

        const updated = await db.get('SELECT * FROM orders WHERE id = ?', [order.id]);
        if (status !== order.status) {
            if (status === 'cancelled') {
                const items = await db.all('SELECT product_id, quantity FROM order_items WHERE order_id = ? ORDER BY product_id', [order.id]);
                for (const item of items) {
                    await db.run('UPDATE products SET stock = stock + ? WHERE id = ?', [item.quantity, item.product_id]);
                    await recordStock(item.product_id, item.quantity, 'cancel', { orderId: order.id, userId });
                }
            }
            await db.run('INSERT INTO order_status_history (order_id, status, changed_by, note) VALUES (?, ?, ?, ?)',
                [order.id, status, userId, note || trackingText(updated) || null]);
        }
        await syncOrderStatus(updated);
        return updated;
    });
}

const trackingText = order => order.tracking_number ? `${order.courier_name || 'ขนส่ง'} เลขพัสดุ ${order.tracking_number}`
    : order.courier_name && STATUS_STEP[order.status] >= STATUS_STEP.shipped ? `ส่งโดย ${order.courier_name}` : '';

// Can this person review this product? One review each, only after the product arrived, never your own product.
// 'ok' | 'guest' | 'own' | 'reviewed' | 'not_received'
async function reviewState(userId, productId) {
    if (!userId) return 'guest';
    const own = await db.get('SELECT p.id FROM products p JOIN stores s ON s.id = p.store_id WHERE p.id = ? AND s.user_id = ?', [productId, userId]);
    if (own) return 'own';
    if (await db.get('SELECT id FROM reviews WHERE product_id = ? AND buyer_id = ? LIMIT 1', [productId, userId])) return 'reviewed';
    const received = await db.get(`
        SELECT o.id FROM orders o JOIN order_items i ON i.order_id = o.id
        WHERE o.buyer_id = ? AND i.product_id = ? AND o.status IN (${RECEIVED_STATUSES.map(() => '?').join(', ')}) LIMIT 1`,
        [userId, productId, ...RECEIVED_STATUSES]);
    return received ? 'ok' : 'not_received';
}

module.exports = {
    SUPPORTER_COUNT_SQL, STATUS_STEP, BUYER_CANCEL_STATUSES, BUYER_RECEIVE_STATUSES,
    paymentStatusFor, recordNewOrder, syncOrderStatus, refreshSupportGoal,
    canChangeStatus, changeOrderStatus, trackingText, reviewState
};
