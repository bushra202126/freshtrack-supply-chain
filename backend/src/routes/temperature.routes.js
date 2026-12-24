/**
 * Scope 4 — Storage and transit temperature logging routes.
 */
const express = require('express');
const { z } = require('zod');
const temperatureController = require('../controllers/temperature.controller');
const { authenticate } = require('../middleware/auth');
const { authorize } = require('../middleware/rbac');
const { validate } = require('../middleware/validate');

const router = express.Router();

const idParamSchema = z.object({
  id: z.coerce.number().int().positive()
});

const orderQuerySchema = z.object({
  order: z.enum(['asc', 'desc']).optional()
});

const createTempLogSchema = z.object({
  batch_id: z.coerce.number().int().positive(),
  shipment_id: z.coerce.number().int().positive().optional().nullable(),
  storage_type: z.string().trim().min(2).max(60),
  location: z.string().trim().min(2).max(255),
  temperature_c: z.coerce.number().min(-50).max(80),
  humidity_pct: z.coerce.number().min(0).max(100).optional().nullable(),
  recorded_at: z
    .string()
    .refine((val) => !Number.isNaN(Date.parse(val)), { message: 'Must be a valid ISO date/time string' })
    .optional(),
  notes: z.string().trim().max(500).optional().nullable()
});

router.post(
  '/temperature-logs',
  authenticate,
  authorize('farmer', 'transporter', 'warehouse_manager', 'shop_owner', 'admin'),
  validate({ body: createTempLogSchema }),
  temperatureController.createTemperatureLog
);

router.get(
  '/batches/:id/temperature-logs',
  authenticate,
  validate({ params: idParamSchema, query: orderQuerySchema }),
  temperatureController.getBatchTemperatureLogs
);

module.exports = router;
