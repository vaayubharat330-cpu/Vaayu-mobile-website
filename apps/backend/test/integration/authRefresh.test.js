'use strict';
// Token refresh: the mobile app swaps a valid or recently expired token for a fresh one.
require('dotenv').config();
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const jwt = require(path.join(__dirname, '..', '..', 'node_modules', 'jsonwebtoken'));

const base = process.env.VAAYU_TEST_BASE || process.env.TEST_BASE_URL || 'http://127.0.0.1:4000';
const secret = process.env.JWT_SECRET || '';
const admin = jwt.sign({ id: 'adm_refresh', name: 'Admin', phone: '9999955512', role: 'ADMIN' }, secret, { algorithm: 'HS256', expiresIn: 600 });
const post = (url, body, auth) => fetch(base + url, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(auth ? { Authorization: `Bearer ${auth}` } : {}) }, body: JSON.stringify(body) }).then(async r => ({ status: r.status, data: await r.json() }));

test('Auth refresh: fresh token for a real account; expired-long-ago, forged, unknown and admin tokens refused', async () => {
  const phone = '96333' + String(Math.floor(10000 + Math.random() * 90000));
  const sent = await post('/api/auth/send-otp', { phone, isSignUp: true, name: 'Refresh Customer' });
  assert.equal(sent.data.success, true, JSON.stringify(sent.data));
  const consoleRes = await fetch(base + '/api/admin/otp/requests', { headers: { Authorization: `Bearer ${admin}` } }).then(r => r.json());
  const code = consoleRes.requests.find(q => q.id === sent.data.challengeId).code;
  const verified = await post('/api/auth/verify-otp', { phone, otp: code, isSignUp: true, name: 'Refresh Customer' });
  const user = verified.data.user;

  // A valid token in the body is refreshed.
  let r = await post('/api/auth/refresh', { token: verified.data.token });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal(jwt.verify(r.data.token, secret).id, user.id);
  assert.equal(r.data.user.role, 'CUSTOMER');

  // Expired an hour ago (within the 7-day grace): refreshed.
  const nowSec = Math.floor(Date.now() / 1000);
  const recentlyExpired = jwt.sign({ id: user.id, role: 'CUSTOMER', phone: user.phone, iat: nowSec - 7200, exp: nowSec - 3600 }, secret, { algorithm: 'HS256' });
  r = await post('/api/auth/refresh', { token: recentlyExpired });
  assert.equal(r.status, 200, 'A token expired within the grace window must refresh');

  // Expired 8 days ago: refused.
  const old = jwt.sign({ id: user.id, role: 'CUSTOMER', iat: nowSec - 9 * 86400, exp: nowSec - 8 * 86400 }, secret, { algorithm: 'HS256' });
  assert.equal((await post('/api/auth/refresh', { token: old })).status, 401);

  // Wrong signature, unknown account, admin, no token: refused.
  const forged = jwt.sign({ id: user.id, role: 'CUSTOMER' }, 'x'.repeat(40), { algorithm: 'HS256', expiresIn: 600 });
  assert.equal((await post('/api/auth/refresh', { token: forged })).status, 401);
  const ghost = jwt.sign({ id: 'usr_does_not_exist', role: 'CUSTOMER' }, secret, { algorithm: 'HS256', expiresIn: 600 });
  assert.equal((await post('/api/auth/refresh', { token: ghost })).status, 401);
  assert.equal((await post('/api/auth/refresh', { token: admin })).status, 403);
  assert.equal((await post('/api/auth/refresh', {})).status, 401);
});
