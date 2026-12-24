/**
 * CORS allowlist configuration for Live Server, Vite, and Postman clients.
 */
const env = require('./env');

const corsOptions = {
  origin(origin, callback) {
    // Allow non-browser clients (Postman, curl, server-to-server)
    if (!origin) {
      return callback(null, true);
    }

    if (env.CORS_ORIGINS.includes('*') || env.CORS_ORIGINS.includes(origin)) {
      return callback(null, true);
    }

    return callback(new Error(`Origin ${origin} is not allowed by CORS policy`));
  },
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization']
};

module.exports = corsOptions;
