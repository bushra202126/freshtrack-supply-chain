/**
 * Centralized environment configuration loader with safe defaults.
 */
const path = require('path');
const dotenv = require('dotenv');

dotenv.config({ path: path.resolve(__dirname, '../../.env') });

function parseBoolean(value, defaultValue = false) {
  if (value === undefined || value === null || value === '') return defaultValue;
  return String(value).toLowerCase() === 'true';
}

function parseInteger(value, defaultValue) {
  const parsed = Number.parseInt(value, 10);
  return Number.isNaN(parsed) ? defaultValue : parsed;
}

const DEFAULT_CORS_ORIGINS = [
  'http://127.0.0.1:5500',
  'http://localhost:5500',
  'http://localhost:5000',
  'http://127.0.0.1:5000',
  'http://localhost:3000'
];

const corsOriginsRaw = process.env.CORS_ORIGINS;
const CORS_ORIGINS = corsOriginsRaw
  ? corsOriginsRaw.split(',').map((origin) => origin.trim()).filter(Boolean)
  : DEFAULT_CORS_ORIGINS;

const env = {
  NODE_ENV: process.env.NODE_ENV || 'development',
  PORT: parseInteger(process.env.PORT, 5000),
  DATABASE_URL:
    process.env.DATABASE_URL || 'postgres://postgres:postgres@localhost:5432/freshtrack',
  DB_SSL: parseBoolean(process.env.DB_SSL, false),
  JWT_SECRET: process.env.JWT_SECRET || 'freshtrack-dev-secret-change-in-production',
  JWT_EXPIRES_IN: process.env.JWT_EXPIRES_IN || '7d',
  QR_BASE_URL:
    process.env.QR_BASE_URL || 'http://127.0.0.1:5500/frontend/track.html',
  ML_SERVICE_URL: (process.env.ML_SERVICE_URL || 'http://127.0.0.1:8000').replace(/\/+$/, ''),
  ML_REQUEST_TIMEOUT_MS: parseInteger(process.env.ML_REQUEST_TIMEOUT_MS, 5000),
  ML_FALLBACK_ENABLED: parseBoolean(process.env.ML_FALLBACK_ENABLED, true),
  EXPIRY_ALERT_HOURS: parseInteger(process.env.EXPIRY_ALERT_HOURS, 48),
  ALERT_CRON_SCHEDULE: process.env.ALERT_CRON_SCHEDULE || '*/15 * * * *',
  ENABLE_ALERT_CRON: parseBoolean(process.env.ENABLE_ALERT_CRON, true),
  CORS_ORIGINS,
  SERVE_FRONTEND: parseBoolean(process.env.SERVE_FRONTEND, false)
};

module.exports = env;
