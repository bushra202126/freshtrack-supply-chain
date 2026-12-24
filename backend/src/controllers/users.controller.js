/**
 * Admin users controller: lists accounts, creates users, and toggles active status.
 */
const bcrypt = require('bcryptjs');
const db = require('../config/db');
const ApiError = require('../utils/apiError');
const { sanitizeUser } = require('./auth.controller');

async function listUsers(req, res) {
  const { role, is_active, search } = req.validated?.query || req.query;
  const conditions = [];
  const params = [];

  if (role) {
    params.push(role);
    conditions.push(`role = $${params.length}`);
  }

  if (is_active !== undefined) {
    params.push(is_active === 'true' || is_active === true);
    conditions.push(`is_active = $${params.length}`);
  }

  if (search) {
    params.push(`%${search.trim()}%`);
    conditions.push(
      `(full_name ILIKE $${params.length} OR email ILIKE $${params.length} OR COALESCE(organization, '') ILIKE $${params.length})`
    );
  }

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

  const { rows } = await db.query(
    `SELECT id, full_name, email, role, phone, organization, location, is_active, created_at, updated_at
     FROM users
     ${whereClause}
     ORDER BY created_at DESC, id DESC`,
    params
  );

  res.status(200).json({
    success: true,
    data: {
      count: rows.length,
      users: rows.map(sanitizeUser)
    }
  });
}

async function createUserByAdmin(req, res) {
  const { full_name, email, password, role, phone, organization, location, is_active } = req.body;
  const normalizedEmail = email.trim().toLowerCase();

  const existing = await db.query(
    `SELECT id FROM users WHERE LOWER(email) = $1`,
    [normalizedEmail]
  );
  if (existing.rows.length > 0) {
    throw new ApiError(409, 'An account with this email already exists.');
  }

  const passwordHash = await bcrypt.hash(password, 10);
  const { rows } = await db.query(
    `INSERT INTO users (full_name, email, password_hash, role, phone, organization, location, is_active)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
     RETURNING id, full_name, email, role, phone, organization, location, is_active, created_at, updated_at`,
    [
      full_name.trim(),
      normalizedEmail,
      passwordHash,
      role,
      phone || null,
      organization || null,
      location || null,
      is_active !== undefined ? Boolean(is_active) : true
    ]
  );

  res.status(201).json({
    success: true,
    message: 'User account created successfully.',
    data: { user: sanitizeUser(rows[0]) }
  });
}

async function updateUserStatus(req, res) {
  const userId = Number(req.validated?.params?.id ?? req.params.id);
  const { is_active } = req.body;

  if (userId === req.user.id && is_active === false) {
    throw new ApiError(400, 'Administrators cannot deactivate their own active account.');
  }

  const { rows } = await db.query(
    `UPDATE users
     SET is_active = $1
     WHERE id = $2
     RETURNING id, full_name, email, role, phone, organization, location, is_active, created_at, updated_at`,
    [is_active, userId]
  );

  if (rows.length === 0) {
    throw new ApiError(404, `User #${userId} not found.`);
  }

  res.status(200).json({
    success: true,
    message: `User account ${is_active ? 'activated' : 'deactivated'} successfully.`,
    data: { user: sanitizeUser(rows[0]) }
  });
}

module.exports = {
  listUsers,
  createUserByAdmin,
  updateUserStatus
};
