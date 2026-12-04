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

test('Driver app: a driver registers a fleet and switches between Drive and My Fleet', async () => {
  const suffix = String(Math.floor(10000 + Math.random() * 90000));
  const admin = token({ id: 'adm_profiles3', name: 'Profiles Admin', phone: '9999988886', role: 'ADMIN' });
  const created = await request('POST', '/api/admin/drivers/create', admin, { name: 'Owner Driver', phone: '91333' + suffix, vehicleId: 'v_3w', city: 'Hyderabad' });
  assert.equal(created.status, 201, JSON.stringify(created.data));
  const d = created.data.driver;
  const driverToken = token({ id: d.userId, name: d.name, phone: d.phone, role: 'DRIVER' });

  assert.equal((await request('POST', '/api/auth/register-fleet', driverToken, { companyName: 'X', fleetSize: 3 })).status, 400);
  assert.equal((await request('POST', '/api/auth/register-fleet', driverToken, { companyName: 'Rao Transports', fleetSize: 0 })).status, 400);
  const customerToken = token({ id: 'usr_c_' + suffix, role: 'CUSTOMER', phone: '+91 91333' + suffix });
  assert.equal((await request('POST', '/api/auth/register-fleet', customerToken, { companyName: 'Rao Transports', fleetSize: 3 })).status, 401, 'only from the driver app');

  const reg = await request('POST', '/api/auth/register-fleet', driverToken, { companyName: `Rao Transports ${suffix}`, fleetSize: 3 });
  assert.equal(reg.status, 201, JSON.stringify(reg.data));
  assert.equal(decode(reg.data.token).role, 'FLEET_OWNER');
  assert.equal(reg.data.fleetOwner.verificationStatus, 'PENDING_REVIEW');
  assert.equal((await request('POST', '/api/auth/register-fleet', driverToken, { companyName: 'Again', fleetSize: 3 })).status, 409);

  const profiles = await request('GET', '/api/auth/profiles', driverToken);
  assert.deepEqual(profiles.data.profiles.map(p => [p.profile, p.available]), [['DRIVER', true], ['FLEET', true]]);
  const sw = await request('POST', '/api/auth/switch-profile', driverToken, { profile: 'FLEET' });
  assert.equal(sw.status, 200, JSON.stringify(sw.data));
  const fleetToken = sw.data.token;
  const fp = await request('GET', '/api/fleet/profile', fleetToken);
  assert.equal(fp.status, 200, JSON.stringify(fp.data));
  assert.equal(fp.data.fleetOwner.companyName, `Rao Transports ${suffix}`);

  // Admin links the owner's own driver profile to the fleet: it shows in the roster and counts as a vehicle.
  const link = await request('POST', '/api/admin/fleet/assign-driver', admin, { driverId: d.id, fleetOwnerId: reg.data.fleetOwner.id, vehicleNumber: 'TS09RT' + suffix.slice(0, 4) });
  assert.equal(link.status, 200, JSON.stringify(link.data));
  const roster = await request('GET', '/api/fleet/drivers', fleetToken);
  assert.deepEqual(roster.data.drivers.map(x => x.id), [d.id]);
  const summary = await request('GET', '/api/fleet/summary', fleetToken);
  assert.equal(summary.data.summary.totalDrivers, 1);
  assert.equal(summary.data.summary.totalVehicles, 1);
  assert.equal(summary.data.summary.declaredFleetSize, 3);

  const back = await request('POST', '/api/auth/switch-profile', fleetToken, { profile: 'DRIVER' });
  assert.equal(back.status, 200, JSON.stringify(back.data));
  assert.equal(back.data.driverProfileId, d.id);
});

test('Driver app: a fleet owner who does not drive registers and signs in, and gets only the fleet', async () => {
  const suffix = String(Math.floor(10000 + Math.random() * 90000));
  const admin = token({ id: 'adm_profiles4', name: 'Profiles Admin', phone: '9999988885', role: 'ADMIN' });
  const phone = '91444' + suffix;
  const otp = async (extra) => {
    const sent = await request('POST', '/api/auth/send-otp', null, { phone, ...extra });
    assert.equal(sent.status, 200, JSON.stringify(sent.data));
    return (await request('GET', '/api/admin/otp/requests', admin)).data.requests.find(q => q.id === sent.data.challengeId).code;
  };
  let code = await otp({ appType: 'FLEET_OWNER', isSignUp: true, name: 'Lakshmi' });
  const bad = await request('POST', '/api/auth/verify-otp', null, { phone, otp: code, appType: 'FLEET_OWNER', isSignUp: true, name: 'Lakshmi', companyName: '', fleetSize: 4 });
  assert.equal(bad.status, 400);
  code = await otp({ appType: 'FLEET_OWNER', isSignUp: true, name: 'Lakshmi' });
  const signup = await request('POST', '/api/auth/verify-otp', null, { phone, otp: code, appType: 'FLEET_OWNER', isSignUp: true, name: 'Lakshmi', companyName: `Lakshmi Logistics ${suffix}`, fleetSize: 4, city: 'Hyderabad' });
  assert.equal(signup.status, 200, JSON.stringify(signup.data));
  assert.equal(signup.data.user.role, 'FLEET_OWNER');

  // Later, the same owner signs in through the ordinary driver sign-in.
  code = await otp({ appType: 'DRIVER' });
  const signin = await request('POST', '/api/auth/verify-otp', null, { phone, otp: code, appType: 'DRIVER' });
  assert.equal(signin.status, 200, JSON.stringify(signin.data));
  assert.equal(signin.data.user.role, 'FLEET_OWNER');
  const t = signin.data.token;
  assert.equal((await request('GET', '/api/fleet/profile', t)).data.fleetOwner.companyName, `Lakshmi Logistics ${suffix}`);
  const profiles = await request('GET', '/api/auth/profiles', t);
  assert.deepEqual(profiles.data.profiles.map(p => [p.profile, p.available]), [['DRIVER', false], ['FLEET', true]]);
  assert.equal((await request('POST', '/api/auth/switch-profile', t, { profile: 'DRIVER' })).status, 404);
});
