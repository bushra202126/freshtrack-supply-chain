-- FreshTrack Smart Food Supply Chain PostgreSQL Schema
-- Compatible with local PostgreSQL 14+ and Neon Serverless PostgreSQL

CREATE OR REPLACE FUNCTION set_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TABLE IF NOT EXISTS users (
  id SERIAL PRIMARY KEY,
  full_name VARCHAR(150) NOT NULL,
  email VARCHAR(150) UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  role VARCHAR(40) NOT NULL CHECK (
    role IN ('farmer', 'transporter', 'warehouse_manager', 'shop_owner', 'admin')
  ),
  phone VARCHAR(40),
  organization VARCHAR(150),
  location VARCHAR(255),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS food_batches (
  id SERIAL PRIMARY KEY,
  batch_code VARCHAR(64) UNIQUE NOT NULL,
  qr_token VARCHAR(64) UNIQUE NOT NULL,
  farmer_id INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  product_name VARCHAR(150) NOT NULL,
  food_type VARCHAR(80) NOT NULL,
  variety VARCHAR(120),
  quantity NUMERIC(12, 2) NOT NULL CHECK (quantity > 0),
  unit VARCHAR(30) NOT NULL DEFAULT 'kg',
  farm_origin VARCHAR(255) NOT NULL,
  harvest_date TIMESTAMPTZ NOT NULL,
  expected_expiry_at TIMESTAMPTZ NOT NULL,
  current_stage VARCHAR(40) NOT NULL DEFAULT 'harvested' CHECK (
    current_stage IN (
      'harvested',
      'in_transit',
      'in_warehouse',
      'out_for_delivery',
      'delivered_to_shop',
      'sold',
      'flagged',
      'expired'
    )
  ),
  current_status VARCHAR(40) NOT NULL DEFAULT 'harvested',
  current_location VARCHAR(255) NOT NULL,
  latest_temperature_c NUMERIC(5, 2),
  latest_humidity_pct NUMERIC(5, 2),
  last_temperature_at TIMESTAMPTZ,
  qr_payload TEXT NOT NULL,
  qr_data_url TEXT,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS shipments (
  id SERIAL PRIMARY KEY,
  batch_id INTEGER NOT NULL REFERENCES food_batches(id) ON DELETE CASCADE,
  transporter_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  origin_location VARCHAR(255) NOT NULL,
  destination_location VARCHAR(255) NOT NULL,
  vehicle_number VARCHAR(80) NOT NULL,
  driver_name VARCHAR(150) NOT NULL,
  status VARCHAR(40) NOT NULL DEFAULT 'pending' CHECK (
    status IN ('pending', 'dispatched', 'in_transit', 'delayed', 'delivered', 'cancelled')
  ),
  dispatched_at TIMESTAMPTZ,
  expected_arrival_at TIMESTAMPTZ NOT NULL,
  actual_arrival_at TIMESTAMPTZ,
  current_location VARCHAR(255),
  latitude NUMERIC(9, 6),
  longitude NUMERIC(9, 6),
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS tracking_events (
  id SERIAL PRIMARY KEY,
  batch_id INTEGER NOT NULL REFERENCES food_batches(id) ON DELETE CASCADE,
  shipment_id INTEGER REFERENCES shipments(id) ON DELETE SET NULL,
  actor_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  actor_name VARCHAR(150),
  actor_role VARCHAR(40),
  stage VARCHAR(40) NOT NULL CHECK (
    stage IN (
      'harvested',
      'in_transit',
      'in_warehouse',
      'out_for_delivery',
      'delivered_to_shop',
      'sold',
      'flagged',
      'expired'
    )
  ),
  status VARCHAR(40) NOT NULL,
  location VARCHAR(255) NOT NULL,
  temperature_c NUMERIC(5, 2),
  notes TEXT,
  event_time TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS temperature_logs (
  id SERIAL PRIMARY KEY,
  batch_id INTEGER NOT NULL REFERENCES food_batches(id) ON DELETE CASCADE,
  shipment_id INTEGER REFERENCES shipments(id) ON DELETE SET NULL,
  recorded_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  storage_type VARCHAR(60) NOT NULL,
  location VARCHAR(255) NOT NULL,
  temperature_c NUMERIC(5, 2) NOT NULL,
  humidity_pct NUMERIC(5, 2),
  is_within_safe_range BOOLEAN NOT NULL DEFAULT TRUE,
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS shelf_life_predictions (
  id SERIAL PRIMARY KEY,
  batch_id INTEGER NOT NULL REFERENCES food_batches(id) ON DELETE CASCADE,
  food_type VARCHAR(80) NOT NULL,
  temperature_c NUMERIC(5, 2) NOT NULL,
  transportation_time_hours NUMERIC(8, 2) NOT NULL DEFAULT 0,
  humidity_pct NUMERIC(5, 2),
  hours_since_harvest NUMERIC(8, 2),
  predicted_remaining_hours NUMERIC(10, 2) NOT NULL,
  predicted_remaining_days NUMERIC(10, 2) NOT NULL,
  predicted_expiry_at TIMESTAMPTZ NOT NULL,
  freshness_score NUMERIC(5, 2) NOT NULL CHECK (freshness_score >= 0 AND freshness_score <= 100),
  freshness_status VARCHAR(30) NOT NULL CHECK (
    freshness_status IN ('fresh', 'consume_soon', 'at_risk', 'expired')
  ),
  prediction_source VARCHAR(40) NOT NULL CHECK (
    prediction_source IN ('ml_random_forest', 'fallback_rule')
  ),
  model_version VARCHAR(60),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS alerts (
  id SERIAL PRIMARY KEY,
  batch_id INTEGER NOT NULL REFERENCES food_batches(id) ON DELETE CASCADE,
  shipment_id INTEGER REFERENCES shipments(id) ON DELETE SET NULL,
  target_role VARCHAR(40) NOT NULL,
  alert_type VARCHAR(50) NOT NULL CHECK (
    alert_type IN ('delayed_shipment', 'approaching_expiry', 'temperature_excursion', 'low_freshness')
  ),
  severity VARCHAR(20) NOT NULL CHECK (
    severity IN ('low', 'medium', 'high', 'critical')
  ),
  title VARCHAR(200) NOT NULL,
  message TEXT NOT NULL,
  is_read BOOLEAN NOT NULL DEFAULT FALSE,
  is_resolved BOOLEAN NOT NULL DEFAULT FALSE,
  resolved_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  resolved_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Indexes
CREATE INDEX IF NOT EXISTS idx_users_role ON users(role);
CREATE INDEX IF NOT EXISTS idx_food_batches_farmer ON food_batches(farmer_id);
CREATE INDEX IF NOT EXISTS idx_food_batches_stage ON food_batches(current_stage);
CREATE INDEX IF NOT EXISTS idx_food_batches_food_type ON food_batches(food_type);
CREATE INDEX IF NOT EXISTS idx_shipments_batch ON shipments(batch_id);
CREATE INDEX IF NOT EXISTS idx_shipments_status ON shipments(status);
CREATE INDEX IF NOT EXISTS idx_tracking_events_batch_time ON tracking_events(batch_id, event_time);
CREATE INDEX IF NOT EXISTS idx_temperature_logs_batch_time ON temperature_logs(batch_id, recorded_at DESC);
CREATE INDEX IF NOT EXISTS idx_predictions_batch_time ON shelf_life_predictions(batch_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_alerts_active ON alerts(is_resolved, is_read, severity);
CREATE UNIQUE INDEX IF NOT EXISTS idx_alerts_unique_active
  ON alerts (batch_id, alert_type, COALESCE(shipment_id, 0))
  WHERE is_resolved = FALSE;

-- Triggers for updated_at
DROP TRIGGER IF EXISTS trg_users_updated_at ON users;
CREATE TRIGGER trg_users_updated_at
  BEFORE UPDATE ON users
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

DROP TRIGGER IF EXISTS trg_food_batches_updated_at ON food_batches;
CREATE TRIGGER trg_food_batches_updated_at
  BEFORE UPDATE ON food_batches
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

DROP TRIGGER IF EXISTS trg_shipments_updated_at ON shipments;
CREATE TRIGGER trg_shipments_updated_at
  BEFORE UPDATE ON shipments
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

DROP TRIGGER IF EXISTS trg_alerts_updated_at ON alerts;
CREATE TRIGGER trg_alerts_updated_at
  BEFORE UPDATE ON alerts
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
