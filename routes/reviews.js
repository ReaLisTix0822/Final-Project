const express = require('express');
const router = express.Router();
const db = require('../config/database');
const { authenticate, authorize } = require('../middleware/auth');
const { notify } = require('../services/notificationService');
const { reviewState } = require('../services/orderRecordService');

const COMMENT_MAX = 2000;
const REFUSED = {
    own: 'ไม่สามารถรีวิวสินค้าของร้านตัวเองได้',
    reviewed: 'คุณรีวิวสินค้านี้ไปแล้ว',
    not_received: 'รีวิวได้เมื่อคุณซื้อและได้รับสินค้านี้แล้ว'
};

// POST /api/reviews (Buyer submit review)
router.post('/', authenticate, async (req, res, next) => {
    try {
        const productId = Number(req.body.product_id);
        const rating = Number(req.body.rating);
        const comment = String(req.body.comment ?? '').trim();

        if (!Number.isSafeInteger(productId) || productId < 1 || !Number.isInteger(rating) || rating < 1 || rating > 5) {
            return res.status(400).json({ success: false, message: 'กรุณาระบุคะแนน 1-5 ดาว และสินค้าที่ต้องการรีวิว' });
        }
        if (comment.length > COMMENT_MAX) {
            return res.status(400).json({ success: false, message: 'ข้อความรีวิวต้องไม่เกิน 2,000 ตัวอักษร' });
        }
        const state = await reviewState(req.user.id, productId);
        if (state !== 'ok') {
            return res.status(state === 'reviewed' ? 409 : 403).json({ success: false, review_state: state, message: REFUSED[state] });
        }

        // Checked again inside the INSERT, so a double click cannot save two reviews
        const result = await db.run(`
            INSERT INTO reviews (product_id, buyer_id, rating, comment, status)
            SELECT p.id, ?, ?, ?, 'approved' FROM products p
            WHERE p.id = ? AND NOT EXISTS (SELECT 1 FROM reviews r WHERE r.product_id = p.id AND r.buyer_id = ?)
        `, [req.user.id, rating, comment, productId, req.user.id]);
        if (!result.affectedRows) {
            return res.status(409).json({ success: false, review_state: 'reviewed', message: REFUSED.reviewed });
        }

        const review = await db.get('SELECT * FROM reviews WHERE id = ?', [result.insertId]);

        // Notify the store owner about the new review
        const reviewed = await db.get(`
            SELECT p.id, p.name, s.user_id as owner_id
            FROM products p JOIN stores s ON p.store_id = s.id
            WHERE p.id = ?
        `, [productId]);
        if (reviewed) {
            await notify(reviewed.owner_id, {
                type: 'review',
                title: `รีวิวใหม่ ${rating} ดาว`,
                message: reviewed.name,
                link: `/product-detail.html?id=${reviewed.id}`
            });
        }

        res.status(201).json({ success: true, message: 'ส่งความคิดเห็นและให้คะแนนสำเร็จ ขอบพระคุณครับ!', data: review });
    } catch (err) {
        next(err);
    }
});

// PUT /api/reviews/:id/reply (Seller reply to review)
router.put('/:id/reply', authenticate, authorize('seller', 'admin'), async (req, res, next) => {
    try {
        const reviewId = parseInt(req.params.id, 10);
        const { seller_reply } = req.body;

        if (!seller_reply) {
            return res.status(400).json({ success: false, message: 'กรุณากรอกข้อความตอบกลับ' });
        }

        const review = await db.get(`
            SELECT r.*, p.store_id 
            FROM reviews r
            JOIN products p ON r.product_id = p.id
            WHERE r.id = ?
        `, [reviewId]);

        if (!review) {
            return res.status(404).json({ success: false, message: 'ไม่พบข้อมูลรีวิว' });
        }

        if (req.user.role !== 'admin' && req.store && review.store_id !== req.store.id) {
            return res.status(403).json({ success: false, message: 'คุณไม่มีสิทธิ์ตอบกลับรีวิวของร้านอื่น' });
        }

        await db.run(`
            UPDATE reviews SET
                seller_reply = ?,
                seller_replied_at = CURRENT_TIMESTAMP
            WHERE id = ?
        `, [seller_reply, reviewId]);

        const updated = await db.get('SELECT * FROM reviews WHERE id = ?', [reviewId]);
        res.json({ success: true, message: 'ตอบกลับรีวิวเรียบร้อยแล้ว', data: updated });
    } catch (err) {
        next(err);
    }
});

// POST /api/reviews/:id/helpful - "This review was helpful" (review_votes). Pressing again takes the vote back.
router.post('/:id/helpful', authenticate, async (req, res, next) => {
    try {
        const reviewId = Number(req.params.id);
        if (!Number.isSafeInteger(reviewId) || reviewId < 1) return res.status(400).json({ success: false, message: 'รหัสรีวิวไม่ถูกต้อง' });
        const review = await db.get("SELECT id, buyer_id FROM reviews WHERE id = ? AND status = 'approved'", [reviewId]);
        if (!review) return res.status(404).json({ success: false, message: 'ไม่พบรีวิวนี้' });
        if (Number(review.buyer_id) === Number(req.user.id)) return res.status(403).json({ success: false, message: 'โหวตรีวิวของตัวเองไม่ได้' });

        let voted = false;
        const removed = await db.run('DELETE FROM review_votes WHERE review_id = ? AND user_id = ?', [reviewId, req.user.id]);
        if (!removed.affectedRows) {
            try {
                await db.run('INSERT INTO review_votes (review_id, user_id) VALUES (?, ?)', [reviewId, req.user.id]);
            } catch (err) {
                // Two clicks at once: the UNIQUE key keeps one vote
                if (!/duplicate|unique/i.test(`${err.code} ${err.message}`)) throw err;
            }
            voted = true;
        }
        const { n } = await db.get('SELECT COUNT(*) AS n FROM review_votes WHERE review_id = ?', [reviewId]);
        res.json({ success: true, voted, helpful_count: Number(n) || 0, message: voted ? 'ขอบคุณที่บอกว่ารีวิวนี้มีประโยชน์' : 'ยกเลิกการโหวตแล้ว' });
    } catch (err) {
        next(err);
    }
});

module.exports = router;
