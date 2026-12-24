/**
 * Batches controller: registers food batches with QR codes, filters batches, and updates stages.
 */
const db = require('../config/db');
const ApiError = require('../utils/apiError');
const { normalizeFoodType, getFoodThreshold, isTemperatureSafe } = require('../config/foodThresholds');
const { generateBatchCode, generateQrToken } = require('../utils/batchCode');
const qrService = require('../services/qrService');
const mlService = require('../services/mlService');
const alertService = require('../services/alertService');

async function createBatch(req, res) {
  const {
    product_name,
    food_type,
    variety,
    quantity,
    unit,
    farm_origin,
    harvest_date,
    expected_expiry_at,
    notes,
    farmer_id
  } = req.body;

  const harvestDt = new Date(harvest_date);
  const expiryDt = new Date(expected_expiry_at);
  if (expiryDt <= harvestDt) {
    throw new ApiError(400, 'expected_expiry_at must be later than harvest_date.');
  }

  const resolvedFarmerId =
    req.user.role === 'admin' && farmer_id ? Number(farmer_id) : req.user.id;

  const normalizedFood = normalizeFoodType(food_type);
  const batchCode = generateBatchCode(normalizedFood);
  const qrToken = generateQrToken();
  const qrPayload = qrService.buildQrPayload(batchCode);
  const qrDataUrl = await qrService.generateQrDataUrl(qrPayload);

  const client = await db.getClient();
  let createdBatch;
  try {
    await client.query('BEGIN');

    const batchRes = await client.query(
      `INSERT INTO food_batches (
        batch_code, qr_token, farmer_id, product_name, food_type, variety,
        quantity, unit, farm_origin, harvest_date, expected_expiry_at,
        current_stage, current_status, current_location, qr_payload, qr_data_url, notes
      ) VALUES (
        $1, $2, $3, $4, $5, $6,
        $7, $8, $9, $10, $11,
        'harvested', 'harvested', $12, $13, $14, $15
      )
      RETURNING *`,
      [
        batchCode,
        qrToken,
        resolvedFarmerId,
        product_name.trim(),
        normalizedFood,
        variety ? variety.trim() : null,
        Number(quantity),
        unit ? unit.trim() : 'kg',
        farm_origin.trim(),
        harvestDt.toISOString(),
        expiryDt.toISOString(),
        farm_origin.trim(),
        qrPayload,
        qrDataUrl,
        notes ? notes.trim() : null
      ]
    );

    createdBatch = batchRes.rows[0];

    await client.query(
      `INSERT INTO tracking_events (
        batch_id, actor_id, actor_name, actor_role, stage, status, location, notes, event_time
      ) VALUES ($1, $2, $3, $4, 'harvested', 'harvested', $5, $6, $7)`,
      [
        createdBatch.id,
        req.user.id,
        req.user.full_name,
        req.user.role,
        farm_origin.trim(),
        notes ? notes.trim() : 'Batch harvested and registered on FreshTrack.',
        harvestDt.toISOString()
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
    mlService.predictAndSaveForBatch(createdBatch.id).catch(() => null),
    alertService.runAllChecks(createdBatch.id).catch(() => null)
  ]);

  res.status(201).json({
    success: true,
    message: 'Food batch registered and QR code generated.',
    data: {
      batch: createdBatch,
      latest_prediction: prediction,
      alert_checks: alertSummary
    }
  });
}

async function listBatches(req, res) {
  const { status, stage, food_type, farmer, farmer_id, search } =
    req.validated?.query || req.query;

  const conditions = [];
  const params = [];

  if (stage || status) {
    params.push(stage || status);
    conditions.push(`(fb.current_stage = $${params.length} OR fb.current_status = $${params.length})`);
  }

  if (food_type) {
    params.push(normalizeFoodType(food_type));
    conditions.push(`fb.food_type = $${params.length}`);
  }

  const farmerFilter = farmer_id || farmer;
  if (farmerFilter) {
    if (/^\d+$/.test(String(farmerFilter))) {
      params.push(Number(farmerFilter));
      conditions.push(`fb.farmer_id = $${params.length}`);
    } else {
      params.push(`%${String(farmerFilter).trim()}%`);
      conditions.push(
        `(u.full_name ILIKE $${params.length} OR COALESCE(u.organization, '') ILIKE $${params.length})`
      );
    }
  }

  if (search) {
    params.push(`%${search.trim()}%`);
    conditions.push(
      `(fb.product_name ILIKE $${params.length} OR fb.batch_code ILIKE $${params.length} OR fb.farm_origin ILIKE $${params.length})`
    );
  }

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

  const { rows } = await db.query(
    `SELECT fb.*,
            u.full_name AS farmer_name,
            u.organization AS farmer_organization,
            lp.freshness_score,
            lp.freshness_status,
            lp.predicted_remaining_hours,
            lp.predicted_expiry_at,
            lp.prediction_source
     FROM food_batches fb
     JOIN users u ON u.id = fb.farmer_id
     LEFT JOIN LATERAL (
       SELECT freshness_score, freshness_status, predicted_remaining_hours,
              predicted_expiry_at, prediction_source
       FROM shelf_life_predictions
       WHERE batch_id = fb.id
       ORDER BY created_at DESC
       LIMIT 1
     ) lp ON TRUE
     ${whereClause}
     ORDER BY fb.created_at DESC, fb.id DESC`,
    params
  );

  res.status(200).json({
    success: true,
    data: {
      count: rows.length,
      batches: rows
    }
  });
}

async function getBatchById(req, res) {
  const batchId = Number(req.validated?.params?.id ?? req.params.id);

  const { rows } = await db.query(
    `SELECT fb.*,
            u.full_name AS farmer_name,
            u.organization AS farmer_organization,
            u.location AS farmer_location
     FROM food_batches fb
     JOIN users u ON u.id = fb.farmer_id
     WHERE fb.id = $1`,
    [batchId]
  );

  if (rows.length === 0) {
    throw new ApiError(404, `Food batch #${batchId} not found.`);
  }

  const batch = rows[0];

  const [eventsRes, shipmentsRes, predRes, alertsRes] = await Promise.all([
    db.query(
      `SELECT * FROM tracking_events WHERE batch_id = $1 ORDER BY event_time ASC, id ASC`,
      [batchId]
    ),
    db.query(
      `SELECT * FROM shipments WHERE batch_id = $1 ORDER BY created_at DESC`,
      [batchId]
    ),
    db.query(
      `SELECT * FROM shelf_life_predictions WHERE batch_id = $1 ORDER BY created_at DESC LIMIT 1`,
      [batchId]
    ),
    db.query(
      `SELECT COUNT(*)::int AS open_alerts_count
       FROM alerts WHERE batch_id = $1 AND is_resolved = FALSE`,
      [batchId]
    )
  ]);

  res.status(200).json({
    success: true,
    data: {
      batch,
      safe_temperature_range: getFoodThreshold(batch.food_type),
      latest_prediction: predRes.rows[0] || null,
      open_alerts_count: alertsRes.rows[0]?.open_alerts_count || 0,
      shipments: shipmentsRes.rows,
      tracking_events: eventsRes.rows
    }
  });
}

async function updateBatchStatus(req, res) {
  const batchId = Number(req.validated?.params?.id ?? req.params.id);
  const { stage, status, location, temperature_c, notes } = req.body;

  const existingRes = await db.query(`SELECT * FROM food_batches WHERE id = $1`, [batchId]);
  if (existingRes.rows.length === 0) {
    throw new ApiError(404, `Food batch #${batchId} not found.`);
  }

  const batch = existingRes.rows[0];
  if (req.user.role === 'farmer' && batch.farmer_id !== req.user.id) {
    throw new ApiError(403, 'Farmers can only update their own registered batches.');
  }

  const nextStage = stage || status;
  const nextStatus = status || nextStage;
  const nextLocation = location ? location.trim() : batch.current_location;
  const hasTemp = temperature_c !== undefined && temperature_c !== null;

  const client = await db.getClient();
  let updatedBatch;
  try {
    await client.query('BEGIN');

    const updateRes = await client.query(
      `UPDATE food_batches
       SET current_stage = $1,
           current_status = $2,
           current_location = $3,
           latest_temperature_c = COALESCE($4, latest_temperature_c),
           last_temperature_at = CASE WHEN $4 IS NOT NULL THEN NOW() ELSE last_temperature_at END
       WHERE id = $5
       RETURNING *`,
      [nextStage, nextStatus, nextLocation, hasTemp ? Number(temperature_c) : null, batchId]
    );
    updatedBatch = updateRes.rows[0];

    await client.query(
      `INSERT INTO tracking_events (
        batch_id, actor_id, actor_name, actor_role, stage, status, location, temperature_c, notes
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [
        batchId,
        req.user.id,
        req.user.full_name,
        req.user.role,
        nextStage,
        nextStatus,
        nextLocation,
        hasTemp ? Number(temperature_c) : null,
        notes ? notes.trim() : `Batch stage updated to ${nextStage}.`
      ]
    );

    if (hasTemp) {
      const safeCheck = isTemperatureSafe(batch.food_type, temperature_c);
      await client.query(
        `INSERT INTO temperature_logs (
          batch_id, recorded_by, storage_type, location, temperature_c, is_within_safe_range
        ) VALUES ($1, $2, $3, $4, $5, $6)`,
        [
          batchId,
          req.user.id,
          nextStage === 'in_warehouse' ? 'cold_warehouse' : 'supply_chain_checkpoint',
          nextLocation,
          Number(temperature_c),
          safeCheck.withinRange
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

  res.status(200).json({
    success: true,
    message: 'Batch status updated successfully.',
    data: {
      batch: updatedBatch,
      latest_prediction: prediction,
      alert_checks: alertSummary
    }
  });
}

async function getBatchQr(req, res) {
  const batchId = Number(req.validated?.params?.id ?? req.params.id);
  const format = (req.validated?.query?.format || req.query.format || '').toLowerCase();

  const { rows } = await db.query(
    `SELECT id, batch_code, qr_token, qr_payload, qr_data_url
     FROM food_batches
     WHERE id = $1`,
    [batchId]
  );

  if (rows.length === 0) {
    throw new ApiError(404, `Food batch #${batchId} not found.`);
  }

  const batch = rows[0];
  const payload = batch.qr_payload || qrService.buildQrPayload(batch.batch_code);

  const wantsPng =
    format === 'png' ||
    (format !== 'json' &&
      req.headers.accept &&
      req.headers.accept.includes('image/png') &&
      !req.headers.accept.includes('application/json'));

  if (wantsPng) {
    const pngBuffer = await qrService.generateQrPngBuffer(payload);
    res.setHeader('Content-Type', 'image/png');
    res.setHeader('Content-Disposition', `inline; filename="${batch.batch_code}.png"`);
    return res.status(200).send(pngBuffer);
  }

  let dataUrl = batch.qr_data_url;
  if (!dataUrl || !dataUrl.startsWith('data:image/png')) {
    dataUrl = await qrService.generateQrDataUrl(payload);
    await db.query(
      `UPDATE food_batches SET qr_payload = $1, qr_data_url = $2 WHERE id = $3`,
      [payload, dataUrl, batch.id]
    );
  }

  return res.status(200).json({
    success: true,
    data: {
      batch_id: batch.id,
      batch_code: batch.batch_code,
      qr_token: batch.qr_token,
      qr_payload: payload,
      qr_data_url: dataUrl
    }
  });
}

module.exports = {
  createBatch,
  listBatches,
  getBatchById,
  updateBatchStatus,
  getBatchQr
};
