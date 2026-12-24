/**
 * ML shelf-life service: integrates with the FastAPI Random Forest microservice
 * via fetch + timeout, persists predictions in PostgreSQL, and labels any offline
 * rule fallback explicitly as 'fallback_rule'.
 */
const db = require('../config/db');
const env = require('../config/env');
const ApiError = require('../utils/apiError');
const { getFoodThreshold, normalizeFoodType } = require('../config/foodThresholds');

function computeFallbackPrediction({
  food_type,
  temperature,
  transportation_time = 0,
  humidity = null,
  hours_since_harvest = 0
}, fallbackReason = 'ML microservice unreachable') {
  const threshold = getFoodThreshold(food_type);
  const temp = Number(temperature);
  const transitHours = Math.max(0, Number(transportation_time) || 0);
  const harvestAgeHours = Math.max(0, Number(hours_since_harvest) || 0);
  const humidityVal = humidity !== null && humidity !== undefined ? Number(humidity) : threshold.idealHumidityPct;

  // Q10 spoilage acceleration above ideal temperature + chilling injury penalty below minTempC
  const warmExcess = Math.max(0, temp - threshold.idealTempC);
  const coldExcess = Math.max(0, threshold.minTempC - temp);
  const heatFactor = Math.pow(2, warmExcess / 10);
  const chillFactor = 1 + coldExcess * 0.12;
  const humidityPenalty = 1 + Math.max(0, Math.abs(humidityVal - threshold.idealHumidityPct) - 10) * 0.008;

  const adjustedTotalHours = threshold.baseShelfLifeHours / (heatFactor * chillFactor * humidityPenalty);
  const effectiveElapsed = harvestAgeHours + transitHours * 0.35;
  const remainingHours = Math.max(0, Number((adjustedTotalHours - effectiveElapsed).toFixed(2)));
  const remainingDays = Number((remainingHours / 24).toFixed(2));
  const predictedExpiryAt = new Date(Date.now() + remainingHours * 3600 * 1000).toISOString();

  const ratio = Math.min(1, remainingHours / Math.max(1, threshold.baseShelfLifeHours));
  const tempDeviationPenalty =
    temp < threshold.minTempC
      ? (threshold.minTempC - temp) * 4
      : temp > threshold.maxTempC
        ? (temp - threshold.maxTempC) * 4.5
        : 0;
  const freshnessScore = Number(
    Math.max(0, Math.min(100, ratio * 100 - tempDeviationPenalty)).toFixed(2)
  );

  let freshnessStatus = 'fresh';
  if (remainingHours <= 0 || freshnessScore < 15) {
    freshnessStatus = 'expired';
  } else if (freshnessScore < 45 || remainingHours <= 24) {
    freshnessStatus = 'at_risk';
  } else if (freshnessScore < 75 || remainingHours <= 72) {
    freshnessStatus = 'consume_soon';
  }

  return {
    food_type: threshold.foodType,
    temperature: temp,
    transportation_time: transitHours,
    humidity: humidityVal,
    hours_since_harvest: harvestAgeHours,
    predicted_remaining_hours: remainingHours,
    predicted_remaining_days: remainingDays,
    predicted_expiry_at: predictedExpiryAt,
    freshness_score: freshnessScore,
    freshness_status: freshnessStatus,
    prediction_source: 'fallback_rule',
    model_version: 'rule-fallback-v1',
    fallback_reason: fallbackReason
  };
}

async function predictShelfLifeEstimate(input, options = {}) {
  const allowFallback =
    options.allowFallback !== undefined ? options.allowFallback : env.ML_FALLBACK_ENABLED;

  const normalizedFoodType = normalizeFoodType(input.food_type);
  const threshold = getFoodThreshold(normalizedFoodType);

  const payload = {
    food_type: normalizedFoodType,
    temperature: Number(input.temperature),
    transportation_time: Math.max(0, Number(input.transportation_time ?? 0)),
    humidity:
      input.humidity !== undefined && input.humidity !== null
        ? Number(input.humidity)
        : threshold.idealHumidityPct,
    hours_since_harvest: Math.max(0, Number(input.hours_since_harvest ?? 12))
  };

  try {
    const response = await fetch(`${env.ML_SERVICE_URL}/predict-shelf-life`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(env.ML_REQUEST_TIMEOUT_MS)
    });

    if (!response.ok) {
      const errorText = await response.text().catch(() => '');
      throw new Error(`ML service responded with HTTP ${response.status}: ${errorText}`);
    }

    const data = await response.json();
    return {
      ...payload,
      predicted_remaining_hours: Number(data.predicted_remaining_hours),
      predicted_remaining_days: Number(data.predicted_remaining_days),
      predicted_expiry_at: data.predicted_expiry_at,
      freshness_score: Number(data.freshness_score),
      freshness_status: data.freshness_status,
      prediction_source: 'ml_random_forest',
      model_version: data.model_version || 'rf-v1'
    };
  } catch (err) {
    if (!allowFallback) {
      throw new ApiError(
        503,
        'ML shelf-life prediction service is temporarily unavailable.',
        { reason: err.message }
      );
    }

    return computeFallbackPrediction(payload, err.message);
  }
}

