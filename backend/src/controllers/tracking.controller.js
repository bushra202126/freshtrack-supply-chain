/**
 * Tracking controller: reads batch journeys and records supply chain handoff events.
 */
const db = require('../config/db');
const ApiError = require('../utils/apiError');
const { isTemperatureSafe } = require('../config/foodThresholds');
const mlService = require('../services/mlService');
const alertService = require('../services/alertService');

async function getBatchTracking(req, res) {
  const batchId = Number(req.validated?.params?.batchId ?? req.params.batchId);
  const order = (req.validated?.query?.order || req.query.order || 'asc').toLowerCase() === 'desc'
    ? 'DESC'
    : 'ASC';

  const batchRes = await db.query(
    `SELECT id, batch_code, product_name, food_type, farm_origin, current_stage,
            current_status, current_location, latest_temperature_c, harvest_date, expected_expiry_at
     FROM food_batches
     WHERE id = $1`,
    [batchId]
  );

  if (batchRes.rows.length === 0) {
    throw new ApiError(404, `Food batch #${batchId} not found.`);
  }

  const eventsRes = await db.query(
    `SELECT id, batch_id, shipment_id, actor_id, actor_name, actor_role,
            stage, status, location, temperature_c, notes, event_time, created_at
     FROM tracking_events
     WHERE batch_id = $1
     ORDER BY event_time ${order}, id ${order}`,
    [batchId]
  );

  res.status(200).json({
    success: true,
    data: {
      batch: batchRes.rows[0],
      count: eventsRes.rows.length,
      events: eventsRes.rows
    }
  });
}

async function addTrackingEvent(req, res) {
  const batchId = Number(req.validated?.params?.batchId ?? req.params.batchId);
  const {
    stage,
    status,
    location,
    shipment_id,
    temperature_c,
    humidity_pct,
    storage_type,
    notes,
    event_time
  } = req.body;

  const batchRes = await db.query(`SELECT * FROM food_batches WHERE id = $1`, [batchId]);
  if (batchRes.rows.length === 0) {
    throw new ApiError(404, `Food batch #${batchId} not found.`);
  }
  const batch = batchRes.rows[0];

  const eventStatus = status ? status.trim() : stage;
  const eventLocation = location.trim();
  const hasTemp = temperature_c !== undefined && temperature_c !== null;
  const eventTimestamp = event_time ? new Date(event_time).toISOString() : new Date().toISOString();

  const client = await db.getClient();
  let createdEvent;
  let updatedBatch;

  try {
    await client.query('BEGIN');

    const eventRes = await client.query(
      `INSERT INTO tracking_events (
        batch_id, shipment_id, actor_id, actor_name, actor_role,
        stage, status, location, temperature_c, notes, event_time
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
      RETURNING *`,
      [
        batchId,
        shipment_id || null,
        req.user.id,
        req.user.full_name,
        req.user.role,
        stage,
        eventStatus,
        eventLocation,
        hasTemp ? Number(temperature_c) : null,
        notes ? notes.trim() : null,
        eventTimestamp
      ]
    );
    createdEvent = eventRes.rows[0];

    const batchUpdateRes = await client.query(
      `UPDATE food_batches
       SET current_stage = $1,
           current_status = $2,
           current_location = $3,
           latest_temperature_c = COALESCE($4, latest_temperature_c),
           latest_humidity_pct = COALESCE($5, latest_humidity_pct),
           last_temperature_at = CASE WHEN $4 IS NOT NULL THEN $6 ELSE last_temperature_at END
       WHERE id = $7
       RETURNING *`,
      [
        stage,
        eventStatus,
        eventLocation,
        hasTemp ? Number(temperature_c) : null,
        humidity_pct !== undefined && humidity_pct !== null ? Number(humidity_pct) : null,
        eventTimestamp,
        batchId
      ]
    );
    updatedBatch = batchUpdateRes.rows[0];

    if (hasTemp) {
      const safeCheck = isTemperatureSafe(batch.food_type, temperature_c);
      await client.query(
        `INSERT INTO temperature_logs (
          batch_id, shipment_id, recorded_by, storage_type, location,
          temperature_c, humidity_pct, is_within_safe_range, recorded_at
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
        [
          batchId,
          shipment_id || null,
          req.user.id,
          storage_type || (stage === 'in_warehouse' ? 'cold_warehouse' : 'transit_checkpoint'),
          eventLocation,
          Number(temperature_c),
          humidity_pct !== undefined && humidity_pct !== null ? Number(humidity_pct) : null,
          safeCheck.withinRange,
          eventTimestamp
        ]
      );
    }

    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }

  const [prediction, alertSummary] = await Promise.all([
    mlService.predictAndSaveForBatch(batchId).catch(() => null),
    alertService.runAllChecks(batchId).catch(() => null)
  ]);

  res.status(201).json({
    success: true,
    message: 'Tracking event recorded.',
    data: {
      event: createdEvent,
      batch: updatedBatch,
      latest_prediction: prediction,
      alert_checks: alertSummary
    }
  });
}

module.exports = {
  getBatchTracking,
  addTrackingEvent
};
