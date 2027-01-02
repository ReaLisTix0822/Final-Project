const express = require('express');
const router = express.Router();
const db = require('../config/database');
const { PUBLIC_DISABILITY_SQL } = require('../services/consent');
const { authenticate, authorize } = require('../middleware/auth');
const { notify, ORDER_STATUS_LABELS } = require('../services/notificationService');
const { recordStock } = require('../services/stockService');
const { cleanPhone, PHONE_ERROR, isRecipientPhone, RECIPIENT_PHONE_ERROR } = require('../services/phone');
const {
    recordNewOrder, changeOrderStatus, canChangeStatus, trackingText, STATUS_STEP, BUYER_CANCEL_STATUSES, BUYER_RECEIVE_STATUSES
} = require('../services/orderRecordService');

const SHIPPING_COST = 50;        // per store: every store sends its own parcel (same number as Cart.SHIPPING_PER_STORE)
const PAYMENT_METHODS = ['promptpay', 'credit_card', 'cod'];
// What the store can still choose for this order (the first one is always the current status)
const nextStatuses = status => [status, ...[...Object.keys(STATUS_STEP), 'cancelled'].filter(next => next !== status && canChangeStatus(status, next))];
const badRequest = message => Object.assign(new Error(message), { status: 400 });
const toMoney = value => Math.round(value * 100) / 100;

// [{ product_id, quantity }] -> Map(product_id -> quantity). The same product twice becomes one line.
function readItems(items) {
    const quantities = new Map();
    for (const item of items) {
        const productId = Number(item && item.product_id);
        const quantity = Number(item && item.quantity);
        if (!Number.isSafeInteger(productId) || productId < 1) throw badRequest('ข้อมูลสินค้าในคำสั่งซื้อไม่ถูกต้อง');
        if (!Number.isSafeInteger(quantity) || quantity < 1) throw badRequest('จำนวนสินค้าต้องเป็นจำนวนเต็มตั้งแต่ 1 ชิ้นขึ้นไป');
        quantities.set(productId, (quantities.get(productId) || 0) + quantity);
    }
    return quantities;
}

