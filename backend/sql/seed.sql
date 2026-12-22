-- FreshTrack Demo Seed Data
-- Demo password for all accounts: FreshTrack@123

INSERT INTO users (id, full_name, email, password_hash, role, phone, organization, location, is_active)
VALUES
  (1, 'System Admin', 'admin@freshtrack.com', '$2a$10$KFzgDF/JpUKB3XVzuepy8eR/j4Fwqzo9Z3wSj1e4Vrw/cw.n2byea', 'admin', '+8801700000001', 'FreshTrack HQ', 'Dhaka', TRUE),
  (2, 'Rahim Uddin', 'farmer@freshtrack.com', '$2a$10$KFzgDF/JpUKB3XVzuepy8eR/j4Fwqzo9Z3wSj1e4Vrw/cw.n2byea', 'farmer', '+8801700000002', 'Green Farm', 'Dhaka', TRUE),
  (3, 'Karim Hossain', 'transporter@freshtrack.com', '$2a$10$KFzgDF/JpUKB3XVzuepy8eR/j4Fwqzo9Z3wSj1e4Vrw/cw.n2byea', 'transporter', '+8801700000003', 'ColdLine Logistics', 'Gazipur', TRUE),
  (4, 'Nusrat Jahan', 'warehouse@freshtrack.com', '$2a$10$KFzgDF/JpUKB3XVzuepy8eR/j4Fwqzo9Z3wSj1e4Vrw/cw.n2byea', 'warehouse_manager', '+8801700000004', 'FreshHub Cold Storage', 'Savar', TRUE),
  (5, 'Tariq Hasan', 'shop@freshtrack.com', '$2a$10$KFzgDF/JpUKB3XVzuepy8eR/j4Fwqzo9Z3wSj1e4Vrw/cw.n2byea', 'shop_owner', '+8801700000005', 'GreenBasket Retail Mart', 'Dhaka', TRUE)
ON CONFLICT (email) DO NOTHING;

INSERT INTO food_batches (
  id, batch_code, qr_token, farmer_id, product_name, food_type, variety,
  quantity, unit, farm_origin, harvest_date, expected_expiry_at,
  current_stage, current_status, current_location,
  latest_temperature_c, latest_humidity_pct, last_temperature_at,
  qr_payload, qr_data_url, notes
)
VALUES
  (
    1,
    'FT-TOMA-SEED-0001',
    'seedtoken0001tomatoes',
    2,
    'Organic Roma Tomatoes',
    'tomatoes',
    'Roma',
    50.00,
    'kg',
    'Green Farm, Dhaka',
    NOW() - INTERVAL '18 hours',
    NOW() + INTERVAL '10 days',
    'in_transit',
    'in_transit',
    'Tongi Highway Checkpoint',
    12.50,
    88.00,
    NOW() - INTERVAL '2 hours',
    'http://127.0.0.1:5500/frontend/track.html?code=FT-TOMA-SEED-0001',
    NULL,
    'Picked ripe and loaded into temperature-controlled crate.'
  ),
  (
    2,
    'FT-LEAF-SEED-0002',
    'seedtoken0002leafygreens',
    2,
    'Fresh Baby Spinach',
    'leafy_greens',
    'Organic Spinach',
    25.00,
    'kg',
    'Green Farm, Gazipur',
    NOW() - INTERVAL '36 hours',
    NOW() + INTERVAL '18 hours',
    'in_warehouse',
    'in_warehouse',
    'FreshHub Cold Storage, Savar',
    8.50,
    90.00,
    NOW() - INTERVAL '1 hour',
    'http://127.0.0.1:5500/frontend/track.html?code=FT-LEAF-SEED-0002',
    NULL,
    'Warm storage reading flagged for immediate inspection.'
  ),
  (
    3,
    'FT-MILK-SEED-0003',
    'seedtoken0003milkdairy',
    2,
    'Pasteurized Farm Milk',
    'milk_dairy',
    'Whole Milk',
    120.00,
    'liters',
    'Green Farm Dairy, Savar',
    NOW() - INTERVAL '12 hours',
    NOW() + INTERVAL '5 days',
    'delivered_to_shop',
    'delivered_to_shop',
    'GreenBasket Retail Mart, Dhaka',
    3.00,
    80.00,
    NOW() - INTERVAL '45 minutes',
    'http://127.0.0.1:5500/frontend/track.html?code=FT-MILK-SEED-0003',
    NULL,
    'Maintained continuously within 2-4°C cold chain.'
  ),
  (
    4,
    'FT-POTA-SEED-0004',
    'seedtoken0004potatoes',
    2,
    'Highland Potatoes',
    'potatoes',
    'Diamant',
    200.00,
    'kg',
    'Green Farm North, Bogura',
    NOW() - INTERVAL '6 hours',
    NOW() + INTERVAL '45 days',
    'harvested',
    'harvested',
    'Green Farm North, Bogura',
    7.00,
    89.00,
    NOW() - INTERVAL '3 hours',
    'http://127.0.0.1:5500/frontend/track.html?code=FT-POTA-SEED-0004',
    NULL,
    'Cleaned, graded, and awaiting dispatch.'
  )
