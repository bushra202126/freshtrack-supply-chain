/**
 * Scope 5 — Public read-only QR code scanning routes (no authentication required).
 */
const express = require('express');
const { z } = require('zod');
const qrController = require('../controllers/qr.controller');
const { validate } = require('../middleware/validate');

const router = express.Router();

const codeParamSchema = z.object({
  code: z.string().trim().min(1).max(128)
});

const codeQuerySchema = z.object({
  code: z.string().trim().min(1).max(128)
});

// Public read-only QR scanning endpoints (no login required)
router.get('/', validate({ query: codeQuerySchema }), qrController.scanPublicQr);
router.get('/:code', validate({ params: codeParamSchema }), qrController.scanPublicQr);

module.exports = router;