// POST /api/orders (Create one order per store, with items & tipping)
router.post('/', authenticate, async (req, res, next) => {
    try {
        const {
            items,              // [{ product_id, quantity }]
            tip_amount = 0,     // tip / donation amount
            shipping_name,
            shipping_phone,
            shipping_address,
            payment_method = 'promptpay',
            notes = ''
        } = req.body;

        if (!items || !Array.isArray(items) || items.length === 0) {
            return res.status(400).json({ success: false, message: 'ไม่มีรายการสินค้าในคำสั่งซื้อ' });
        }

        const quantities = readItems(items);
        if (!PAYMENT_METHODS.includes(payment_method)) {
            return res.status(400).json({ success: false, message: 'กรุณาเลือกวิธีชำระเงินที่รองรับ' });
        }

        if (![shipping_name, shipping_phone, shipping_address, notes].every(text => typeof text === 'string')) {
            return res.status(400).json({ success: false, message: 'ข้อมูลที่อยู่จัดส่งไม่ถูกต้อง' });
        }
        if (!shipping_name.trim() || !shipping_phone.trim() || !shipping_address.trim()) {
            return res.status(400).json({ success: false, message: 'กรุณากรอกข้อมูลที่อยู่จัดส่งให้ครบถ้วน' });
        }
        if (!isRecipientPhone(shipping_phone)) {
            return res.status(400).json({ success: false, message: RECIPIENT_PHONE_ERROR });
        }
        const shippingPhone = cleanPhone(shipping_phone);
        if (!shippingPhone) {
            return res.status(400).json({ success: false, message: PHONE_ERROR });
        }
        // Tip (เงินสมทบ): whole baht from 0 to 10,000 (validation only, the rest of the flow is unchanged)
        const tipNumber = Number(tip_amount);
        if (!Number.isInteger(tipNumber) || tipNumber < 0 || tipNumber > 10000) {
            return res.status(400).json({ success: false, message: 'เงินสมทบต้องเป็นจำนวนเต็มตั้งแต่ 0 ถึง 10,000 บาท' });
        }

        // All orders of one cart are saved together: when one product runs out, nothing is bought
        const orders = await db.withTransaction(async () => {
            const stores = new Map();    // store_id -> { items, subtotal }, in the order of the cart
            for (const [productId, quantity] of quantities) {
                const product = await db.get(`
                    SELECT p.*, s.store_name FROM products p JOIN stores s ON s.id = p.store_id
                    WHERE p.id = ? AND p.is_active = 1 AND s.verification_status = 'approved'`, [productId]);
                if (!product) throw badRequest(`ไม่พบสินค้า ID ${productId} หรือสินค้าไม่พร้อมจำหน่าย`);

                if (!stores.has(product.store_id)) stores.set(product.store_id, { items: [], subtotal: 0 });
                const store = stores.get(product.store_id);
                const itemSubtotal = toMoney(Number(product.price) * quantity);
                store.subtotal = toMoney(store.subtotal + itemSubtotal);
                store.items.push({ product, quantity, subtotal: itemSubtotal });
            }

            // Take the stock. The check is part of the UPDATE, so two buyers cannot get the same last piece.
            // Always in product order: two carts with the same products then wait instead of blocking each other.
            const lines = [...stores.values()].flatMap(store => store.items).sort((a, b) => a.product.id - b.product.id);
            for (const { product, quantity } of lines) {
                const taken = await db.run('UPDATE products SET stock = stock - ? WHERE id = ? AND stock >= ?', [quantity, product.id, quantity]);
                if (!taken.affectedRows) {
                    // product.stock was read a moment ago: when it still looks like enough, someone else just bought it
                    const left = Math.max(0, Number(product.stock));
                    throw badRequest(`สินค้า "${product.name}" มีจำนวนคงเหลือไม่พอ${left < quantity ? ` (คงเหลือ ${left} ชิ้น)` : ' เพราะเพิ่งมีผู้ซื้อไป กรุณาลองใหม่'}`);
                }
            }

            // The tip is shared equally in whole baht; the first store gets what is left over
            const tipShare = Math.floor(tipNumber / stores.size);
            const created = [];
            for (const [storeId, store] of stores) {
                // courier_name stays empty: the store picks the shipping company when it sends the parcel
                const tip = tipShare + (created.length === 0 ? tipNumber - tipShare * stores.size : 0);
                const { insertId: orderId } = await db.run(`
                    INSERT INTO orders (buyer_id, store_id, subtotal, tip_amount, shipping_cost, grand_total, status, shipping_name, shipping_phone, shipping_address, payment_method, notes, courier_name)
                    VALUES (?, ?, ?, ?, ?, ?, 'paid', ?, ?, ?, ?, ?, NULL)
                `, [
                    req.user.id, storeId, store.subtotal, tip, SHIPPING_COST, toMoney(store.subtotal + tip + SHIPPING_COST),
                    shipping_name, shippingPhone, shipping_address, payment_method, notes
                ]);
                for (const { product, quantity, subtotal } of store.items) {
                    await db.run(`
                        INSERT INTO order_items (order_id, product_id, product_name, product_image, quantity, unit_price, subtotal)
                        VALUES (?, ?, ?, ?, ?, ?, ?)
                    `, [orderId, product.id, product.name, product.image_url, quantity, product.price, subtotal]);
                    await recordStock(product.id, -quantity, 'sale', { orderId, userId: req.user.id });
                }
                if (tip > 0) {
                    await db.run('UPDATE stores SET support_goal_current = support_goal_current + ? WHERE id = ?', [tip, storeId]);
                }
                const order = await db.get('SELECT * FROM orders WHERE id = ?', [orderId]);
                await recordNewOrder(order);
                created.push({ ...order, item_count: store.items.length });
            }
            return created;
        });

        // Tell every store about its own order
        for (const order of orders) {
            const store = await db.get('SELECT user_id FROM stores WHERE id = ?', [order.store_id]);
            await notify(store && store.user_id, {
                type: 'order_new',
                title: `มีคำสั่งซื้อใหม่ #${order.id}`,
                message: `${order.item_count} รายการ ยอดรวม ฿${Number(order.grand_total).toLocaleString()}`,
                link: '/seller-dashboard.html?tab=orders'
            });
        }

        res.status(201).json({
            success: true,
            message: payment_method === 'cod'
                ? 'สร้างรายการสั่งซื้อเรียบร้อยแล้ว ขอบคุณที่ร่วมสนับสนุน!'
                : 'สร้างรายการสั่งซื้อและชำระเงินเรียบร้อยแล้ว ขอบคุณที่ร่วมสนับสนุน!',
            order_id: orders[0].id,
            order_ids: orders.map(order => order.id),
            data: orders[0]
        });
    } catch (err) {
        next(err);
    }
});

