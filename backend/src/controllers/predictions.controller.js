/**
 * Predictions controller: runs stateless estimates and stores batch shelf-life predictions.
 */
const db = require('../config/db');
const ApiError = require('../utils/apiError');
const mlService = require('../services/mlService');
const alertService = require('../services/alertService');

async function estimateShelfLife(req, res) {
  const strictMl = req.query.strict_ml === 'true';
  const prediction = await mlService.predictShelfLifeEstimate(req.body, {
    allowFallback: strictMl ? false : undefined
  });

  res.status(200).json({
    success: true,
    data: { prediction }
  });
}

async function predictForBatch(req, res) {
  const batchId = Number(req.validated?.params?.batchId ?? req.params.batchId);
  const strictMl = req.query.strict_ml === 'true';

  const prediction = await mlService.predictAndSaveForBatch(batchId, req.body || {}, {
    allowFallback: strictMl ? false : undefined
  });

  const alertChecks = await alertService.runAllChecks(batchId).catch(() => null);

  res.status(201).json({
    success: true,
    message: 'Shelf-life prediction generated and stored.',
    data: {
      prediction,
      alert_checks: alertChecks
    }
  });
}

async function getBatchPredictions(req, res) {
  const batchId = Number(req.validated?.params?.batchId ?? req.params.batchId);

  const batchRes = await db.query(
    `SELECT id, batch_code, product_name, food_type FROM food_batches WHERE id = $1`,
    [batchId]
  );

  if (batchRes.rows.length === 0) {
    throw new ApiError(404, `Food batch #${batchId} not found.`);
  }

  const [predRes, modelInfo] = await Promise.all([
    db.query(
      `SELECT * FROM shelf_life_predictions WHERE batch_id = $1 ORDER BY created_at DESC`,
      [batchId]
    ),
    mlService.getModelInfo()
  ]);

  res.status(200).json({
    success: true,
    data: {
      batch: batchRes.rows[0],
      latest_prediction: predRes.rows[0] || null,
      count: predRes.rows.length,
      predictions: predRes.rows,
      ml_service: modelInfo
    }
  });
}

module.exports = {
  estimateShelfLife,
  predictForBatch,
  getBatchPredictions
};
