// 3D model requests (Tripo AI): sellers ask, admins generate, check and publish. See services/model3dRequests.js
const express = require('express');
const router = express.Router();
const model3d = require('../services/model3dRequests');
const { authenticate, authorize } = require('../middleware/auth');
const { logAdmin } = require('../services/adminLog');

const sellerOnly = [authenticate, authorize('seller')];
const adminOnly = [authenticate, authorize('admin')];

// GET /api/model3d/products/:productId - the latest request and the pictures that can be used
router.get('/products/:productId', sellerOnly, async (req, res, next) => {
    try {
        const product = await model3d.ownedProduct(req, req.params.productId);
        res.json({
            success: true,
            data: {
                request: model3d.present(await model3d.latestFor(product.id)),
                images: await model3d.selectableImages(product),
                has_model: !!product.model_3d_url
            }
        });
    } catch (err) {
        next(err);
    }
});

// POST /api/model3d/products/:productId/requests - { images: [{ url, view }], note }
router.post('/products/:productId/requests', sellerOnly, async (req, res, next) => {
    try {
        const request = await model3d.createRequest(req, req.params.productId, req.body);
        res.status(201).json({ success: true, message: 'ส่งคำขอโมเดล 3 มิติแล้ว รอผู้ดูแลสร้างให้', data: { request } });
    } catch (err) {
        next(err);
    }
});

// PUT /api/model3d/requests/:id/cancel - only while it waits for an admin
router.put('/requests/:id/cancel', sellerOnly, async (req, res, next) => {
    try {
        const request = await model3d.cancelRequest(req, req.params.id);
        res.json({ success: true, message: 'ยกเลิกคำขอแล้ว', data: { request } });
    } catch (err) {
        next(err);
    }
});

// DELETE /api/model3d/products/:productId/model - the seller takes the 3D model off their product
router.delete('/products/:productId/model', sellerOnly, async (req, res, next) => {
    try {
        await model3d.removeModel(req, req.params.productId);
        res.json({ success: true, message: 'นำโมเดล 3 มิติออกจากสินค้าแล้ว' });
    } catch (err) {
        next(err);
    }
});

// ---------- Admin ----------
// GET /api/model3d/admin/requests?status=pending,ready,failed (empty = all)
router.get('/admin/requests', adminOnly, async (req, res, next) => {
    try {
        res.json({ success: true, data: await model3d.listForAdmin(req.query.status) });
    } catch (err) {
        next(err);
    }
});

// GET /api/model3d/admin/balance - { configured, credits } (credits null when Tripo cannot be asked)
router.get('/admin/balance', adminOnly, async (req, res, next) => {
    try {
        res.json({ success: true, data: await model3d.balance() });
    } catch (err) {
        next(err);
    }
});

// POST /api/model3d/admin/requests/:id/generate - spends Tripo credits (about 40)
router.post('/admin/requests/:id/generate', adminOnly, async (req, res, next) => {
    try {
        const request = await model3d.generate(req.params.id, req.user.id);
        await logAdmin(req, 'product_model3d_generate', request.product_id, `request ${request.id}`);
        res.status(202).json({ success: true, message: 'ส่งงานให้ Tripo แล้ว กำลังสร้างโมเดล 3 มิติ', data: request });
    } catch (err) {
        next(err);
    }
});

// PUT /api/model3d/admin/requests/:id/publish
router.put('/admin/requests/:id/publish', adminOnly, async (req, res, next) => {
    try {
        const request = await model3d.publish(req.params.id);
        await logAdmin(req, 'product_model3d_publish', request.product_id, `request ${request.id}`);
        res.json({ success: true, message: 'เผยแพร่โมเดล 3 มิติในหน้าสินค้าแล้ว', data: request });
    } catch (err) {
        next(err);
    }
});

// PUT /api/model3d/admin/requests/:id/reject - { reason }
router.put('/admin/requests/:id/reject', adminOnly, async (req, res, next) => {
    try {
        const request = await model3d.reject(req.params.id, req.body && req.body.reason);
        await logAdmin(req, 'product_model3d_reject', request.product_id, `request ${request.id}`);
        res.json({ success: true, message: 'ปฏิเสธคำขอแล้ว และแจ้งผู้ขายแล้ว', data: request });
    } catch (err) {
        next(err);
    }
});

module.exports = router;
