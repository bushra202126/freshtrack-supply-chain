/**
 * CLI database initializer: applies sql/schema.sql and optionally runs sql/seed.sql
 * while generating scannable QR data URLs for seeded batches.
 *
 * Flags:
 *   --seed           Always apply seed.sql and backfill missing QR data URLs
 *   --seed-if-empty  Apply seed.sql only when the users table is empty
 *   --ensure-qr      Generate missing QR data URLs for existing batches
 */
const fs = require('fs');
const path = require('path');
const db = require('../src/config/db');
const qrService = require('../src/services/qrService');

async function ensureBatchQrCodes() {
  const { rows } = await db.query(
    `SELECT id, batch_code, qr_payload, qr_data_url FROM food_batches`
  );
  for (const batch of rows) {
    if (!batch.qr_data_url || !batch.qr_data_url.startsWith('data:image/png')) {
      const payload = batch.qr_payload || qrService.buildQrPayload(batch.batch_code);
      const dataUrl = await qrService.generateQrDataUrl(payload);
      await db.query(
        `UPDATE food_batches SET qr_payload = $1, qr_data_url = $2 WHERE id = $3`,
        [payload, dataUrl, batch.id]
      );
    }
  }
}

async function main() {
  const shouldSeed = process.argv.includes('--seed');
  const shouldSeedIfEmpty = process.argv.includes('--seed-if-empty');
  const ensureQrOnly = process.argv.includes('--ensure-qr');

  const schemaPath = path.resolve(__dirname, '../sql/schema.sql');
  const seedPath = path.resolve(__dirname, '../sql/seed.sql');

  console.log('[DB] Applying schema from sql/schema.sql...');
  const schemaSql = fs.readFileSync(schemaPath, 'utf8');
  await db.query(schemaSql);
  console.log('[DB] Schema applied successfully.');

  let runSeed = shouldSeed;
  if (!runSeed && shouldSeedIfEmpty) {
    const countRes = await db.query(`SELECT COUNT(*)::int AS cnt FROM users`);
    runSeed = (countRes.rows[0]?.cnt || 0) === 0;
    if (!runSeed) {
      console.log('[DB] Existing users found; skipping demo seed.');
    }
  }

  if (runSeed) {
    console.log('[DB] Seeding demo data from sql/seed.sql...');
    const seedSql = fs.readFileSync(seedPath, 'utf8');
    await db.query(seedSql);
    await ensureBatchQrCodes();
    console.log('[DB] Seed data applied and QR codes generated.');
  } else if (ensureQrOnly || shouldSeedIfEmpty) {
    await ensureBatchQrCodes();
  }

  await db.closePool();
}

main().catch(async (err) => {
  console.error('[DB] Initialization failed:', err.message);
  await db.closePool().catch(() => {});
  process.exit(1);
});
