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
