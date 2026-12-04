'use strict';
// The driver app never creates an account from a sign-in code: drivers join by application and approval.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const dotenv = require(path.join(__dirname, '..', '..', 'node_modules', 'dotenv'));
const jwt = require(path.join(__dirname, '..', '..', 'node_modules', 'jsonwebtoken'));

const envFile = path.resolve(__dirname, '..', '..', '.env');
const parsed = fs.existsSync(envFile) ? dotenv.parse(fs.readFileSync(envFile)) : {};
const secret = process.env.VAAYU_TEST_JWT_SECRET || parsed.JWT_SECRET || '';
const base = process.env.VAAYU_TEST_BASE || 'http://127.0.0.1:4000';
const token = user => jwt.sign({ ...user, city: 'Hyderabad' }, secret, { algorithm: 'HS256', expiresIn: 600 });
const decode = t => JSON.parse(Buffer.from(t.split('.')[1], 'base64url').toString());

async function request(method, url, auth, body) {
  const options = { method, headers: auth ? { Authorization: `Bearer ${auth}` } : {} };
  if (body !== undefined) { options.headers['Content-Type'] = 'application/json'; options.body = JSON.stringify(body); }
  const res = await fetch(base + url, options);
  const text = await res.text();
  let data = null;
  try { data = JSON.parse(text); } catch (_) { data = { raw: text }; }
  return { status: res.status, data };
}

test('Driver app sign-up with a new number does not create any account', async () => {
  assert.ok(secret.length >= 32, 'JWT secret must be at least 32 chars');
  const admin = token({ id: 'adm_drvsignup', name: 'Driver Sign-up Admin', phone: '9999988887', role: 'ADMIN' });
  const phone = '98222' + String(Math.floor(10000 + Math.random() * 90000));
  const codeFor = async (body) => {
    const sent = await request('POST', '/api/auth/send-otp', null, body);
    assert.equal(sent.status, 200, JSON.stringify(sent.data));
    return (await request('GET', '/api/admin/otp/requests', admin)).data.requests.find(q => q.id === sent.data.challengeId).code;
  };

  let code = await codeFor({ phone, appType: 'DRIVER', isSignUp: true, name: 'Ravi Driver' });
  const verified = await request('POST', '/api/auth/verify-otp', null, { phone, otp: code, appType: 'DRIVER', isSignUp: true, name: 'Ravi Driver' });
  assert.equal(verified.status, 404, JSON.stringify(verified.data));
  assert.equal(verified.data.code, 'DRIVER_NOT_REGISTERED');
  assert.equal(verified.data.token, undefined);

  // And no customer account appeared on the side: a plain customer sign-in still finds nothing.
  code = await codeFor({ phone, appType: 'CUSTOMER' });
  const customer = await request('POST', '/api/auth/verify-otp', null, { phone, otp: code, appType: 'CUSTOMER' });
  assert.equal(customer.status, 404, JSON.stringify(customer.data));
});
