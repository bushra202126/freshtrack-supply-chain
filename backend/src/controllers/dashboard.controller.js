/**
 * Dashboard controller: aggregates batch, shipment, alert, and freshness metrics.
 */
const db = require('../config/db');
const mlService = require('../services/mlService');

async function getDashboardSummary(req, res) {
  const [
    batchStatsRes,
    stageBreakdownRes,
    shipmentStatsRes,
    alertStatsRes,
    freshnessRes,
    recentBatchesRes,
    recentAlertsRes,
    mlInfo
  ] = await Promise.all([
    db.query(
      `SELECT COUNT(*)::int AS total_batches,
              COALESCE(SUM(quantity), 0)::numeric AS total_quantity
       FROM food_batches`
    ),
    db.query(
      `SELECT current_stage, COUNT(*)::int AS count
       FROM food_batches
       GROUP BY current_stage`
    ),
    db.query(
      `SELECT COUNT(*)::int AS total_shipments,
              COUNT(*) FILTER (WHERE status IN ('pending', 'dispatched', 'in_transit', 'delayed'))::int AS active_shipments,
              COUNT(*) FILTER (WHERE expected_arrival_at < NOW() AND status NOT IN ('delivered', 'cancelled'))::int AS delayed_shipments,
              COUNT(*) FILTER (WHERE status = 'delivered')::int AS delivered_shipments
       FROM shipments`
    ),
    db.query(
      `SELECT COUNT(*) FILTER (WHERE is_resolved = FALSE)::int AS open_alerts,
              COUNT(*) FILTER (WHERE is_resolved = FALSE AND is_read = FALSE)::int AS unread_alerts,
              COUNT(*) FILTER (WHERE is_resolved = FALSE AND severity = 'critical')::int AS critical_alerts,
              COUNT(*) FILTER (WHERE is_resolved = FALSE AND severity = 'high')::int AS high_alerts
       FROM alerts`
    ),
    db.query(
      `SELECT COALESCE(lp.freshness_status, 'unpredicted') AS freshness_status,
              COUNT(*)::int AS count
       FROM food_batches fb
       LEFT JOIN LATERAL (
         SELECT freshness_status
         FROM shelf_life_predictions
         WHERE batch_id = fb.id
         ORDER BY created_at DESC
         LIMIT 1
       ) lp ON TRUE
       GROUP BY COALESCE(lp.freshness_status, 'unpredicted')`
    ),
    db.query(
      `SELECT id, batch_code, product_name, food_type, quantity, unit,
              current_stage, current_location, latest_temperature_c, expected_expiry_at
       FROM food_batches
       ORDER BY created_at DESC
       LIMIT 5`
    ),
    db.query(
      `SELECT a.id, a.batch_id, fb.batch_code, a.alert_type, a.severity, a.title, a.is_read, a.created_at
       FROM alerts a
       JOIN food_batches fb ON fb.id = a.batch_id
       WHERE a.is_resolved = FALSE
       ORDER BY a.created_at DESC
       LIMIT 5`
    ),
    mlService.getModelInfo()
  ]);

  const byStage = {};
  for (const row of stageBreakdownRes.rows) {
    byStage[row.current_stage] = row.count;
  }

  const freshnessBreakdown = {
    fresh: 0,
    consume_soon: 0,
    at_risk: 0,
    expired: 0,
    unpredicted: 0
  };
  for (const row of freshnessRes.rows) {
    freshnessBreakdown[row.freshness_status] = row.count;
  }

  res.status(200).json({
    success: true,
    data: {
      batches: {
        total: batchStatsRes.rows[0]?.total_batches || 0,
        total_quantity: Number(batchStatsRes.rows[0]?.total_quantity || 0),
        by_stage: byStage
      },
      shipments: shipmentStatsRes.rows[0] || {
        total_shipments: 0,
        active_shipments: 0,
        delayed_shipments: 0,
        delivered_shipments: 0
      },
      alerts: alertStatsRes.rows[0] || {
        open_alerts: 0,
        unread_alerts: 0,
        critical_alerts: 0,
        high_alerts: 0
      },
      freshness_breakdown: freshnessBreakdown,
      ml_service: {
        available: mlInfo.available,
        model_version: mlInfo.model_version || null
      },
      recent_batches: recentBatchesRes.rows,
      recent_open_alerts: recentAlertsRes.rows
    }
  });
}

module.exports = { getDashboardSummary };
