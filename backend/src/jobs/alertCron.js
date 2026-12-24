/**
 * Periodic node-cron job running automated alert checks (default every 15 min).
 */
const cron = require('node-cron');
const env = require('../config/env');
const alertService = require('../services/alertService');

let scheduledTask = null;

function startAlertCron() {
  if (!env.ENABLE_ALERT_CRON || env.NODE_ENV === 'test') {
    return null;
  }

  if (!cron.validate(env.ALERT_CRON_SCHEDULE)) {
    console.warn(`[AlertCron] Invalid cron expression "${env.ALERT_CRON_SCHEDULE}", skipping.`);
    return null;
  }

  scheduledTask = cron.schedule(env.ALERT_CRON_SCHEDULE, async () => {
    try {
      const summary = await alertService.runAllChecks();
      console.log(
        `[AlertCron] Check completed: created=${summary.created}, updated=${summary.updated}`
      );
    } catch (err) {
      console.error('[AlertCron] Failed to run scheduled alert checks:', err.message);
    }
  });

  console.log(`[AlertCron] Scheduled with pattern "${env.ALERT_CRON_SCHEDULE}"`);
  return scheduledTask;
}

function stopAlertCron() {
  if (scheduledTask) {
    scheduledTask.stop();
    scheduledTask = null;
  }
}

module.exports = {
  startAlertCron,
  stopAlertCron
};
