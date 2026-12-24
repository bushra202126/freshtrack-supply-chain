/**
 * Scope 4 — Transportation shipment creation, filtering, and delivery/location updates.
 */
const express = require('express');
const { z } = require('zod');
const shipmentsController = require('../controllers/shipments.controller');
const { authenticate } = require('../middleware/auth');
const { authorize } = require('../middleware/rbac');
const { validate } = require('../middleware/validate');

const router = express.Router();

const SHIPMENT_STATUSES = [
  'pending',
  'dispatched',
  'in_transit',
  'delayed',
  'delivered',
  'cancelled'
];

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

const createShipmentSchema = z.object({
  batch_id: z.coerce.number().int().positive(),
  transporter_id: z.coerce.number().int().positive().optional().nullable(),
  origin_location: z.string().trim().min(2).max(255),
  destination_location: z.string().trim().min(2).max(255),
  vehicle_number: z.string().trim().min(2).max(80),
  driver_name: z.string().trim().min(2).max(150),
  status: z.enum(SHIPMENT_STATUSES).optional(),
  dispatched_at: isoDateString.optional().nullable(),
  expected_arrival_at: isoDateString,
  current_location: z.string().trim().min(2).max(255).optional(),
  latitude: z.coerce.number().min(-90).max(90).optional().nullable(),
  longitude: z.coerce.number().min(-180).max(180).optional().nullable(),
  notes: z.string().trim().max(1000).optional().nullable(),
  batch_stage: z.enum(LIFECYCLE_STAGES).optional()
});

const listShipmentsQuerySchema = z.object({
  status: z.enum(SHIPMENT_STATUSES).optional(),
  batch_id: z.coerce.number().int().positive().optional(),
  transporter_id: z.coerce.number().int().positive().optional(),
  delayed: z.enum(['true', 'false']).optional()
});

const updateShipmentSchema = z.object({
  status: z.enum(SHIPMENT_STATUSES).optional(),
  current_location: z.string().trim().min(2).max(255).optional(),
  latitude: z.coerce.number().min(-90).max(90).optional().nullable(),
  longitude: z.coerce.number().min(-180).max(180).optional().nullable(),
  dispatched_at: isoDateString.optional(),
  expected_arrival_at: isoDateString.optional(),
  actual_arrival_at: isoDateString.optional(),
  vehicle_number: z.string().trim().min(2).max(80).optional(),
  driver_name: z.string().trim().min(2).max(150).optional(),
  notes: z.string().trim().max(1000).optional(),
  batch_stage: z.enum(LIFECYCLE_STAGES).optional()
});

router.use(authenticate);

router.post(
  '/',
  authorize('transporter', 'warehouse_manager', 'admin'),
  validate({ body: createShipmentSchema }),
  shipmentsController.createShipment
);

router.get('/', validate({ query: listShipmentsQuerySchema }), shipmentsController.listShipments);
router.get('/:id', validate({ params: idParamSchema }), shipmentsController.getShipmentById);

router.patch(
  '/:id',
  authorize('transporter', 'warehouse_manager', 'admin'),
  validate({ params: idParamSchema, body: updateShipmentSchema }),
  shipmentsController.updateShipment
);

module.exports = router;
