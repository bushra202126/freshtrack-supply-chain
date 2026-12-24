/**
 * Scope 2 — Food batch registration, filtering, stage status updates, and QR PNG/JSON routes.
 */
const express = require('express');
const { z } = require('zod');
const batchesController = require('../controllers/batches.controller');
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

const isoDateString = z
  .string()
  .refine((val) => !Number.isNaN(Date.parse(val)), { message: 'Must be a valid ISO date/time string' });

const idParamSchema = z.object({
  id: z.coerce.number().int().positive()
});

const createBatchSchema = z.object({
  product_name: z.string().trim().min(2).max(150),
  food_type: z.string().trim().min(2).max(80),
  variety: z.string().trim().max(120).optional().nullable(),
  quantity: z.coerce.number().positive('Quantity must be greater than 0'),
  unit: z.string().trim().min(1).max(30).optional().default('kg'),
  farm_origin: z.string().trim().min(2).max(255),
  harvest_date: isoDateString,
  expected_expiry_at: isoDateString,
  notes: z.string().trim().max(1000).optional().nullable(),
  farmer_id: z.coerce.number().int().positive().optional()
});

const listBatchesQuerySchema = z.object({
  status: z.string().trim().max(50).optional(),
  stage: z.enum(LIFECYCLE_STAGES).optional(),
  food_type: z.string().trim().max(80).optional(),
  farmer: z.string().trim().max(150).optional(),
  farmer_id: z.coerce.number().int().positive().optional(),
  search: z.string().trim().max(150).optional()
});

const updateStatusSchema = z
  .object({
    stage: z.enum(LIFECYCLE_STAGES).optional(),
    status: z.enum(LIFECYCLE_STAGES).optional(),
    location: z.string().trim().min(2).max(255).optional(),
    temperature_c: z.coerce.number().min(-50).max(80).optional(),
    notes: z.string().trim().max(1000).optional()
  })
  .refine((data) => Boolean(data.stage || data.status), {
    message: 'Either stage or status must be provided'
  });

const qrQuerySchema = z.object({
  format: z.enum(['json', 'png']).optional()
});

router.use(authenticate);

router.post(
  '/',
  authorize('farmer', 'admin'),
  validate({ body: createBatchSchema }),
  batchesController.createBatch
);

router.get('/', validate({ query: listBatchesQuerySchema }), batchesController.listBatches);
router.get('/:id', validate({ params: idParamSchema }), batchesController.getBatchById);
router.get(
  '/:id/qr',
  validate({ params: idParamSchema, query: qrQuerySchema }),
  batchesController.getBatchQr
);

router.patch(
  '/:id/status',
  authorize('farmer', 'transporter', 'warehouse_manager', 'shop_owner', 'admin'),
  validate({ params: idParamSchema, body: updateStatusSchema }),
  batchesController.updateBatchStatus
);

module.exports = router;
