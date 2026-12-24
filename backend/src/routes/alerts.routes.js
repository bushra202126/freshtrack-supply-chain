/**
 * Scope 7 — Automated spoilage, temperature excursion, and delay alert routes.
 */
const express = require('express');
const { z } = require('zod');
const alertsController = require('../controllers/alerts.controller');
const { authenticate } = require('../middleware/auth');
const { authorize } = require('../middleware/rbac');
const { validate } = require('../middleware/validate');

const router = express.Router();

const idParamSchema = z.object({
  id: z.coerce.number().int().positive()
});

const listAlertsQuerySchema = z.object({
  unread: z.enum(['true', 'false']).optional(),
  unresolved: z.enum(['true', 'false']).optional(),
  is_read: z.enum(['true', 'false']).optional(),
  is_resolved: z.enum(['true', 'false']).optional(),
  severity: z.enum(['low', 'medium', 'high', 'critical']).optional(),
  type: z
    .enum(['delayed_shipment', 'approaching_expiry', 'temperature_excursion', 'low_freshness'])
    .optional(),
  alert_type: z
    .enum(['delayed_shipment', 'approaching_expiry', 'temperature_excursion', 'low_freshness'])
    .optional(),
  target_role: z
    .enum(['farmer', 'transporter', 'warehouse_manager', 'shop_owner', 'admin'])
    .optional(),
  batch_id: z.coerce.number().int().positive().optional()
});

const runChecksBodySchema = z
  .object({
    batch_id: z.coerce.number().int().positive().optional()
  })
  .optional()
  .default({});

router.use(authenticate);

router.get('/', validate({ query: listAlertsQuerySchema }), alertsController.listAlerts);

router.patch('/:id/read', validate({ params: idParamSchema }), alertsController.markAlertRead);

router.patch(
  '/:id/resolve',
  authorize('farmer', 'transporter', 'warehouse_manager', 'shop_owner', 'admin'),
  validate({ params: idParamSchema }),
  alertsController.resolveAlert
);

router.post(
  '/run-checks',
  authorize('admin', 'warehouse_manager'),
  validate({ body: runChecksBodySchema }),
  alertsController.runAlertChecks
);

module.exports = router;
