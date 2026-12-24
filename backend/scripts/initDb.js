/**
 * CLI database initializer: applies sql/schema.sql and optionally runs sql/seed.sql
 * while generating scannable QR data URLs for seeded batches.
 */
const fs = require('fs');
const path = require('path');
const db = require('../config/db');
const qrService = require('../services/qrService');

async function main() {
  const shouldSeed = process.argv.includes('--seed');
  const schemaPath = path.resolve(__dirname, '../sql/schema.sql');
  const seedPath = path.resolve(__dirname, '../sql/seed.sql');

  console.log('[DB] Applying schema from sql/schema.sql...');
  const schemaSql = fs.readFileSync(schemaPath, 'utf8');
  await db.query(schemaSql);
  console.log('[DB] Schema applied successfully.');

  if (shouldSeed) {
    console.log('[DB] Seeding demo data from sql/seed.sql...');
    const seedSql = fs.readFileSync(seedPath, 'utf8');
    await db.query(seedSql);

    // Ensure every seeded batch has a real scannable QR data URL generated via qrcode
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
    console.log('[DB] Seed data applied and QR codes generated.');
  }

  await db.closePool();
}

main().catch(async (err) => {
  console.error('[DB] Initialization failed:', err);
  await db.closePool().catch(() => {});
  process.exit(1);
});
