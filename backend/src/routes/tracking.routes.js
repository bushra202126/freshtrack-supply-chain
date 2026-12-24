/**
 * Scope 3 — End-to-end farm-to-retail tracking timeline routes.
 */
const express = require('express');
const { z } = require('zod');
const trackingController = require('../controllers/tracking.controller');
const { authenticate } = require('../middleware/auth');
const { authorize } = require('../middleware/rbac');
const { validate } = require('../middleware/validate');

const router = express.Router();

const LIFECYCLE_STAGES = [
  'harvested',
  'in_transit',
  'in_warehouse',
  'out_for_delivery',
  'delivered_to_shop',
  'sold',
  'flagged',
  'expired'
];

const batchIdParamSchema = z.object({
  batchId: z.coerce.number().int().positive()
});

const trackingQuerySchema = z.object({
  order: z.enum(['asc', 'desc']).optional()
});

const addEventSchema = z.object({
  stage: z.enum(LIFECYCLE_STAGES),
  status: z.string().trim().min(2).max(40).optional(),
  location: z.string().trim().min(2).max(255),
  shipment_id: z.coerce.number().int().positive().optional().nullable(),
  temperature_c: z.coerce.number().min(-50).max(80).optional().nullable(),
  humidity_pct: z.coerce.number().min(0).max(100).optional().nullable(),
  storage_type: z.string().trim().max(60).optional(),
  notes: z.string().trim().max(1000).optional().nullable(),
  event_time: z
    .string()
    .refine((val) => !Number.isNaN(Date.parse(val)), { message: 'Must be a valid ISO date/time string' })
    .optional()
});

router.use(authenticate);

router.get(
  '/:batchId',
  validate({ params: batchIdParamSchema, query: trackingQuerySchema }),
  trackingController.getBatchTracking
);

router.post(
  '/:batchId/events',
  authorize('farmer', 'transporter', 'warehouse_manager', 'shop_owner', 'admin'),
  validate({ params: batchIdParamSchema, body: addEventSchema }),
  trackingController.addTrackingEvent
);

module.exports = router;
