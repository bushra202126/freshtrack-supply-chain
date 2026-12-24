/**
 * Auth controller: handles user registration, bcrypt login, and current profile.
 */
const bcrypt = require('bcryptjs');
const db = require('../config/db');
const { signAccessToken } = require('../utils/jwt');
const ApiError = require('../utils/apiError');

function sanitizeUser(user) {
  return {
    id: user.id,
    full_name: user.full_name,
    email: user.email,
    role: user.role,
    phone: user.phone,
    organization: user.organization,
    location: user.location,
    is_active: user.is_active,
    created_at: user.created_at,
    updated_at: user.updated_at
  };
}

async function register(req, res) {
  const { full_name, email, password, role, phone, organization, location } = req.body;
  const normalizedEmail = email.trim().toLowerCase();

  if (role === 'admin') {
    throw new ApiError(403, 'Admin accounts cannot be self-registered.');
  }

  const existing = await db.query(
    `SELECT id FROM users WHERE LOWER(email) = $1`,
    [normalizedEmail]
  );

  if (existing.rows.length > 0) {
    throw new ApiError(409, 'An account with this email already exists.');
  }

  const passwordHash = await bcrypt.hash(password, 10);

  const { rows } = await db.query(
    `INSERT INTO users (full_name, email, password_hash, role, phone, organization, location)
     VALUES ($1, $2, $3, $4, $5, $6, $7)
     RETURNING id, full_name, email, role, phone, organization, location, is_active, created_at, updated_at`,
    [
      full_name.trim(),
      normalizedEmail,
      passwordHash,
      role,
      phone || null,
      organization || null,
      location || null
    ]
  );

  const user = sanitizeUser(rows[0]);
  const token = signAccessToken(user);

  res.status(201).json({
    success: true,
    message: 'User registered successfully.',
    data: { token, user }
  });
}

async function login(req, res) {
  const { email, password } = req.body;
  const normalizedEmail = email.trim().toLowerCase();

  const { rows } = await db.query(
    `SELECT id, full_name, email, password_hash, role, phone, organization, location, is_active, created_at, updated_at
     FROM users
     WHERE LOWER(email) = $1`,
    [normalizedEmail]
  );

  if (rows.length === 0) {
    throw new ApiError(401, 'Invalid email or password.');
  }

  const userRow = rows[0];
  const passwordMatches = await bcrypt.compare(password, userRow.password_hash);
  if (!passwordMatches) {
    throw new ApiError(401, 'Invalid email or password.');
  }

  if (!userRow.is_active) {
    throw new ApiError(403, 'Account is deactivated. Please contact an administrator.');
  }

  const user = sanitizeUser(userRow);
  const token = signAccessToken(user);

  res.status(200).json({
    success: true,
    message: 'Login successful.',
    data: { token, user }
  });
}

async function getMe(req, res) {
  res.status(200).json({
    success: true,
    data: { user: req.user }
  });
}

module.exports = {
  register,
  login,
  getMe,
  sanitizeUser
};
