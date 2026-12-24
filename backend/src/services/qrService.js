/**
 * QR code generation service: builds tracking URL payloads and generates PNG
 * buffers or base64 data URLs using the qrcode library.
 */
const QRCode = require('qrcode');
const env = require('../config/env');

function buildQrPayload(batchCode) {
  const separator = env.QR_BASE_URL.includes('?') ? '&' : '?';
  return `${env.QR_BASE_URL}${separator}code=${encodeURIComponent(batchCode)}`;
}

async function generateQrDataUrl(payload) {
  return QRCode.toDataURL(payload, {
    errorCorrectionLevel: 'M',
    width: 320,
    margin: 2
  });
}

async function generateQrPngBuffer(payload) {
  return QRCode.toBuffer(payload, {
    type: 'png',
    errorCorrectionLevel: 'M',
    width: 320,
    margin: 2
  });
}

module.exports = {
  buildQrPayload,
  generateQrDataUrl,
  generateQrPngBuffer
};