ON CONFLICT (batch_code) DO NOTHING;

INSERT INTO shipments (
  id, batch_id, transporter_id, origin_location, destination_location,
  vehicle_number, driver_name, status, dispatched_at, expected_arrival_at,
  actual_arrival_at, current_location, latitude, longitude, notes
)
VALUES
  (
    1,
    1,
    3,
    'Green Farm, Dhaka',
    'FreshHub Cold Storage, Savar',
    'DHA-METRO-14-8821',
    'Karim Hossain',
    'in_transit',
    NOW() - INTERVAL '8 hours',
    NOW() - INTERVAL '3 hours',
    NULL,
    'Tongi Highway Checkpoint',
    23.897200,
    90.402300,
    'Delayed due to heavy highway congestion.'
  ),
  (
    2,
    2,
    3,
    'Green Farm, Gazipur',
    'FreshHub Cold Storage, Savar',
    'DHA-METRO-11-4402',
    'Karim Hossain',
    'delivered',
    NOW() - INTERVAL '28 hours',
    NOW() - INTERVAL '20 hours',
    NOW() - INTERVAL '19 hours',
    'FreshHub Cold Storage, Savar',
    23.858300,
    90.266700,
    'Delivered to cold warehouse Bay B.'
  ),
  (
    3,
    3,
    3,
    'FreshHub Cold Storage, Savar',
    'GreenBasket Retail Mart, Dhaka',
    'DHA-METRO-18-9910',
    'Karim Hossain',
    'delivered',
    NOW() - INTERVAL '6 hours',
    NOW() - INTERVAL '2 hours',
    NOW() - INTERVAL '2 hours',
    'GreenBasket Retail Mart, Dhaka',
    23.780800,
    90.407100,
    'Delivered safely to retail chiller.'
  )
ON CONFLICT (id) DO NOTHING;

INSERT INTO tracking_events (
  id, batch_id, shipment_id, actor_id, actor_name, actor_role,
  stage, status, location, temperature_c, notes, event_time
)
VALUES
  (1, 1, NULL, 2, 'Rahim Uddin', 'farmer', 'harvested', 'harvested', 'Green Farm, Dhaka', 13.00, 'Harvested and packed.', NOW() - INTERVAL '18 hours'),
  (2, 1, 1, 3, 'Karim Hossain', 'transporter', 'in_transit', 'in_transit', 'Tongi Highway Checkpoint', 12.50, 'En route to Savar Cold Hub.', NOW() - INTERVAL '2 hours'),
  (3, 2, NULL, 2, 'Rahim Uddin', 'farmer', 'harvested', 'harvested', 'Green Farm, Gazipur', 3.00, 'Harvested early morning.', NOW() - INTERVAL '36 hours'),
  (4, 2, 2, 3, 'Karim Hossain', 'transporter', 'in_transit', 'delivered', 'FreshHub Cold Storage, Savar', 4.00, 'Arrived at warehouse.', NOW() - INTERVAL '19 hours'),
  (5, 2, 2, 4, 'Nusrat Jahan', 'warehouse_manager', 'in_warehouse', 'temperature_excursion', 'FreshHub Cold Storage, Savar', 8.50, 'Compressor fluctuation detected.', NOW() - INTERVAL '1 hour'),
  (6, 3, NULL, 2, 'Rahim Uddin', 'farmer', 'harvested', 'harvested', 'Green Farm Dairy, Savar', 2.80, 'Pasteurized and bottled.', NOW() - INTERVAL '12 hours'),
  (7, 3, 3, 3, 'Karim Hossain', 'transporter', 'in_transit', 'dispatched', 'Savar Link Road', 3.10, 'Dispatched to retail store.', NOW() - INTERVAL '6 hours'),
  (8, 3, 3, 5, 'Tariq Hasan', 'shop_owner', 'delivered_to_shop', 'delivered_to_shop', 'GreenBasket Retail Mart, Dhaka', 3.00, 'Received in retail display chiller.', NOW() - INTERVAL '45 minutes'),
  (9, 4, NULL, 2, 'Rahim Uddin', 'farmer', 'harvested', 'harvested', 'Green Farm North, Bogura', 7.00, 'Stored in farm cellar.', NOW() - INTERVAL '6 hours')
