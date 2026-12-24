/**
 * Scope 1 — Admin user management routes (RBAC restricted to 'admin').
 */
const express = require('express');
const { z } = require('zod');
const usersController = require('../controllers/users.controller');
const { authenticate } = require('../middleware/auth');
const { authorize } = require('../middleware/rbac');
const { validate } = require('../middleware/validate');

const router = express.Router();

const idParamSchema = z.object({
  id: z.coerce.number().int().positive()
});

const listUsersQuerySchema = z.object({
  role: z.enum(['farmer', 'transporter', 'warehouse_manager', 'shop_owner', 'admin']).optional(),
  is_active: z.enum(['true', 'false']).optional(),
  search: z.string().trim().max(100).optional()
});

const createUserSchema = z.object({
  full_name: z.string().trim().min(2).max(150),
  email: z.string().trim().email().max(150),
  password: z.string().min(6).max(128),
  role: z.enum(['farmer', 'transporter', 'warehouse_manager', 'shop_owner', 'admin']),
  phone: z.string().trim().max(40).optional().nullable(),
  organization: z.string().trim().max(150).optional().nullable(),
  location: z.string().trim().max(255).optional().nullable(),
  is_active: z.boolean().optional()
});

const updateStatusSchema = z.object({
  is_active: z.boolean()
});

router.use(authenticate, authorize('admin'));

router.get('/', validate({ query: listUsersQuerySchema }), usersController.listUsers);
router.post('/', validate({ body: createUserSchema }), usersController.createUserByAdmin);
router.patch(
  '/:id/status',
  validate({ params: idParamSchema, body: updateStatusSchema }),
  usersController.updateUserStatus
);

module.exports = router;
