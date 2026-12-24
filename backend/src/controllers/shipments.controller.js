/**
 * Shipments controller: manages vehicle dispatch, delivery updates, and tracking sync.
 */
const db = require('../config/db');
const ApiError = require('../utils/apiError');
const mlService = require('../services/mlService');
const alertService = require('../services/alertService');

function mapShipmentStatusToBatchStage(shipmentStatus, currentStage, explicitStage) {
  if (explicitStage) return explicitStage;
  switch (shipmentStatus) {
    case 'dispatched':
    case 'in_transit':
    case 'delayed':
      return currentStage === 'in_warehouse' ? 'out_for_delivery' : 'in_transit';
    case 'delivered':
      return currentStage === 'out_for_delivery' ? 'delivered_to_shop' : 'in_warehouse';
    default:
      return currentStage;
  }
}

async function createShipment(req, res) {
  const {
    batch_id,
    transporter_id,
    origin_location,
    destination_location,
    vehicle_number,
    driver_name,
    status,
    dispatched_at,
    expected_arrival_at,
    current_location,
    latitude,
    longitude,
    notes,
    batch_stage
  } = req.body;

  const batchRes = await db.query(`SELECT * FROM food_batches WHERE id = $1`, [batch_id]);
  if (batchRes.rows.length === 0) {
    throw new ApiError(404, `Food batch #${batch_id} not found.`);
  }
  const batch = batchRes.rows[0];

  const resolvedTransporterId =
    transporter_id !== undefined && transporter_id !== null
      ? Number(transporter_id)
      : req.user.role === 'transporter'
        ? req.user.id
        : null;

  const shipmentStatus = status || 'dispatched';
  const resolvedDispatchTime =
    dispatched_at ||
    (['dispatched', 'in_transit', 'delayed', 'delivered'].includes(shipmentStatus)
      ? new Date().toISOString()
      : null);
  const resolvedLocation = (current_location || origin_location).trim();
  const nextStage = mapShipmentStatusToBatchStage(
    shipmentStatus,
    batch.current_stage,
    batch_stage
  );

  const client = await db.getClient();
  let createdShipment;

  try {
    await client.query('BEGIN');

    const shipmentRes = await client.query(
      `INSERT INTO shipments (
        batch_id, transporter_id, origin_location, destination_location,
        vehicle_number, driver_name, status, dispatched_at, expected_arrival_at,
        current_location, latitude, longitude, notes
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
      RETURNING *`,
      [
        batch_id,
        resolvedTransporterId,
        origin_location.trim(),
        destination_location.trim(),
        vehicle_number.trim(),
        driver_name.trim(),
        shipmentStatus,
        resolvedDispatchTime,
        new Date(expected_arrival_at).toISOString(),
        resolvedLocation,
        latitude !== undefined && latitude !== null ? Number(latitude) : null,
        longitude !== undefined && longitude !== null ? Number(longitude) : null,
        notes ? notes.trim() : null
      ]
    );
    createdShipment = shipmentRes.rows[0];

    await client.query(
      `UPDATE food_batches
       SET current_stage = $1,
           current_status = $2,
           current_location = $3
       WHERE id = $4`,
      [nextStage, shipmentStatus, resolvedLocation, batch_id]
    );

    await client.query(
      `INSERT INTO tracking_events (
        batch_id, shipment_id, actor_id, actor_name, actor_role,
        stage, status, location, notes
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [
        batch_id,
        createdShipment.id,
        req.user.id,
        req.user.full_name,
        req.user.role,
        nextStage,
        shipmentStatus,
        resolvedLocation,
        notes
          ? notes.trim()
          : `Shipment #${createdShipment.id} (${vehicle_number.trim()}) ${shipmentStatus} toward ${destination_location.trim()}.`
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
    message: 'Shipment created and tracking timeline updated.',
    data: {
      shipment: createdShipment,
      latest_prediction: prediction,
      alert_checks: alertSummary
    }
  });
}

async function listShipments(req, res) {
  const { status, batch_id, transporter_id, delayed } =
    req.validated?.query || req.query;

  const conditions = [];
  const params = [];

  if (status) {
    params.push(status);
    conditions.push(`s.status = $${params.length}`);
  }
  if (batch_id) {
    params.push(Number(batch_id));
    conditions.push(`s.batch_id = $${params.length}`);
  }
  if (transporter_id) {
    params.push(Number(transporter_id));
    conditions.push(`s.transporter_id = $${params.length}`);
  }
  if (delayed === 'true' || delayed === true) {
    conditions.push(`s.expected_arrival_at < NOW() AND s.status NOT IN ('delivered', 'cancelled')`);
  }

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

  const { rows } = await db.query(
    `SELECT s.*,
            fb.batch_code,
            fb.product_name,
            fb.food_type,
            u.full_name AS transporter_name,
            u.organization AS transporter_organization
     FROM shipments s
     JOIN food_batches fb ON fb.id = s.batch_id
     LEFT JOIN users u ON u.id = s.transporter_id
     ${whereClause}
     ORDER BY s.created_at DESC, s.id DESC`,
    params
  );

  res.status(200).json({
    success: true,
    data: {
      count: rows.length,
      shipments: rows
    }
  });
}

