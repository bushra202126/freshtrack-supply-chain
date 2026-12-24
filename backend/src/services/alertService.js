/**
 * Automated alert engine: evaluates delayed shipments, approaching expiry
 * windows, temperature excursions, and low freshness scores while preventing
 * duplicate active unresolved alerts.
 */
const db = require('../config/db');
const env = require('../config/env');
const { isTemperatureSafe } = require('../config/foodThresholds');

function targetRoleForStage(stage) {
  switch (stage) {
    case 'in_transit':
    case 'out_for_delivery':
      return 'transporter';
    case 'in_warehouse':
      return 'warehouse_manager';
    case 'delivered_to_shop':
      return 'shop_owner';
    default:
      return 'farmer';
  }
}

async function upsertActiveAlert({
  batchId,
  shipmentId = null,
  targetRole,
  alertType,
  severity,
  title,
  message
}) {
  const existing = await db.query(
    `SELECT id, severity, message
     FROM alerts
     WHERE batch_id = $1
       AND alert_type = $2
       AND COALESCE(shipment_id, 0) = COALESCE($3, 0)
       AND is_resolved = FALSE
     LIMIT 1`,
    [batchId, alertType, shipmentId]
  );

  if (existing.rows.length > 0) {
    const current = existing.rows[0];
    if (current.severity !== severity || current.message !== message) {
      const updated = await db.query(
        `UPDATE alerts
         SET severity = $1, title = $2, message = $3, target_role = $4
         WHERE id = $5
         RETURNING *`,
        [severity, title, message, targetRole, current.id]
      );
      return { action: 'updated', alert: updated.rows[0] };
    }
    return { action: 'unchanged', alert: current };
  }

  const inserted = await db.query(
    `INSERT INTO alerts (
      batch_id, shipment_id, target_role, alert_type, severity, title, message
    ) VALUES ($1, $2, $3, $4, $5, $6, $7)
    ON CONFLICT (batch_id, alert_type, COALESCE(shipment_id, 0)) WHERE is_resolved = FALSE
    DO NOTHING
    RETURNING *`,
    [batchId, shipmentId, targetRole, alertType, severity, title, message]
  );

  if (inserted.rows.length === 0) {
    return { action: 'unchanged', alert: null };
  }

  return { action: 'created', alert: inserted.rows[0] };
}

async function checkDelayedShipments(batchId = null) {
  const params = [];
  let filterSql = '';
  if (batchId) {
    params.push(batchId);
    filterSql = 'AND s.batch_id = $1';
  }

  const { rows } = await db.query(
    `SELECT s.id, s.batch_id, s.expected_arrival_at, s.destination_location, s.status,
            fb.batch_code, fb.product_name
     FROM shipments s
     JOIN food_batches fb ON fb.id = s.batch_id
     WHERE s.expected_arrival_at < NOW()
       AND s.status NOT IN ('delivered', 'cancelled')
       ${filterSql}`,
    params
  );

  const results = [];
  for (const shipment of rows) {
    const delayHours = Math.max(
      0.1,
      Number(((Date.now() - new Date(shipment.expected_arrival_at).getTime()) / 3600000).toFixed(1))
    );
    const severity = delayHours > 6 ? 'critical' : 'high';
    const title = `Delayed Shipment (#${shipment.id})`;
    const message = `Shipment #${shipment.id} for batch ${shipment.batch_code} (${shipment.product_name}) to ${shipment.destination_location} is delayed by ${delayHours} hours.`;

    const outcome = await upsertActiveAlert({
      batchId: shipment.batch_id,
      shipmentId: shipment.id,
      targetRole: 'transporter',
      alertType: 'delayed_shipment',
      severity,
      title,
      message
    });
    results.push(outcome);
  }

  return results;
}

