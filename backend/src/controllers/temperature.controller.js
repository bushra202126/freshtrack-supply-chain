/**
 * Temperature controller: records cold-chain readings, flags excursions, and updates ML predictions.
 */
const db = require('../config/db');
const ApiError = require('../utils/apiError');
const { isTemperatureSafe, getFoodThreshold } = require('../config/foodThresholds');
const mlService = require('../services/mlService');
const alertService = require('../services/alertService');

async function createTemperatureLog(req, res) {
  const {
    batch_id,
    shipment_id,
    storage_type,
    location,
    temperature_c,
    humidity_pct,
    recorded_at,
    notes
  } = req.body;

  const batchRes = await db.query(`SELECT * FROM food_batches WHERE id = $1`, [batch_id]);
  if (batchRes.rows.length === 0) {
    throw new ApiError(404, `Food batch #${batch_id} not found.`);
  }
  const batch = batchRes.rows[0];

  if (shipment_id) {
    const shipmentRes = await db.query(
      `SELECT id FROM shipments WHERE id = $1 AND batch_id = $2`,
      [shipment_id, batch_id]
    );
    if (shipmentRes.rows.length === 0) {
      throw new ApiError(
        400,
        `Shipment #${shipment_id} does not exist or does not belong to batch #${batch_id}.`
      );
    }
  }

  const safeCheck = isTemperatureSafe(batch.food_type, temperature_c);
  const recordedTime = recorded_at
    ? new Date(recorded_at).toISOString()
    : new Date().toISOString();
  const cleanLocation = location.trim();

  const client = await db.getClient();
  let createdLog;

  try {
    await client.query('BEGIN');

    const logRes = await client.query(
      `INSERT INTO temperature_logs (
        batch_id, shipment_id, recorded_by, storage_type, location,
        temperature_c, humidity_pct, is_within_safe_range, recorded_at
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
      RETURNING *`,
      [
        batch_id,
        shipment_id || null,
        req.user.id,
        storage_type.trim(),
        cleanLocation,
        Number(temperature_c),
        humidity_pct !== undefined && humidity_pct !== null ? Number(humidity_pct) : null,
        safeCheck.withinRange,
        recordedTime
      ]
    );
    createdLog = logRes.rows[0];

    await client.query(
      `UPDATE food_batches
       SET latest_temperature_c = $1,
           latest_humidity_pct = COALESCE($2, latest_humidity_pct),
           last_temperature_at = $3,
           current_location = $4
       WHERE id = $5`,
      [
        Number(temperature_c),
        humidity_pct !== undefined && humidity_pct !== null ? Number(humidity_pct) : null,
        recordedTime,
        cleanLocation,
        batch_id
      ]
    );

    const rangeStatusText = safeCheck.withinRange
      ? 'within safe range'
      : `OUT OF SAFE RANGE (${safeCheck.threshold.minTempC}°C to ${safeCheck.threshold.maxTempC}°C)`;

    await client.query(
      `INSERT INTO tracking_events (
        batch_id, shipment_id, actor_id, actor_name, actor_role,
        stage, status, location, temperature_c, notes, event_time
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
      [
        batch_id,
        shipment_id || null,
        req.user.id,
        req.user.full_name,
        req.user.role,
        batch.current_stage,
        safeCheck.withinRange ? 'temperature_logged' : 'temperature_excursion',
        cleanLocation,
        Number(temperature_c),
        notes
          ? notes.trim()
          : `Storage (${storage_type.trim()}) logged at ${temperature_c}°C (${rangeStatusText}).`,
        recordedTime
      ]
    );

    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }

  const [prediction, alertSummary] = await Promise.all([
    mlService.predictAndSaveForBatch(batch_id).catch(() => null),
    alertService.runAllChecks(batch_id).catch(() => null)
  ]);

  res.status(201).json({
    success: true,
    message: 'Temperature log recorded and batch conditions updated.',
    data: {
      temperature_log: createdLog,
      safe_range_check: {
        is_within_safe_range: safeCheck.withinRange,
        deviation_c: safeCheck.deviationC,
        min_temp_c: safeCheck.threshold.minTempC,
        max_temp_c: safeCheck.threshold.maxTempC
      },
      latest_prediction: prediction,
      alert_checks: alertSummary
    }
  });
}

async function getBatchTemperatureLogs(req, res) {
  const batchId = Number(req.validated?.params?.id ?? req.params.id);
  const order =
    (req.validated?.query?.order || req.query.order || 'desc').toLowerCase() === 'asc'
      ? 'ASC'
      : 'DESC';

  const batchRes = await db.query(
    `SELECT id, batch_code, product_name, food_type, latest_temperature_c, latest_humidity_pct, last_temperature_at
     FROM food_batches
     WHERE id = $1`,
    [batchId]
  );

  if (batchRes.rows.length === 0) {
    throw new ApiError(404, `Food batch #${batchId} not found.`);
  }

  const logsRes = await db.query(
    `SELECT tl.*, u.full_name AS recorded_by_name, u.role AS recorded_by_role
     FROM temperature_logs tl
     LEFT JOIN users u ON u.id = tl.recorded_by
     WHERE tl.batch_id = $1
     ORDER BY tl.recorded_at ${order}, tl.id ${order}`,
    [batchId]
  );

  res.status(200).json({
    success: true,
    data: {
      batch: batchRes.rows[0],
      safe_temperature_range: getFoodThreshold(batchRes.rows[0].food_type),
      count: logsRes.rows.length,
      temperature_logs: logsRes.rows
    }
  });
}

module.exports = {
  createTemperatureLog,
  getBatchTemperatureLogs
};
