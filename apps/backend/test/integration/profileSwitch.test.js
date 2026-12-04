'use strict';
// One app per side of VAAYU: a phone number's personal and business profiles (customer app) and driver and
// fleet profiles (driver app) are reached by switching, without a second OTP, and only for that same number.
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

test('Customer app: personal and business profiles on one phone number', async () => {
  assert.ok(secret.length >= 32, 'JWT secret must be at least 32 chars');
  const suffix = String(Math.floor(10000 + Math.random() * 90000));
  const admin = token({ id: 'adm_profiles', name: 'Profiles Admin', phone: '9999988888', role: 'ADMIN' });
  const phone = '98111' + suffix;
  const sent = await request('POST', '/api/auth/send-otp', null, { phone, isSignUp: true, name: 'Asha Rao' });
  const code = (await request('GET', '/api/admin/otp/requests', admin)).data.requests.find(q => q.id === sent.data.challengeId).code;
  const verified = await request('POST', '/api/auth/verify-otp', null, { phone, otp: code, isSignUp: true, name: 'Asha Rao' });
  assert.equal(verified.status, 200, JSON.stringify(verified.data));
  const personal = verified.data.token;
  const personalId = verified.data.user.id;

  assert.equal((await request('GET', '/api/auth/profiles', null)).status, 401, 'signed out');
  let profiles = await request('GET', '/api/auth/profiles', personal);
  assert.equal(profiles.status, 200, JSON.stringify(profiles.data));
  assert.equal(profiles.data.app, 'CUSTOMER');
  assert.equal(profiles.data.current, 'CUSTOMER');
  assert.deepEqual(profiles.data.profiles.map(p => [p.profile, p.available]), [['PERSONAL', true], ['BUSINESS', false]]);

  // No business yet: switching says so.
  let sw = await request('POST', '/api/auth/switch-profile', personal, { profile: 'BUSINESS' });
  assert.equal(sw.status, 404);
  assert.equal(sw.data.code, 'PROFILE_NOT_REGISTERED');
  assert.equal((await request('POST', '/api/auth/switch-profile', personal, { profile: 'FLEET' })).status, 400, 'driver-app profiles are not reachable from the customer app');

  // Register a business from the personal profile (same verified number).
  const reg = await request('POST', '/api/merchant/register', personal, { businessName: `Asha Traders ${suffix}`, contactName: 'Asha Rao', phone: `+91 ${phone}`, city: 'Hyderabad', industry: 'Retail' });
  assert.equal(reg.status, 200, JSON.stringify(reg.data));
  const merchantId = reg.data.merchant.id;

  profiles = await request('GET', '/api/auth/profiles', personal);
  const business = profiles.data.profiles.find(p => p.profile === 'BUSINESS');
  assert.equal(business.available, true);
  assert.equal(business.name, `Asha Traders ${suffix}`);

  // Switch to business: a business token for that business, usable on business routes.
  sw = await request('POST', '/api/auth/switch-profile', personal, { profile: 'BUSINESS' });
  assert.equal(sw.status, 200, JSON.stringify(sw.data));
  const bizToken = sw.data.token;
  assert.equal(decode(bizToken).role, 'MERCHANT');
  assert.equal(decode(bizToken).merchantId, merchantId);
  const bizProfile = await request('GET', '/api/merchant/profile', bizToken);
  assert.equal(bizProfile.status, 200, JSON.stringify(bizProfile.data));
  assert.equal((await request('GET', '/api/auth/profiles', bizToken)).data.current, 'MERCHANT');

  // And back to the same personal account.
  sw = await request('POST', '/api/auth/switch-profile', bizToken, { profile: 'PERSONAL' });
  assert.equal(sw.status, 200, JSON.stringify(sw.data));
  assert.equal(decode(sw.data.token).role, 'CUSTOMER');
  assert.equal(sw.data.user.id, personalId, 'same personal account, not a new one');

  // Someone else's token cannot reach this business.
  const other = token({ id: 'usr_other_' + suffix, role: 'CUSTOMER', phone: '+91 98222' + suffix });
  assert.equal((await request('POST', '/api/auth/switch-profile', other, { profile: 'BUSINESS' })).status, 404);
  // A forged token is refused.
  const forged = jwt.sign({ id: personalId, role: 'CUSTOMER', phone: `+91 ${phone}` }, 'x'.repeat(40), { algorithm: 'HS256' });
  assert.equal((await request('POST', '/api/auth/switch-profile', forged, { profile: 'BUSINESS' })).status, 401);
});

test('Driver app: driver profile, and fleet profile only when registered', async () => {
  const suffix = String(Math.floor(10000 + Math.random() * 90000));
  const admin = token({ id: 'adm_profiles2', name: 'Profiles Admin', phone: '9999988887', role: 'ADMIN' });
  const created = await request('POST', '/api/admin/drivers/create', admin, { name: 'Switch Driver', phone: '91222' + suffix, vehicleId: 'v_2w', city: 'Hyderabad' });
  assert.equal(created.status, 201, JSON.stringify(created.data));
  const d = created.data.driver;
  const driverToken = token({ id: d.userId, name: d.name, phone: d.phone, role: 'DRIVER' });
  const profiles = await request('GET', '/api/auth/profiles', driverToken);
  assert.equal(profiles.data.app, 'DRIVER');
  assert.deepEqual(profiles.data.profiles.map(p => [p.profile, p.available]), [['DRIVER', true], ['FLEET', false]]);
  assert.equal((await request('POST', '/api/auth/switch-profile', driverToken, { profile: 'FLEET' })).status, 404);
  assert.equal((await request('POST', '/api/auth/switch-profile', driverToken, { profile: 'BUSINESS' })).status, 400);
  const back = await request('POST', '/api/auth/switch-profile', driverToken, { profile: 'DRIVER' });
  assert.equal(back.status, 200, JSON.stringify(back.data));
  assert.equal(back.data.driverProfileId, d.id);
});
