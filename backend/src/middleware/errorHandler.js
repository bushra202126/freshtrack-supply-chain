/**
 * Express 5 404 handler and centralized error serializer (handles ApiError,
 * Zod validation errors, JWT failures, and PostgreSQL error codes).
 */
const env = require('../config/env');
const ApiError = require('../utils/apiError');

function notFoundHandler(req, res, next) {
  next(new ApiError(404, `Route not found: ${req.method} ${req.originalUrl}`));
}

function errorHandler(err, req, res, next) {
  if (res.headersSent) {
    return next(err);
  }

  let statusCode = err.statusCode || 500;
  let message = err.message || 'Internal server error';
  let details = err.details || undefined;

  if (err.name === 'JsonWebTokenError' || err.name === 'TokenExpiredError') {
    statusCode = 401;
    message = 'Invalid or expired authentication token.';
  } else if (err.name === 'ZodError') {
    statusCode = 400;
    message = 'Validation failed.';
    details = err.issues?.map((issue) => ({
      path: issue.path.join('.'),
      message: issue.message
    }));
  } else if (err.message && err.message.startsWith('Origin ') && err.message.includes('CORS')) {
    statusCode = 403;
  } else if (err.code === '23505') {
    statusCode = 409;
    message = 'A record with the provided unique value already exists.';
    details = err.detail || undefined;
  } else if (err.code === '23503') {
    statusCode = 400;
    message = 'Referenced record does not exist.';
    details = err.detail || undefined;
  } else if (err.code === '22P02' || err.code === '23514') {
    statusCode = 400;
    message = 'Invalid input format or constraint violation.';
    details = err.detail || undefined;
  } else if (err.code === 'ECONNREFUSED' || err.code === 'ENOTFOUND') {
    statusCode = 503;
    message = 'Database or dependent service is currently unavailable.';
  }

  if (statusCode >= 500 && env.NODE_ENV !== 'test') {
    console.error('[Error]', err);
  }

  const payload = {
    success: false,
    error: {
      message,
      ...(details ? { details } : {}),
      ...(env.NODE_ENV === 'development' && statusCode >= 500 ? { stack: err.stack } : {})
    }
  };

  return res.status(statusCode).json(payload);
}

module.exports = {
  notFoundHandler,
  errorHandler
};
