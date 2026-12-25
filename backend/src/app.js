/**
 * Express 5 application entrypoint: configures security middleware, CORS,
 * health diagnostics, all 10 domain API routers, optional static frontend serving,
 * and unified 404/error handling.
 */
const path = require('path');
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const morgan = require('morgan');

const env = require('./config/env');
const corsOptions = require('./config/cors');
const db = require('./config/db');
const mlService = require('./services/mlService');
const { notFoundHandler, errorHandler } = require('./middleware/errorHandler');

const authRoutes = require('./routes/auth.routes');
const usersRoutes = require('./routes/users.routes');
const batchesRoutes = require('./routes/batches.routes');
const trackingRoutes = require('./routes/tracking.routes');
const shipmentsRoutes = require('./routes/shipments.routes');
const temperatureRoutes = require('./routes/temperature.routes');
const qrRoutes = require('./routes/qr.routes');
const predictionsRoutes = require('./routes/predictions.routes');
const alertsRoutes = require('./routes/alerts.routes');
const dashboardRoutes = require('./routes/dashboard.routes');

const app = express();

app.use(
  helmet({
    crossOriginResourcePolicy: { policy: 'cross-origin' }
  })
);
app.use(cors(corsOptions));
app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: true }));

if (env.NODE_ENV !== 'test') {
  app.use(morgan(env.NODE_ENV === 'production' ? 'combined' : 'dev'));
}

app.get('/api/health', async (req, res) => {
  let dbHealthy = false;
  let dbTime = null;
  let dbError = null;

  try {
    const row = await db.checkConnection();
    dbHealthy = true;
    dbTime = row?.now || null;
  } catch (err) {
    dbError = err.message;
  }

  const mlInfo = await mlService.getModelInfo();

  res.status(dbHealthy ? 200 : 503).json({
    success: dbHealthy,
    service: 'freshtrack-backend',
    timestamp: new Date().toISOString(),
    database: {
      connected: dbHealthy,
      server_time: dbTime,
      ...(dbError ? { error: dbError } : {})
    },
    ml_service: {
      available: mlInfo.available,
      model_version: mlInfo.model_version || null,
      url: env.ML_SERVICE_URL
    }
  });
});

app.use('/api/auth', authRoutes);
app.use('/api/users', usersRoutes);
app.use('/api/batches', batchesRoutes);
app.use('/api/tracking', trackingRoutes);
app.use('/api/shipments', shipmentsRoutes);
app.use('/api', temperatureRoutes);
app.use('/api/qr', qrRoutes);
app.use('/api/predictions', predictionsRoutes);
app.use('/api/alerts', alertsRoutes);
app.use('/api/dashboard', dashboardRoutes);

if (env.SERVE_FRONTEND) {
  const frontendDir = path.resolve(__dirname, '../../frontend');
  app.use(express.static(frontendDir));
} else {
  const consoleDir = path.resolve(__dirname, 'public');
  app.use('/console', express.static(consoleDir));
  app.get('/', (req, res) => {
    res.sendFile('index.html', { root: consoleDir });
  });
}

// Express 5 compatible 404 catch-all (no bare '*' route)
app.use(notFoundHandler);
app.use(errorHandler);

module.exports = app;
