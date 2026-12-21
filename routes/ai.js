const express = require('express');
const router = express.Router();
const geminiService = require('../services/geminiService');
const trellisService = require('../services/trellisService');
const { PUBLIC_DISABILITY_SQL } = require('../services/consent');
const db = require('../config/database');
const { authenticate, authorize } = require('../middleware/auth');

// GET /api/ai/status
router.get('/status', (req, res) => {
    res.json({
        success: true,
        configured: geminiService.isConfigured(),
        model_3d_configured: trellisService.isConfigured(),    // can the website make a 3D model from a photo?
        model: geminiService.modelName,
        tier: 'Free Tier (Google AI Studio)',
        free_tier_limits: '15 RPM, 1,500 RPD, 1M Context Window',
        features: [
            'AI Accessibility Chatbot (น้องใจดี)',
            'AI Storytelling Assistant for Disabled Artisans (ระบบช่วยเขียนเรื่องราว)',
            'Smart Matching Explainer (ระบบอธิบายเหตุผลการจับคู่สินค้า)',
            'Screen Reader / TTS Summarization'
        ]
    });
});

// POST /api/ai/set-key (admin only: changing the key affects the whole platform)
router.post('/set-key', authenticate, authorize('admin'), (req, res) => {
    const { apiKey } = req.body;
    if (!apiKey) {
        return res.status(400).json({ success: false, message: 'กรุณาระบุ API Key' });
    }

    const success = geminiService.setApiKey(apiKey.trim());
    res.json({
        success: true,
        message: 'บันทึก Gemini API Key เรียบร้อยแล้ว ระบบเปิดใช้งานโมเดล ' + geminiService.modelName,
        configured: geminiService.isConfigured()
    });
});

// POST /api/ai/chat
router.post('/chat', async (req, res, next) => {
    try {
        const { message, history } = req.body;
        if (!message) {
            return res.status(400).json({ success: false, message: 'กรุณาระบุข้อความ' });
        }

        // Fetch top featured products to provide real-time context
        const featuredProducts = await db.all(
            `SELECT p.id, p.name, p.price, p.story, s.store_name, ${PUBLIC_DISABILITY_SQL} as disability_type FROM products p JOIN stores s ON p.store_id = s.id WHERE p.is_active = 1 LIMIT 5`
        );

        const result = await geminiService.chat({
            message,
            history,
            marketplaceContext: {
                featuredProducts
            }
        });

        res.json({
            success: true,
            reply: result.reply,
            source: result.source,
            model: result.model || geminiService.modelName,
            note: result.note || null
        });
    } catch (err) {
        next(err);
    }
});

// The seller tools below use paid / limited AI quota, so they need a seller or admin account
const sellerOnly = [authenticate, authorize('seller', 'admin')];

// POST /api/ai/generate-story (Storytelling assistant for sellers)
router.post('/generate-story', sellerOnly, async (req, res, next) => {
    try {
        const { artisanName, disabilityType, craftName, rawNotes, goalTitle } = req.body;

        const story = await geminiService.generateStory({
            artisanName,
            disabilityType,
            craftName,
            rawNotes,
            goalTitle
        });

        res.json({
            success: true,
            data: story
        });
    } catch (err) {
        next(err);
    }
});

// POST /api/ai/generate-3d (Generate 3D Model with Microsoft TRELLIS.2)
router.post('/generate-3d', sellerOnly, async (req, res, next) => {
    try {
        const { imageUrl, prompt = '', artisanName = '', craftCategory = '' } = req.body;

        if (!imageUrl) {
            return res.status(400).json({
                success: false,
                message: 'กรุณาระบุ URL รูปภาพสินค้าที่ต้องการสร้างโมเดล 3 มิติ'
            });
        }

        const result = await trellisService.generate3DFromImage({
            imageUrl,
            prompt,
            artisanName,
            craftCategory
        });

        res.json({
            success: true,
            message: 'สร้างโมเดล 3 มิติด้วย TRELLIS.2 สำเร็จเรียบร้อย',
            data: result
        });
    } catch (err) {
        next(err);
    }
});

// POST /api/ai/autofill-product (Magic AI Product Assistant for Sellers)
router.post('/autofill-product', sellerOnly, async (req, res, next) => {
    try {
        const { imageUrl, prompt, sellerContext } = req.body;

        // Start from the seller's own store data
        const store = req.store || {};
        const context = {
            store_name: store.store_name, disability_type: store.disability_type,
            craft_technique: store.craft_technique, story: store.story,
            ...(sellerContext || {})
        };

        const result = await geminiService.autofillProduct({
            imageUrl,
            prompt,
            sellerContext: context
        });

        res.json({
            success: true,
            data: result,
            source: result.source || 'gemini_flash',
            note: result.note || null
        });
    } catch (err) {
        next(err);
    }
});

module.exports = router;