// GET /api/orders/my-orders (Buyer order history)
router.get('/my-orders', authenticate, async (req, res, next) => {
    try {
        const orders = await db.all(`
            SELECT 
                o.*,
                s.store_name,
                ${PUBLIC_DISABILITY_SQL} as disability_type,
                s.avatar_image as store_avatar
            FROM orders o
            JOIN stores s ON o.store_id = s.id
            WHERE o.buyer_id = ?
            ORDER BY o.created_at DESC
        `, [req.user.id]);

        // Attach items for each order, with "reviewed" so the page only offers a review that is still missing
        for (const order of orders) {
            order.items = await db.all(`
                SELECT i.*, EXISTS (SELECT 1 FROM reviews r WHERE r.product_id = i.product_id AND r.buyer_id = ?) AS reviewed
                FROM order_items i WHERE i.order_id = ?`, [req.user.id, order.id]);
        }

        res.json({ success: true, count: orders.length, data: orders });
    } catch (err) {
        next(err);
    }
});

// GET /api/orders/seller-orders (Seller order management)
router.get('/seller-orders', authenticate, authorize('seller', 'admin'), async (req, res, next) => {
    try {
        let storeId = req.store ? req.store.id : 1;
        
        const orders = await db.all(`
            SELECT 
                o.*,
                u.full_name as buyer_name,
                u.email as buyer_email,
                p.status as payment_status,
                p.method as recorded_payment_method
            FROM orders o
            JOIN users u ON o.buyer_id = u.id
            LEFT JOIN payments p ON p.order_id = o.id
            WHERE o.store_id = ?
            ORDER BY o.created_at DESC
        `, [storeId]);

        for (const order of orders) {
            order.items = await db.all('SELECT * FROM order_items WHERE order_id = ?', [order.id]);
        }

        res.json({ success: true, count: orders.length, data: orders });
    } catch (err) {
        next(err);
    }
});

// GET /api/orders/:id
router.get('/:id', authenticate, async (req, res, next) => {
    try {
        const orderId = parseInt(req.params.id, 10);
        const order = await db.get(`
            SELECT 
                o.*,
                s.store_name,
                s.phone as store_phone,
                u.full_name as buyer_name
            FROM orders o
            JOIN stores s ON o.store_id = s.id
            JOIN users u ON o.buyer_id = u.id
            WHERE o.id = ?
        `, [orderId]);

        if (!order) {
            return res.status(404).json({ success: false, message: 'ไม่พบคำสั่งซื้อนี้' });
        }

        // Check ownership
        if (req.user.role !== 'admin' && order.buyer_id !== req.user.id && (!req.store || req.store.id !== order.store_id)) {
            return res.status(403).json({ success: false, message: 'คุณไม่มีสิทธิ์เข้าถึงคำสั่งซื้อนี้' });
        }

        order.items = await db.all('SELECT * FROM order_items WHERE order_id = ?', [orderId]);
        order.payment = await getOrderPayment(orderId);
        order.shipping_tracking = await db.get('SELECT carrier, tracking_number, status, last_updated FROM shipping_tracking WHERE order_id = ?', [orderId]);

        order.next_statuses = nextStatuses(order.status);
        // For the store only: the company of its latest parcel, chosen beforehand in its form
        if (order.buyer_id !== req.user.id) {
            const last = await db.get(`
                SELECT courier_name FROM orders
                WHERE store_id = ? AND id <> ? AND status IN ('shipped', 'completed', 'delivered') AND courier_name <> ''
                ORDER BY updated_at DESC, id DESC LIMIT 1`, [order.store_id, orderId]);
            order.last_courier = last ? last.courier_name : null;
        }
        res.json({ success: true, data: order });
    } catch (err) {
        next(err);
    }
});

