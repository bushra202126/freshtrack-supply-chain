/**
 * Scope 1 — Authentication routes: self-registration, login, and profile lookup.
 */
const express = require('express');
const { z } = require('zod');
const authController = require('../controllers/auth.controller');
const { authenticate } = require('../middleware/auth');
const { validate } = require('../middleware/validate');

const router = express.Router();

const registerSchema = z.preprocess(
  (data) => {
    if (data && typeof data === 'object' && !data.full_name && data.name) {
      return { ...data, full_name: data.name };
    }
    return data;
  },
  z.object({
    full_name: z.string().trim().min(2, 'Full name must be at least 2 characters').max(150),
    email: z.string().trim().email('Valid email address is required').max(150),
    password: z.string().min(6, 'Password must be at least 6 characters').max(128),
    role: z.enum(['farmer', 'transporter', 'warehouse_manager', 'shop_owner', 'admin']),
    phone: z.string().trim().max(40).optional().nullable(),
    organization: z.string().trim().max(150).optional().nullable(),
    location: z.string().trim().max(255).optional().nullable()
  })
);

const loginSchema = z.object({
  email: z.string().trim().email('Valid email address is required'),
  password: z.string().min(1, 'Password is required')
});

router.post('/register', validate({ body: registerSchema }), authController.register);
router.post('/login', validate({ body: loginSchema }), authController.login);
router.get('/me', authenticate, authController.getMe);

module.exports = router;
