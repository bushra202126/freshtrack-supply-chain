/**
 * Generates unique human-readable food batch codes and random QR scan tokens.
 */
const crypto = require('crypto');

function generateBatchCode(foodType = 'FOOD') {
  const prefix = String(foodType)
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 4) || 'FOOD';

  const datePart = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  const randomPart = crypto.randomBytes(3).toString('hex').toUpperCase();

  return `FT-${prefix}-${datePart}-${randomPart}`;
}

function generateQrToken() {
  return crypto.randomBytes(16).toString('hex');
}

module.exports = {
  generateBatchCode,
  generateQrToken
};
