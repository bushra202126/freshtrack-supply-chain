/**
 * JWT authentication middleware: verifies Bearer tokens and loads the active
 * user record from PostgreSQL onto req.user.
 */
const db = require('../config/db');
const { verifyAccessToken } = require('../utils/jwt');
const ApiError = require('../utils/apiError');

async function authenticate(req, res, next) {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      throw new ApiError(401, 'Authentication required. Provide a Bearer token.');
    }

    const token = authHeader.slice(7).trim();
    if (!token) {
      throw new ApiError(401, 'Authentication token is missing.');
    }

    const payload = verifyAccessToken(token);
    const userId = payload.sub;

    const { rows } = await db.query(
      `SELECT id, full_name, email, role, phone, organization, location, is_active, created_at
       FROM users
       WHERE id = $1`,
      [userId]
    );

    if (rows.length === 0) {
      throw new ApiError(401, 'User account no longer exists.');
    }

    const user = rows[0];
    if (!user.is_active) {
      throw new ApiError(403, 'Your account has been deactivated. Contact an administrator.');
    }

    req.user = user;
    next();
  } catch (err) {
    next(err);
  }
}

module.exports = { authenticate };