async function computeBatchPredictionInputs(batchId, overrides = {}) {
  const batchRes = await db.query(
    `SELECT * FROM food_batches WHERE id = $1`,
    [batchId]
  );

  if (batchRes.rows.length === 0) {
    throw new ApiError(404, `Food batch #${batchId} not found.`);
  }

  const batch = batchRes.rows[0];
  const threshold = getFoodThreshold(batch.food_type);

  const [tempRes, shipmentRes] = await Promise.all([
    db.query(
      `SELECT temperature_c, humidity_pct
       FROM temperature_logs
       WHERE batch_id = $1
       ORDER BY recorded_at DESC
       LIMIT 1`,
      [batchId]
    ),
    db.query(
      `SELECT dispatched_at, actual_arrival_at, created_at
       FROM shipments
       WHERE batch_id = $1 AND status <> 'cancelled'
       ORDER BY created_at ASC`,
      [batchId]
    )
  ]);

  let totalTransitHours = 0;
  for (const shipment of shipmentRes.rows) {
    const start = shipment.dispatched_at || shipment.created_at;
    if (start) {
      const end = shipment.actual_arrival_at ? new Date(shipment.actual_arrival_at) : new Date();
      const diffHours = Math.max(0, (end.getTime() - new Date(start).getTime()) / 3600000);
      totalTransitHours += diffHours;
    }
  }

  const hoursSinceHarvest = Math.max(
    0,
    (Date.now() - new Date(batch.harvest_date).getTime()) / 3600000
  );

  const latestTemp = tempRes.rows[0]?.temperature_c ?? batch.latest_temperature_c ?? threshold.idealTempC;
  const latestHumidity = tempRes.rows[0]?.humidity_pct ?? batch.latest_humidity_pct ?? threshold.idealHumidityPct;

  return {
    batch,
    inputs: {
      food_type: batch.food_type,
      temperature:
        overrides.temperature !== undefined ? Number(overrides.temperature) : Number(latestTemp),
      transportation_time:
        overrides.transportation_time !== undefined
          ? Number(overrides.transportation_time)
          : Number(totalTransitHours.toFixed(2)),
      humidity:
        overrides.humidity !== undefined ? Number(overrides.humidity) : Number(latestHumidity),
      hours_since_harvest:
        overrides.hours_since_harvest !== undefined
          ? Number(overrides.hours_since_harvest)
          : Number(hoursSinceHarvest.toFixed(2))
    }
  };
}

async function predictAndSaveForBatch(batchId, overrides = {}, options = {}) {
  const { inputs } = await computeBatchPredictionInputs(batchId, overrides);
  const result = await predictShelfLifeEstimate(inputs, options);

  const insertRes = await db.query(
    `INSERT INTO shelf_life_predictions (
      batch_id,
      food_type,
      temperature_c,
      transportation_time_hours,
      humidity_pct,
      hours_since_harvest,
      predicted_remaining_hours,
      predicted_remaining_days,
      predicted_expiry_at,
      freshness_score,
      freshness_status,
      prediction_source,
      model_version
    ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
    RETURNING *`,
    [
      batchId,
      result.food_type,
      result.temperature,
      result.transportation_time,
      result.humidity,
      result.hours_since_harvest,
      result.predicted_remaining_hours,
      result.predicted_remaining_days,
      result.predicted_expiry_at,
      result.freshness_score,
      result.freshness_status,
      result.prediction_source,
      result.model_version
    ]
  );

  return {
    ...insertRes.rows[0],
    ...(result.fallback_reason ? { fallback_reason: result.fallback_reason } : {})
  };
}

async function getModelInfo() {
  try {
    const response = await fetch(`${env.ML_SERVICE_URL}/model-info`, {
      signal: AbortSignal.timeout(env.ML_REQUEST_TIMEOUT_MS)
    });
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }
    return { available: true, ...(await response.json()) };
  } catch (err) {
    return {
      available: false,
      error: err.message,
      ml_service_url: env.ML_SERVICE_URL
    };
  }
}

module.exports = {
  computeFallbackPrediction,
  predictShelfLifeEstimate,
  predictAndSaveForBatch,
  getModelInfo
};
