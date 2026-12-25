process.env.NODE_ENV = 'test';
process.env.ENABLE_ALERT_CRON = 'false';
process.env.JWT_SECRET = 'test-jwt-secret-key-32-chars-minimum';
process.env.ML_SERVICE_URL = 'http://127.0.0.1:59999'; // unreachable port for fallback/503 tests

const { describe, it, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const bcrypt = require('bcryptjs');

const db = require('../src/config/db');
const app = require('../src/app');
const { normalizeFoodType, isTemperatureSafe } = require('../src/config/foodThresholds');
const { generateBatchCode, generateQrToken } = require('../src/utils/batchCode');
const { signAccessToken, verifyAccessToken } = require('../src/utils/jwt');
const qrService = require('../src/services/qrService');
const mlService = require('../src/services/mlService');

describe('FreshTrack Unit Tests', () => {
  it('normalizes food types and checks safe temperature bounds', () => {
    assert.equal(normalizeFoodType('Organic Tomato'), 'tomatoes');
    assert.equal(normalizeFoodType('Fresh Spinach'), 'leafy_greens');
    assert.equal(normalizeFoodType('Whole Milk'), 'milk_dairy');

    const safeTomato = isTemperatureSafe('tomatoes', 12.5);
    assert.equal(safeTomato.withinRange, true);
    assert.equal(safeTomato.deviationC, 0);

    const unsafeSpinach = isTemperatureSafe('leafy_greens', 9.0);
    assert.equal(unsafeSpinach.withinRange, false);
    assert.equal(unsafeSpinach.deviationC, 5);
  });

  it('generates batch codes, QR payloads, and valid PNG buffers', async () => {
    const code = generateBatchCode('tomatoes');
    const token = generateQrToken();
    assert.match(code, /^FT-TOMA-\d{8}-[A-F0-9]{6}$/);
    assert.equal(token.length, 32);

    const payload = qrService.buildQrPayload(code);
    assert.ok(payload.includes(`?code=${code}`));

    const dataUrl = await qrService.generateQrDataUrl(payload);
    assert.ok(dataUrl.startsWith('data:image/png;base64,'));

    const pngBuf = await qrService.generateQrPngBuffer(payload);
    assert.equal(pngBuf.subarray(0, 4).toString('hex'), '89504e47'); // PNG magic bytes
  });

  it('signs and verifies JWT tokens', () => {
    const token = signAccessToken({ id: 7, email: 'farmer@freshtrack.com', role: 'farmer' });
    const decoded = verifyAccessToken(token);
    assert.equal(decoded.sub, 7);
    assert.equal(decoded.role, 'farmer');
  });

  it('explicitly labels fallback rule predictions', () => {
    const pred = mlService.computeFallbackPrediction({
      food_type: 'leafy_greens',
      temperature: 12,
      transportation_time: 10,
      humidity: 85,
      hours_since_harvest: 24
    });
    assert.equal(pred.prediction_source, 'fallback_rule');
    assert.equal(pred.model_version, 'rule-fallback-v1');
    assert.ok(pred.predicted_remaining_hours >= 0);
    assert.ok(pred.freshness_score >= 0 && pred.freshness_score <= 100);
  });
});

describe('FreshTrack Express 5 API Integration Tests (Mocked DB)', () => {
  let server;
  let baseUrl;
  let queryStub;

  const farmerUser = {
    id: 2,
    full_name: 'Rahim Uddin',
    email: 'farmer@freshtrack.com',
    password_hash: bcrypt.hashSync('FreshTrack@123', 4),
    role: 'farmer',
    phone: '+8801700000002',
    organization: 'Green Farm',
    location: 'Dhaka',
    is_active: true,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString()
  };

  const adminUser = {
    ...farmerUser,
    id: 1,
    full_name: 'System Admin',
    email: 'admin@freshtrack.com',
    role: 'admin'
  };

  const originalQuery = db.query;
  const originalGetClient = db.getClient;
  const originalCheckConnection = db.checkConnection;

  before(async () => {
    db.query = async (sql, params) => queryStub(sql, params);
    db.getClient = async () => ({
      query: async (sql, params) => queryStub(sql, params),
      release: () => {}
    });
    db.checkConnection = async () => ({ now: new Date().toISOString() });

    await new Promise((resolve) => {
      server = app.listen(0, '127.0.0.1', () => {
        const addr = server.address();
        baseUrl = `http://127.0.0.1:${addr.port}`;
        resolve();
      });
    });
  });

  after(async () => {
    db.query = originalQuery;
    db.getClient = originalGetClient;
    db.checkConnection = originalCheckConnection;
    await new Promise((resolve) => server.close(resolve));
  });

  beforeEach(() => {
    queryStub = async () => ({ rows: [] });
  });

  it('rejects self-registration as admin with 403', async () => {
    const res = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        full_name: 'Rogue Admin',
        email: 'rogue@freshtrack.com',
        password: 'Password123',
        role: 'admin'
      })
    });
    assert.equal(res.status, 403);
    const body = await res.json();
    assert.equal(body.success, false);
  });

  it('logs in valid user and enforces RBAC on /api/users', async () => {
    queryStub = async (sql, params) => {
      if (sql.includes('FROM users') && sql.includes('LOWER(email)')) {
        return { rows: params[0] === 'farmer@freshtrack.com' ? [farmerUser] : [adminUser] };
      }
      if (sql.includes('FROM users') && sql.includes('WHERE id = $1')) {
        return { rows: params[0] === 2 ? [farmerUser] : [adminUser] };
      }
      if (sql.includes('FROM users')) {
        return { rows: [adminUser, farmerUser] };
      }
      return { rows: [] };
    };

    const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'farmer@freshtrack.com', password: 'FreshTrack@123' })
    });
    assert.equal(loginRes.status, 200);
    const loginBody = await loginRes.json();
    assert.ok(loginBody.data.token);
    assert.equal(loginBody.data.user.password_hash, undefined);

    // Farmer blocked from /api/users
    const forbiddenRes = await fetch(`${baseUrl}/api/users`, {
      headers: { Authorization: `Bearer ${loginBody.data.token}` }
    });
    assert.equal(forbiddenRes.status, 403);

    // Admin allowed on /api/users
    const adminToken = signAccessToken(adminUser);
    const usersRes = await fetch(`${baseUrl}/api/users`, {
      headers: { Authorization: `Bearer ${adminToken}` }
    });
    assert.equal(usersRes.status, 200);
    const usersBody = await usersRes.json();
    assert.equal(usersBody.data.count, 2);
  });

  it('serves public QR scan without personal email or phone exposure', async () => {
    queryStub = async (sql) => {
      if (sql.includes('FROM food_batches fb')) {
        return {
          rows: [
            {
              id: 1,
              batch_code: 'FT-TOMA-SEED-0001',
              product_name: 'Organic Roma Tomatoes',
              food_type: 'tomatoes',
              variety: 'Roma',
              quantity: '50.00',
              unit: 'kg',
              farm_origin: 'Green Farm, Dhaka',
              harvest_date: new Date(Date.now() - 3600000).toISOString(),
              expected_expiry_at: new Date(Date.now() + 86400000 * 5).toISOString(),
              current_stage: 'in_transit',
              current_status: 'in_transit',
              current_location: 'Tongi Highway',
              latest_temperature_c: '12.50',
              latest_humidity_pct: '88.00',
              last_temperature_at: new Date().toISOString(),
              farmer_name: 'Rahim Uddin',
              farmer_organization: 'Green Farm',
              farmer_location: 'Dhaka'
            }
          ]
        };
      }
      if (sql.includes('FROM tracking_events')) {
        return {
          rows: [
            {
              stage: 'harvested',
              status: 'harvested',
              location: 'Green Farm, Dhaka',
              temperature_c: '13.00',
              notes: 'Harvested',
              event_time: new Date().toISOString(),
              actor_name: 'Rahim Uddin',
              actor_role: 'farmer'
            }
          ]
        };
      }
      return { rows: [] };
    };

    const res = await fetch(`${baseUrl}/api/qr/FT-TOMA-SEED-0001`);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.data.batch.batch_code, 'FT-TOMA-SEED-0001');
    assert.equal(body.data.origin_farmer.email, undefined);
    assert.equal(body.data.origin_farmer.phone, undefined);
    assert.equal(body.data.freshness_status, 'fresh');
    assert.equal(body.data.journey_history.length, 1);
  });

  it('returns fallback prediction by default and 503 when strict_ml=true and ML is offline', async () => {
    queryStub = async (sql) => {
      if (sql.includes('FROM users') && sql.includes('WHERE id = $1')) {
        return { rows: [farmerUser] };
      }
      return { rows: [] };
    };
    const token = signAccessToken(farmerUser);

    const fallbackRes = await fetch(`${baseUrl}/api/predictions/estimate`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`
      },
      body: JSON.stringify({
        food_type: 'tomatoes',
        temperature: 12.5,
        transportation_time: 6
      })
    });
    assert.equal(fallbackRes.status, 200);
    const fallbackBody = await fallbackRes.json();
    assert.equal(fallbackBody.data.prediction.prediction_source, 'fallback_rule');

    const strictRes = await fetch(`${baseUrl}/api/predictions/estimate?strict_ml=true`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`
      },
      body: JSON.stringify({
        food_type: 'tomatoes',
        temperature: 12.5,
        transportation_time: 6
      })
    });
    assert.equal(strictRes.status, 503);
  });

  it('registers a batch, generates PNG QR, and logs temperature excursion', async () => {
    const sampleBatch = {
      id: 10,
      batch_code: 'FT-LEAF-20261222-ABC123',
      qr_token: 'abc123token',
      farmer_id: 2,
      product_name: 'Baby Spinach',
      food_type: 'leafy_greens',
      variety: null,
      quantity: '30.00',
      unit: 'kg',
      farm_origin: 'Green Farm, Dhaka',
      harvest_date: new Date(Date.now() - 3600000).toISOString(),
      expected_expiry_at: new Date(Date.now() + 86400000 * 3).toISOString(),
      current_stage: 'harvested',
      current_status: 'harvested',
      current_location: 'Green Farm, Dhaka',
      qr_payload: 'http://127.0.0.1:5500/frontend/track.html?code=FT-LEAF-20261222-ABC123',
      qr_data_url: 'data:image/png;base64,iVBORw0KGgo='
    };

    let insertedTempOutOfRange = null;
    queryStub = async (sql, params) => {
      if (sql.includes('FROM users') && sql.includes('WHERE id = $1')) {
        return { rows: [farmerUser] };
      }
      if (sql.includes('INSERT INTO food_batches')) {
        return { rows: [{ ...sampleBatch, batch_code: params[0], qr_payload: params[12], qr_data_url: params[13] }] };
      }
      if (sql.includes('FROM food_batches WHERE id = $1')) {
        return { rows: [sampleBatch] };
      }
      if (sql.includes('FROM food_batches') && sql.includes('WHERE id = $1')) {
        return { rows: [sampleBatch] };
      }
      if (sql.includes('INSERT INTO temperature_logs')) {
        insertedTempOutOfRange = params[7];
        return { rows: [{ id: 1, batch_id: 10, temperature_c: params[5], is_within_safe_range: params[7] }] };
      }
      return { rows: [] };
    };

    const token = signAccessToken(farmerUser);

    const createRes = await fetch(`${baseUrl}/api/batches`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`
      },
      body: JSON.stringify({
        product_name: 'Baby Spinach',
        food_type: 'leafy_greens',
        quantity: 30,
        unit: 'kg',
        farm_origin: 'Green Farm, Dhaka',
        harvest_date: sampleBatch.harvest_date,
        expected_expiry_at: sampleBatch.expected_expiry_at
      })
    });
    assert.equal(createRes.status, 201);
    const createdBody = await createRes.json();
    assert.ok(createdBody.data.batch.qr_data_url.startsWith('data:image/png;base64,'));

    const qrPngRes = await fetch(`${baseUrl}/api/batches/10/qr?format=png`, {
      headers: { Authorization: `Bearer ${token}` }
    });
    assert.equal(qrPngRes.status, 200);
    assert.equal(qrPngRes.headers.get('content-type'), 'image/png');
    const pngBytes = Buffer.from(await qrPngRes.arrayBuffer());
    assert.equal(pngBytes.subarray(0, 4).toString('hex'), '89504e47');

    const tempRes = await fetch(`${baseUrl}/api/temperature-logs`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`
      },
      body: JSON.stringify({
        batch_id: 10,
        storage_type: 'cold_warehouse',
        location: 'Savar Warehouse',
        temperature_c: 11.5,
        humidity_pct: 90
      })
    });
    assert.equal(tempRes.status, 201);
    const tempBody = await tempRes.json();
    assert.equal(insertedTempOutOfRange, false);
    assert.equal(tempBody.data.safe_range_check.is_within_safe_range, false);
  });

  it('serves Faculty Evaluation Console at / and console assets', async () => {
    const htmlRes = await fetch(`${baseUrl}/`);
    assert.equal(htmlRes.status, 200);
    const html = await htmlRes.text();
    assert.match(html, /FreshTrack Supply Chain/);

    const jsRes = await fetch(`${baseUrl}/console/console.js`);
    assert.equal(jsRes.status, 200);
  });

  it('returns Express 5 404 JSON for unknown routes', async () => {
    const res = await fetch(`${baseUrl}/api/non-existent-endpoint`);
    assert.equal(res.status, 404);
    const body = await res.json();
    assert.equal(body.success, false);
    assert.match(body.error.message, /Route not found/);
  });
});
