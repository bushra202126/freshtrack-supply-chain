/**
 * Public QR scan controller: serves safe batch origin, journey, and freshness data without auth.
 */
const db = require('../config/db');
const ApiError = require('../utils/apiError');
const { getFoodThreshold } = require('../config/foodThresholds');

function deriveFallbackFreshnessStatus(batch) {
  if (batch.current_stage === 'expired') return 'expired';
  const remainingHours =
    (new Date(batch.expected_expiry_at).getTime() - Date.now()) / 3600000;
  if (remainingHours <= 0) return 'expired';
  if (remainingHours <= 24) return 'at_risk';
  if (remainingHours <= 72) return 'consume_soon';
  return 'fresh';
}

async function scanPublicQr(req, res) {
  const code = String(req.params.code || req.query.code || '').trim();
  if (!code) {
    throw new ApiError(400, 'A batch code or QR token is required.');
  }

  const batchRes = await db.query(
    `SELECT fb.id, fb.batch_code, fb.product_name, fb.food_type, fb.variety,
            fb.quantity, fb.unit, fb.farm_origin, fb.harvest_date, fb.expected_expiry_at,
            fb.current_stage, fb.current_status, fb.current_location,
            fb.latest_temperature_c, fb.latest_humidity_pct, fb.last_temperature_at,
            u.full_name AS farmer_name,
            u.organization AS farmer_organization,
            u.location AS farmer_location
     FROM food_batches fb
     JOIN users u ON u.id = fb.farmer_id
     WHERE fb.batch_code = $1 OR fb.qr_token = $1
     LIMIT 1`,
    [code]
  );

  if (batchRes.rows.length === 0) {
    throw new ApiError(404, `No food batch found for code "${code}".`);
  }

  const batch = batchRes.rows[0];

  const [eventsRes, predRes, tempRes] = await Promise.all([
    db.query(
      `SELECT stage, status, location, temperature_c, notes, event_time, actor_name, actor_role
       FROM tracking_events
       WHERE batch_id = $1
       ORDER BY event_time ASC, id ASC`,
      [batch.id]
    ),
    db.query(
      `SELECT predicted_remaining_hours, predicted_remaining_days, predicted_expiry_at,
              freshness_score, freshness_status, prediction_source, model_version, created_at
       FROM shelf_life_predictions
       WHERE batch_id = $1
       ORDER BY created_at DESC
       LIMIT 1`,
      [batch.id]
    ),
    db.query(
      `SELECT storage_type, location, temperature_c, humidity_pct, is_within_safe_range, recorded_at
       FROM temperature_logs
       WHERE batch_id = $1
       ORDER BY recorded_at DESC
       LIMIT 1`,
      [batch.id]
    )
  ]);

  const latestPrediction = predRes.rows[0] || null;
  const freshnessStatus = latestPrediction
    ? latestPrediction.freshness_status
    : deriveFallbackFreshnessStatus(batch);

  const threshold = getFoodThreshold(batch.food_type);

  res.status(200).json({
    success: true,
    data: {
      batch: {
        batch_code: batch.batch_code,
        product_name: batch.product_name,
        food_type: batch.food_type,
        variety: batch.variety,
        quantity: Number(batch.quantity),
        unit: batch.unit,
        farm_origin: batch.farm_origin,
        harvest_date: batch.harvest_date,
        expected_expiry_at: batch.expected_expiry_at,
        current_stage: batch.current_stage,
        current_status: batch.current_status
      },
      origin_farmer: {
        name: batch.farmer_name,
        organization: batch.farmer_organization,
        location: batch.farmer_location
      },
      latest_conditions: {
        current_location: batch.current_location,
        latest_temperature_c:
          batch.latest_temperature_c !== null ? Number(batch.latest_temperature_c) : null,
        latest_humidity_pct:
          batch.latest_humidity_pct !== null ? Number(batch.latest_humidity_pct) : null,
        last_temperature_at: batch.last_temperature_at,
        latest_log: tempRes.rows[0] || null,
        safe_temperature_range: {
          min_temp_c: threshold.minTempC,
          max_temp_c: threshold.maxTempC
        }
      },
      freshness_status: freshnessStatus,
      shelf_life_prediction: latestPrediction,
      journey_history: eventsRes.rows
    }
  });
}

module.exports = { scanPublicQr };