async function getShipmentById(req, res) {
  const shipmentId = Number(req.validated?.params?.id ?? req.params.id);

  const { rows } = await db.query(
    `SELECT s.*,
            fb.batch_code,
            fb.product_name,
            fb.food_type,
            fb.current_stage AS batch_stage,
            u.full_name AS transporter_name,
            u.organization AS transporter_organization
     FROM shipments s
     JOIN food_batches fb ON fb.id = s.batch_id
     LEFT JOIN users u ON u.id = s.transporter_id
     WHERE s.id = $1`,
    [shipmentId]
  );

  if (rows.length === 0) {
    throw new ApiError(404, `Shipment #${shipmentId} not found.`);
  }

  const tempLogsRes = await db.query(
    `SELECT * FROM temperature_logs WHERE shipment_id = $1 ORDER BY recorded_at DESC`,
    [shipmentId]
  );

  res.status(200).json({
    success: true,
    data: {
      shipment: rows[0],
      temperature_logs: tempLogsRes.rows
    }
  });
}

async function updateShipment(req, res) {
  const shipmentId = Number(req.validated?.params?.id ?? req.params.id);
  const {
    status,
    current_location,
    latitude,
    longitude,
    dispatched_at,
    expected_arrival_at,
    actual_arrival_at,
    vehicle_number,
    driver_name,
    notes,
    batch_stage
  } = req.body;

  const existingRes = await db.query(
    `SELECT s.*, fb.current_stage AS batch_current_stage, fb.current_location AS batch_current_location
     FROM shipments s
     JOIN food_batches fb ON fb.id = s.batch_id
     WHERE s.id = $1`,
    [shipmentId]
  );

  if (existingRes.rows.length === 0) {
    throw new ApiError(404, `Shipment #${shipmentId} not found.`);
  }

  const existing = existingRes.rows[0];
  if (
    req.user.role === 'transporter' &&
    existing.transporter_id &&
    existing.transporter_id !== req.user.id
  ) {
    throw new ApiError(403, 'Transporters can only update their assigned shipments.');
  }

  const nextStatus = status || existing.status;
  const nextLocation =
    current_location !== undefined
      ? current_location.trim()
      : existing.current_location || existing.destination_location;

  let nextDispatchedAt = dispatched_at
    ? new Date(dispatched_at).toISOString()
    : existing.dispatched_at;
  if (!nextDispatchedAt && ['dispatched', 'in_transit', 'delayed', 'delivered'].includes(nextStatus)) {
    nextDispatchedAt = new Date().toISOString();
  }

  let nextActualArrivalAt = actual_arrival_at
    ? new Date(actual_arrival_at).toISOString()
    : existing.actual_arrival_at;
  if (!nextActualArrivalAt && nextStatus === 'delivered') {
    nextActualArrivalAt = new Date().toISOString();
  }

  const nextStage = mapShipmentStatusToBatchStage(
    nextStatus,
    existing.batch_current_stage,
    batch_stage
  );

  const client = await db.getClient();
  let updatedShipment;

  try {
    await client.query('BEGIN');

    const updateRes = await client.query(
      `UPDATE shipments
       SET status = $1,
           current_location = $2,
           latitude = COALESCE($3, latitude),
           longitude = COALESCE($4, longitude),
           dispatched_at = $5,
           expected_arrival_at = COALESCE($6, expected_arrival_at),
           actual_arrival_at = $7,
           vehicle_number = COALESCE($8, vehicle_number),
           driver_name = COALESCE($9, driver_name),
           notes = COALESCE($10, notes)
       WHERE id = $11
       RETURNING *`,
      [
        nextStatus,
        nextLocation,
        latitude !== undefined && latitude !== null ? Number(latitude) : null,
        longitude !== undefined && longitude !== null ? Number(longitude) : null,
        nextDispatchedAt,
        expected_arrival_at ? new Date(expected_arrival_at).toISOString() : null,
        nextActualArrivalAt,
        vehicle_number ? vehicle_number.trim() : null,
        driver_name ? driver_name.trim() : null,
        notes !== undefined ? notes.trim() : null,
        shipmentId
      ]
    );
    updatedShipment = updateRes.rows[0];

    await client.query(
      `UPDATE food_batches
       SET current_stage = $1,
           current_status = $2,
           current_location = $3
       WHERE id = $4`,
      [nextStage, nextStatus, nextLocation, existing.batch_id]
    );

    await client.query(
      `INSERT INTO tracking_events (
        batch_id, shipment_id, actor_id, actor_name, actor_role,
        stage, status, location, notes
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [
        existing.batch_id,
        shipmentId,
        req.user.id,
        req.user.full_name,
        req.user.role,
        nextStage,
        nextStatus,
        nextLocation,
        notes
          ? notes.trim()
          : `Shipment #${shipmentId} updated to status "${nextStatus}" at ${nextLocation}.`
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
    mlService.predictAndSaveForBatch(existing.batch_id).catch(() => null),
    alertService.runAllChecks(existing.batch_id).catch(() => null)
  ]);

  res.status(200).json({
    success: true,
    message: 'Shipment updated and tracking timeline synced.',
    data: {
      shipment: updatedShipment,
      latest_prediction: prediction,
      alert_checks: alertSummary
    }
  });
}

module.exports = {
  createShipment,
  listShipments,
  getShipmentById,
  updateShipment
};
