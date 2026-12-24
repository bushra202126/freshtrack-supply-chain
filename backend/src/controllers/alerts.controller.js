/**
 * Alerts controller: lists alerts, marks read/resolved, and triggers on-demand alert scans.
 */
const db = require('../config/db');
const ApiError = require('../utils/apiError');
const alertService = require('../services/alertService');

async function listAlerts(req, res) {
  const {
    unread,
    unresolved,
    is_read,
    is_resolved,
    severity,
    type,
    alert_type,
    target_role,
    batch_id
  } = req.validated?.query || req.query;

  const conditions = [];
  const params = [];

  if (unread === 'true' || is_read === 'false') {
    conditions.push(`a.is_read = FALSE`);
  } else if (is_read === 'true') {
    conditions.push(`a.is_read = TRUE`);
  }

  if (unresolved === 'true' || is_resolved === 'false') {
    conditions.push(`a.is_resolved = FALSE`);
  } else if (is_resolved === 'true') {
    conditions.push(`a.is_resolved = TRUE`);
  }

  if (severity) {
    params.push(severity);
    conditions.push(`a.severity = $${params.length}`);
  }

  const resolvedType = alert_type || type;
  if (resolvedType) {
    params.push(resolvedType);
    conditions.push(`a.alert_type = $${params.length}`);
  }

  if (target_role) {
    params.push(target_role);
    conditions.push(`a.target_role = $${params.length}`);
  }

  if (batch_id) {
    params.push(Number(batch_id));
    conditions.push(`a.batch_id = $${params.length}`);
  }

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

  const { rows } = await db.query(
    `SELECT a.*,
            fb.batch_code,
            fb.product_name,
            fb.food_type,
            u.full_name AS resolved_by_name
     FROM alerts a
     JOIN food_batches fb ON fb.id = a.batch_id
     LEFT JOIN users u ON u.id = a.resolved_by
     ${whereClause}
     ORDER BY a.is_resolved ASC,
              CASE a.severity
                WHEN 'critical' THEN 1
                WHEN 'high' THEN 2
                WHEN 'medium' THEN 3
                ELSE 4
              END,
              a.created_at DESC`,
    params
  );

  res.status(200).json({
    success: true,
    data: {
      count: rows.length,
      alerts: rows
    }
  });
}

async function markAlertRead(req, res) {
  const alertId = Number(req.validated?.params?.id ?? req.params.id);

  const { rows } = await db.query(
    `UPDATE alerts
     SET is_read = TRUE
     WHERE id = $1
     RETURNING *`,
    [alertId]
  );

  if (rows.length === 0) {
    throw new ApiError(404, `Alert #${alertId} not found.`);
  }

  res.status(200).json({
    success: true,
    message: 'Alert marked as read.',
    data: { alert: rows[0] }
  });
}

async function resolveAlert(req, res) {
  const alertId = Number(req.validated?.params?.id ?? req.params.id);

  const { rows } = await db.query(
    `UPDATE alerts
     SET is_resolved = TRUE,
         is_read = TRUE,
         resolved_by = $1,
         resolved_at = NOW()
     WHERE id = $2
     RETURNING *`,
    [req.user.id, alertId]
  );

  if (rows.length === 0) {
    throw new ApiError(404, `Alert #${alertId} not found.`);
  }

  res.status(200).json({
    success: true,
    message: 'Alert resolved.',
    data: { alert: rows[0] }
  });
}

async function runAlertChecks(req, res) {
  const batchId = req.body?.batch_id ? Number(req.body.batch_id) : null;
  const summary = await alertService.runAllChecks(batchId);

  res.status(200).json({
    success: true,
    message: 'Alert checks completed.',
    data: summary
  });
}

module.exports = {
  listAlerts,
  markAlertRead,
  resolveAlert,
  runAlertChecks
};
