'use strict';
// MSG91 SMS client (India). Two calls:
// - sendOtp: POST /api/v5/otp with the DLT-approved OTP template; VAAYU passes its own code and verifies it itself.
// - sendFlow: POST /api/v5/flow with a DLT-approved template and its variables (used for the receiver's delivery PIN).
// Configuration: MSG91_AUTH_KEY, MSG91_OTP_TEMPLATE_ID, MSG91_DELIVERY_TEMPLATE_ID. MSG91_BASE_URL exists only so
// tests can point at a local stand-in; production must use HTTPS. The auth key and codes are never logged.
const http = require('http');
const https = require('https');

class Msg91Error extends Error {}

function baseUrl() {
  return process.env.MSG91_BASE_URL || 'https://control.msg91.com';
}

function otpConfigured() {
  return Boolean(process.env.MSG91_AUTH_KEY && process.env.MSG91_OTP_TEMPLATE_ID);
}

function deliveryPinConfigured() {
  return Boolean(process.env.MSG91_AUTH_KEY && process.env.MSG91_DELIVERY_TEMPLATE_ID);
}

function call(pathname, query, body) {
  const target = new URL(pathname, baseUrl());
  if (process.env.NODE_ENV === 'production' && target.protocol !== 'https:') {
    return Promise.reject(new Msg91Error('MSG91 must be reached over HTTPS in production.'));
  }
  Object.entries(query || {}).forEach(([key, value]) => target.searchParams.set(key, String(value)));
  const payload = Buffer.from(JSON.stringify(body || {}));
  const transport = target.protocol === 'https:' ? https : http;
  return new Promise((resolve, reject) => {
    const req = transport.request(target, {
      method: 'POST',
      timeout: 8000,
      headers: { authkey: process.env.MSG91_AUTH_KEY || '', 'Content-Type': 'application/json', 'Content-Length': payload.length },
    }, (res) => {
      let raw = '';
      res.setEncoding('utf8');
      res.on('data', (chunk) => { if (raw.length < 4096) raw += chunk; });
      res.on('end', () => {
        let parsed = null;
        try { parsed = JSON.parse(raw); } catch (_) {}
        if (res.statusCode >= 200 && res.statusCode < 300 && parsed && String(parsed.type).toLowerCase() === 'success') {
          return resolve({ requestId: String(parsed.request_id || parsed.message || 'accepted').slice(0, 80) });
        }
        const reason = parsed && parsed.message ? String(parsed.message).slice(0, 120) : `HTTP ${res.statusCode}`;
        return reject(new Msg91Error(`MSG91 refused the message (${reason}).`));
      });
    });
    req.on('timeout', () => req.destroy(new Msg91Error('MSG91 timed out.')));
    req.on('error', (error) => reject(error instanceof Msg91Error ? error : new Msg91Error('MSG91 unreachable.')));
    req.end(payload);
  });
}

function indianMobile(phone) {
  const ten = String(phone || '').replace(/\D/g, '').slice(-10);
  if (ten.length !== 10) throw new Msg91Error('A 10-digit mobile number is required.');
  return `91${ten}`;
}

async function sendOtp(phone, code, { length, expiryMinutes }) {
  return call('/api/v5/otp', {
    template_id: process.env.MSG91_OTP_TEMPLATE_ID,
    mobile: indianMobile(phone),
    otp: code,
    otp_length: length,
    otp_expiry: expiryMinutes,
  });
}

// The delivery template must use the variables ##otp## and ##order##.
async function sendDeliveryPin(phone, pin, orderRef) {
  return call('/api/v5/flow', null, {
    template_id: process.env.MSG91_DELIVERY_TEMPLATE_ID,
    short_url: '0',
    recipients: [{ mobiles: indianMobile(phone), otp: String(pin), order: String(orderRef).slice(-12) }],
  });
}

module.exports = { Msg91Error, otpConfigured, deliveryPinConfigured, sendOtp, sendDeliveryPin };
