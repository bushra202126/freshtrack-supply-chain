/**
 * Starts the FreshTrack Express HTTP server, initializes the background alert
 * cron job, and handles graceful shutdown signals.
 */
const app = require('./app');
const env = require('./config/env');
const db = require('./config/db');
const { startAlertCron, stopAlertCron } = require('./jobs/alertCron');

const server = app.listen(env.PORT, () => {
  console.log(`[FreshTrack] Express API listening on http://localhost:${env.PORT} (${env.NODE_ENV})`);
  startAlertCron();
});

async function shutdown(signal) {
  console.log(`[FreshTrack] Received ${signal}, shutting down gracefully...`);
  stopAlertCron();
  server.close(async () => {
    await db.closePool().catch(() => {});
    process.exit(0);
  });
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
