/**
 * PostgreSQL connection pool supporting both local Postgres and Neon SSL.
 */
const { Pool } = require('pg');
const env = require('./env');

const needsSsl =
  env.DB_SSL ||
  /sslmode=require/i.test(env.DATABASE_URL) ||
  /neon\.tech/i.test(env.DATABASE_URL);

const pool = new Pool({
  connectionString: env.DATABASE_URL,
  ssl: needsSsl ? { rejectUnauthorized: false } : false,
  max: 10,
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 10000
});

pool.on('error', (err) => {
  if (env.NODE_ENV !== 'test') {
    console.error('[DB] Unexpected idle client error:', err.message);
  }
});

async function query(text, params = []) {
  return pool.query(text, params);
}

async function getClient() {
  return pool.connect();
}

async function checkConnection() {
  const result = await pool.query('SELECT NOW() AS now');
  return result.rows[0];
}

async function closePool() {
  await pool.end();
}

module.exports = {
  pool,
  query,
  getClient,
  checkConnection,
  closePool
};