// PUT /api/orders/:id/status (Update shipping status and tracking)
router.put('/:id/status', authenticate, authorize('seller', 'admin'), async (req, res, next) => {
    try {
        const orderId = parseInt(req.params.id, 10);
        const { status, tracking_number, courier_name } = req.body;

        const order = await db.get('SELECT * FROM orders WHERE id = ?', [orderId]);
        if (!order) {
            return res.status(404).json({ success: false, message: 'ไม่พบคำสั่งซื้อ' });
        }

        if (req.user.role !== 'admin' && req.store && order.store_id !== req.store.id) {
            return res.status(403).json({ success: false, message: 'คุณไม่มีสิทธิ์แก้ไขคำสั่งซื้อนี้' });
        }

        if (status && status !== 'cancelled' && !Object.hasOwn(STATUS_STEP, status)) {
            return res.status(400).json({ success: false, message: 'สถานะคำสั่งซื้อไม่ถูกต้อง' });
        }
        for (const text of [tracking_number, courier_name]) {
            if (text != null && (typeof text !== 'string' || text.trim().length > 100)) {
                return res.status(400).json({ success: false, message: 'บริษัทขนส่งและเลขพัสดุต้องเป็นข้อความไม่เกิน 100 ตัวอักษร' });
            }
        }

        // The buyer no longer picks the company, so a parcel on its way must name one
        const courier = courier_name == null ? order.courier_name : courier_name.trim();
        if (STATUS_STEP[status || order.status] >= STATUS_STEP.shipped && !courier) {
            return res.status(400).json({ success: false, message: 'กรุณาเลือกบริษัทขนส่งก่อนเปลี่ยนสถานะเป็นส่งแล้ว' });
        }

        const updated = await changeOrderStatus(order, {
            status: status || order.status,
            tracking_number: tracking_number == null ? null : tracking_number.trim(),
            courier_name: courier_name == null ? null : courier_name.trim(),
            userId: req.user.id
        });

        // Notify the buyer when the status or tracking number changes
        const statusChanged = updated.status !== order.status;
        const trackingAdded = updated.tracking_number && updated.tracking_number !== order.tracking_number;
        if (statusChanged || trackingAdded) {
            await notify(order.buyer_id, {
                type: 'order_status',
                title: `คำสั่งซื้อ #${orderId}: ${ORDER_STATUS_LABELS[updated.status] || updated.status}`,
                message: trackingText(updated),
                link: `/profile.html?tab=${['cancelled', 'completed', 'delivered'].includes(updated.status) ? 'history' : 'tracking'}`
            });
        }

        updated.payment = await getOrderPayment(orderId);
        res.json({ success: true, message: 'อัปเดตสถานะการจัดส่งเรียบร้อยแล้ว', data: { ...updated, next_statuses: nextStatuses(updated.status) } });
    } catch (err) {
        next(err);
    }
});

// Buyer actions on their own order: cancel before the store prepares it, and confirm the parcel arrived
function buyerAction({ path, allowed, status, note, refused, done, title }) {
    router.post(path, authenticate, async (req, res, next) => {
        try {
            const order = await db.get('SELECT * FROM orders WHERE id = ? AND buyer_id = ?', [parseInt(req.params.id, 10), req.user.id]);
            if (!order) return res.status(404).json({ success: false, message: 'ไม่พบคำสั่งซื้อนี้' });
            if (!allowed.includes(order.status)) return res.status(409).json({ success: false, message: refused });

            const updated = await changeOrderStatus(order, { status, userId: req.user.id, note });
            const store = await db.get('SELECT user_id FROM stores WHERE id = ?', [order.store_id]);
            await notify(store && store.user_id, {
                type: 'order_status',
                title: `${title} #${order.id}`,
                message: `ยอดรวม ฿${Number(order.grand_total).toLocaleString()}`,
                link: `/seller-order.html?id=${order.id}`
            });
            res.json({ success: true, message: done, data: updated });
        } catch (err) {
            next(err);
        }
    });
}

// POST /api/orders/:id/cancel
buyerAction({
    path: '/:id/cancel',
    allowed: BUYER_CANCEL_STATUSES,
    status: 'cancelled',
    note: 'ผู้ซื้อยกเลิกคำสั่งซื้อ',
    refused: 'ยกเลิกไม่ได้แล้ว เพราะร้านค้าเริ่มเตรียมสินค้าหรือคำสั่งซื้อสิ้นสุดแล้ว กรุณาติดต่อร้านค้า',
    done: 'ยกเลิกคำสั่งซื้อเรียบร้อยแล้ว',
    title: 'ผู้ซื้อยกเลิกคำสั่งซื้อ'
});

// POST /api/orders/:id/received
buyerAction({
    path: '/:id/received',
    allowed: BUYER_RECEIVE_STATUSES,
    status: 'delivered',
    note: 'ผู้ซื้อยืนยันว่าได้รับสินค้าแล้ว',
    refused: 'ยืนยันการรับสินค้าได้เมื่อร้านค้าจัดส่งแล้วเท่านั้น',
    done: 'บันทึกว่าได้รับสินค้าแล้ว ขอบคุณที่ร่วมสนับสนุน',
    title: 'ผู้ซื้อได้รับสินค้าแล้ว'
});

function getOrderPayment(orderId) {
    return db.get('SELECT id, method, amount, status, created_at FROM payments WHERE order_id = ?', [orderId]);
}

module.exports = router;
