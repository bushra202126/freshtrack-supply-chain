/**
 * Scope 6 — ML shelf-life estimation and batch prediction history routes.
 */
const express = require('express');
const { z } = require('zod');
const predictionsController = require('../controllers/predictions.controller');
const { authenticate } = require('../middleware/auth');
const { authorize } = require('../middleware/rbac');
const { validate } = require('../middleware/validate');

const router = express.Router();

const batchIdParamSchema = z.object({
  batchId: z.coerce.number().int().positive()
});

const estimateSchema = z.object({
  food_type: z.string().trim().min(2).max(80),
  temperature: z.coerce.number().min(-50).max(80),
  transportation_time: z.coerce.number().min(0).max(2000).optional().default(0),
  humidity: z.coerce.number().min(0).max(100).optional(),
  hours_since_harvest: z.coerce.number().min(0).max(5000).optional()
});

const batchPredictionOverrideSchema = z
  .object({
    temperature: z.coerce.number().min(-50).max(80).optional(),
    transportation_time: z.coerce.number().min(0).max(2000).optional(),
    humidity: z.coerce.number().min(0).max(100).optional(),
    hours_since_harvest: z.coerce.number().min(0).max(5000).optional()
  })
  .optional()
  .default({});

router.use(authenticate);

router.post(
  '/estimate',
  validate({ body: estimateSchema }),
  predictionsController.estimateShelfLife
);

router.post(
  '/batch/:batchId',
  authorize('farmer', 'transporter', 'warehouse_manager', 'shop_owner', 'admin'),
  validate({ params: batchIdParamSchema, body: batchPredictionOverrideSchema }),
  predictionsController.predictForBatch
);

router.get(
  '/batch/:batchId',
  validate({ params: batchIdParamSchema }),
  predictionsController.getBatchPredictions
);

module.exports = router;