ON CONFLICT (id) DO NOTHING;

INSERT INTO temperature_logs (
  id, batch_id, shipment_id, recorded_by, storage_type, location,
  temperature_c, humidity_pct, is_within_safe_range, recorded_at
)
VALUES
  (1, 1, 1, 3, 'refrigerated_truck', 'Tongi Highway Checkpoint', 12.50, 88.00, TRUE, NOW() - INTERVAL '2 hours'),
  (2, 2, 2, 4, 'cold_warehouse', 'FreshHub Cold Storage, Savar', 8.50, 90.00, FALSE, NOW() - INTERVAL '1 hour'),
  (3, 3, 3, 5, 'retail_display', 'GreenBasket Retail Mart, Dhaka', 3.00, 80.00, TRUE, NOW() - INTERVAL '45 minutes'),
  (4, 4, NULL, 2, 'farm_storage', 'Green Farm North, Bogura', 7.00, 89.00, TRUE, NOW() - INTERVAL '3 hours')
ON CONFLICT (id) DO NOTHING;

INSERT INTO shelf_life_predictions (
  id, batch_id, food_type, temperature_c, transportation_time_hours, humidity_pct,
  hours_since_harvest, predicted_remaining_hours, predicted_remaining_days,
  predicted_expiry_at, freshness_score, freshness_status, prediction_source, model_version
)
VALUES
  (1, 1, 'tomatoes', 12.50, 8.00, 88.00, 18.00, 240.00, 10.00, NOW() + INTERVAL '10 days', 86.50, 'fresh', 'fallback_rule', 'seed-v1'),
  (2, 2, 'leafy_greens', 8.50, 9.00, 90.00, 36.00, 18.00, 0.75, NOW() + INTERVAL '18 hours', 32.00, 'at_risk', 'fallback_rule', 'seed-v1'),
  (3, 3, 'milk_dairy', 3.00, 4.00, 80.00, 12.00, 120.00, 5.00, NOW() + INTERVAL '5 days', 82.00, 'fresh', 'fallback_rule', 'seed-v1'),
  (4, 4, 'potatoes', 7.00, 0.00, 89.00, 6.00, 1080.00, 45.00, NOW() + INTERVAL '45 days', 96.00, 'fresh', 'fallback_rule', 'seed-v1')
ON CONFLICT (id) DO NOTHING;

INSERT INTO alerts (
  id, batch_id, shipment_id, target_role, alert_type, severity, title, message, is_read, is_resolved
)
VALUES
  (
    1,
    1,
    1,
    'transporter',
    'delayed_shipment',
    'high',
    'Delayed Shipment (#1)',
    'Shipment #1 for batch FT-TOMA-SEED-0001 (Organic Roma Tomatoes) to FreshHub Cold Storage, Savar is delayed by 3.0 hours.',
    FALSE,
    FALSE
  ),
  (
    2,
    2,
    NULL,
    'warehouse_manager',
    'approaching_expiry',
    'high',
    'Approaching Expiration (FT-LEAF-SEED-0002)',
    'Batch FT-LEAF-SEED-0002 (Fresh Baby Spinach) is estimated to expire in 18 hours.',
    FALSE,
    FALSE
  ),
  (
    3,
    2,
    2,
    'warehouse_manager',
    'temperature_excursion',
    'critical',
    'Temperature Excursion (FT-LEAF-SEED-0002)',
    'Batch FT-LEAF-SEED-0002 (Fresh Baby Spinach) recorded 8.5°C at FreshHub Cold Storage, Savar, outside safe range 0°C to 4°C.',
    FALSE,
    FALSE
  )
ON CONFLICT DO NOTHING;

-- Advance sequences safely past seeded IDs
SELECT setval(pg_get_serial_sequence('users', 'id'), COALESCE((SELECT MAX(id) FROM users), 1));
SELECT setval(pg_get_serial_sequence('food_batches', 'id'), COALESCE((SELECT MAX(id) FROM food_batches), 1));
SELECT setval(pg_get_serial_sequence('shipments', 'id'), COALESCE((SELECT MAX(id) FROM shipments), 1));
SELECT setval(pg_get_serial_sequence('tracking_events', 'id'), COALESCE((SELECT MAX(id) FROM tracking_events), 1));
SELECT setval(pg_get_serial_sequence('temperature_logs', 'id'), COALESCE((SELECT MAX(id) FROM temperature_logs), 1));
SELECT setval(pg_get_serial_sequence('shelf_life_predictions', 'id'), COALESCE((SELECT MAX(id) FROM shelf_life_predictions), 1));
SELECT setval(pg_get_serial_sequence('alerts', 'id'), COALESCE((SELECT MAX(id) FROM alerts), 1));