async function checkApproachingExpiry(batchId = null) {
  const params = [];
  let filterSql = '';
  if (batchId) {
    params.push(batchId);
    filterSql = 'AND fb.id = $1';
  }

  const { rows } = await db.query(
    `SELECT fb.id, fb.batch_code, fb.product_name, fb.current_stage, fb.expected_expiry_at,
            lp.predicted_expiry_at, lp.freshness_score, lp.freshness_status
     FROM food_batches fb
     LEFT JOIN LATERAL (
       SELECT predicted_expiry_at, freshness_score, freshness_status
       FROM shelf_life_predictions
       WHERE batch_id = fb.id
       ORDER BY created_at DESC
       LIMIT 1
     ) lp ON TRUE
     WHERE fb.current_stage <> 'sold'
       ${filterSql}`,
    params
  );

  const results = [];
  for (const batch of rows) {
    const expectedTime = new Date(batch.expected_expiry_at).getTime();
    const predictedTime = batch.predicted_expiry_at
      ? new Date(batch.predicted_expiry_at).getTime()
      : null;

    const effectiveTime = predictedTime ? Math.min(expectedTime, predictedTime) : expectedTime;
    const hoursRemaining = Number(((effectiveTime - Date.now()) / 3600000).toFixed(1));

    if (hoursRemaining <= env.EXPIRY_ALERT_HOURS) {
      let severity = 'medium';
      let title = `Approaching Expiration (${batch.batch_code})`;
      let message = `Batch ${batch.batch_code} (${batch.product_name}) is estimated to expire in ${hoursRemaining} hours.`;

      if (hoursRemaining <= 0) {
        severity = 'critical';
        title = `Batch Expired (${batch.batch_code})`;
        message = `Batch ${batch.batch_code} (${batch.product_name}) has passed its expected or predicted expiration time (${Math.abs(hoursRemaining)} hours ago).`;
      } else if (hoursRemaining <= 12) {
        severity = 'critical';
        title = `Critical Expiration Warning (${batch.batch_code})`;
      } else if (hoursRemaining <= 24) {
        severity = 'high';
      }

      const outcome = await upsertActiveAlert({
        batchId: batch.id,
        targetRole: targetRoleForStage(batch.current_stage),
        alertType: 'approaching_expiry',
        severity,
        title,
        message
      });
      results.push(outcome);
    }

    if (
      batch.freshness_status &&
      (batch.freshness_status === 'at_risk' ||
        batch.freshness_status === 'expired' ||
        Number(batch.freshness_score) < 40)
    ) {
      const score = Number(batch.freshness_score);
      const severity =
        batch.freshness_status === 'expired' || score < 20 ? 'critical' : 'high';
      const outcome = await upsertActiveAlert({
        batchId: batch.id,
        targetRole: targetRoleForStage(batch.current_stage),
        alertType: 'low_freshness',
        severity,
        title: `Low Freshness Score (${batch.batch_code})`,
        message: `Batch ${batch.batch_code} (${batch.product_name}) has freshness status "${batch.freshness_status}" with score ${score}/100.`
      });
      results.push(outcome);
    }
  }

  return results;
}

async function checkTemperatureExcursions(batchId = null) {
  const params = [];
  let filterSql = '';
  if (batchId) {
    params.push(batchId);
    filterSql = 'AND fb.id = $1';
  }

  const { rows } = await db.query(
    `SELECT DISTINCT ON (tl.batch_id)
            tl.batch_id, tl.shipment_id, tl.temperature_c, tl.location, tl.recorded_at,
            fb.batch_code, fb.product_name, fb.food_type, fb.current_stage
     FROM temperature_logs tl
     JOIN food_batches fb ON fb.id = tl.batch_id
     WHERE fb.current_stage NOT IN ('sold', 'expired')
       ${filterSql}
     ORDER BY tl.batch_id, tl.recorded_at DESC`,
    params
  );

  const results = [];
  for (const log of rows) {
    const check = isTemperatureSafe(log.food_type, log.temperature_c);
    if (!check.withinRange) {
      const severity = check.deviationC > 3 ? 'critical' : 'high';
      const outcome = await upsertActiveAlert({
        batchId: log.batch_id,
        shipmentId: log.shipment_id || null,
        targetRole: targetRoleForStage(log.current_stage),
        alertType: 'temperature_excursion',
        severity,
        title: `Temperature Excursion (${log.batch_code})`,
        message: `Batch ${log.batch_code} (${log.product_name}) recorded ${log.temperature_c}°C at ${log.location}, outside safe range ${check.threshold.minTempC}°C to ${check.threshold.maxTempC}°C.`
      });
      results.push(outcome);
    }
  }

  return results;
}

async function runAllChecks(batchId = null) {
  const [delayed, expiry, temperature] = await Promise.all([
    checkDelayedShipments(batchId),
    checkApproachingExpiry(batchId),
    checkTemperatureExcursions(batchId)
  ]);

  const all = [...delayed, ...expiry, ...temperature];
  const summary = {
    checked_at: new Date().toISOString(),
    scope: batchId ? `batch:${batchId}` : 'all',
    created: all.filter((item) => item.action === 'created').length,
    updated: all.filter((item) => item.action === 'updated').length,
    unchanged: all.filter((item) => item.action === 'unchanged').length
  };

  return summary;
}

module.exports = {
  targetRoleForStage,
  upsertActiveAlert,
  checkDelayedShipments,
  checkApproachingExpiry,
  checkTemperatureExcursions,
  runAllChecks
};
