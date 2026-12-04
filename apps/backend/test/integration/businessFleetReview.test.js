'use strict';
// Staff review of businesses (customer app) and fleets (driver app): approve, or reject with a reason that blocks
// the profile and is shown to its owner. Drivers can only be linked to a fleet that exists and is not rejected.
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

async function request(method, url, auth, body) {
  const options = { method, headers: auth ? { Authorization: `Bearer ${auth}` } : {} };
  if (body !== undefined) { options.headers['Content-Type'] = 'application/json'; options.body = JSON.stringify(body); }
  const res = await fetch(base + url, options);
  const text = await res.text();
  let data = null;
  try { data = JSON.parse(text); } catch (_) { data = { raw: text }; }
  return { status: res.status, data };
}

const admin = token({ id: 'adm_review', name: 'Review Admin', phone: '9999977777', role: 'ADMIN' });

test('businesses: list, approve, reject blocks the business profile with the reason', async () => {
  const suffix = String(Math.floor(10000 + Math.random() * 90000));
  const phone = '98444' + suffix;
  const sent = await request('POST', '/api/auth/send-otp', null, { phone, isSignUp: true, name: 'Ravi Teja' });
  const code = (await request('GET', '/api/admin/otp/requests', admin)).data.requests.find(q => q.id === sent.data.challengeId).code;
  const personal = (await request('POST', '/api/auth/verify-otp', null, { phone, otp: code, isSignUp: true, name: 'Ravi Teja' })).data.token;
  const reg = await request('POST', '/api/merchant/register', personal, { businessName: `Teja Hardware ${suffix}`, contactName: 'Ravi Teja', phone: `+91 ${phone}` });
  assert.equal(reg.status, 200, JSON.stringify(reg.data));
  const merchantId = reg.data.merchant.id;

  const support = token({ id: 'sup_review', role: 'SUPPORT_AGENT', phone: '9999977776' });
  const customer = token({ id: 'usr_x', role: 'CUSTOMER', phone: '9000000000' });
  assert.equal((await request('GET', '/api/admin/businesses', customer)).status, 403);
  const list = await request('GET', '/api/admin/businesses', support);
  assert.equal(list.status, 200);
  const row = list.data.businesses.find(b => b.id === merchantId);
  assert.equal(row.verificationStatus, 'PENDING_REVIEW');
  assert.equal(row.orders, 0);
  assert.equal((await request('POST', '/api/admin/businesses/review', support, { merchantId, decision: 'APPROVE' })).status, 403, 'support agents cannot decide');

  assert.equal((await request('POST', '/api/admin/businesses/review', admin, { merchantId, decision: 'REJECT', note: '' })).status, 400, 'a reason is required');
  assert.equal((await request('POST', '/api/admin/businesses/review', admin, { merchantId: 'merch_nope', decision: 'APPROVE' })).status, 404);

  // While in review the business works; once rejected it is blocked everywhere with the reason.
  let sw = await request('POST', '/api/auth/switch-profile', personal, { profile: 'BUSINESS' });
  assert.equal(sw.status, 200);
  const bizToken = sw.data.token;
  const rej = await request('POST', '/api/admin/businesses/review', admin, { merchantId, decision: 'REJECT', note: 'GSTIN does not match the business name' });
  assert.equal(rej.status, 200, JSON.stringify(rej.data));
  assert.equal(rej.data.verificationStatus, 'REJECTED');
  sw = await request('POST', '/api/auth/switch-profile', personal, { profile: 'BUSINESS' });
  assert.equal(sw.status, 403);
  assert.match(sw.data.error, /not approved: GSTIN does not match/);
  const blocked = await request('GET', '/api/merchant/profile', bizToken);
  assert.equal(blocked.status, 403, 'an earlier business token stops working');
  assert.equal(blocked.data.error.code, 'BUSINESS_NOT_APPROVED');
  const profiles = await request('GET', '/api/auth/profiles', personal);
  const business = profiles.data.profiles.find(p => p.profile === 'BUSINESS');
  assert.equal(business.status, 'REJECTED');
  assert.equal(business.reviewNote, 'GSTIN does not match the business name');

  // Approving afterwards restores it.
  assert.equal((await request('POST', '/api/admin/businesses/review', admin, { merchantId, decision: 'APPROVE' })).data.verificationStatus, 'VERIFIED');
  assert.equal((await request('GET', '/api/merchant/profile', bizToken)).status, 200);
});

test('fleets: reject blocks My Fleet and the fleet-only sign-in; linking drivers checks the fleet', async () => {
  const suffix = String(Math.floor(10000 + Math.random() * 90000));
  const created = await request('POST', '/api/admin/drivers/create', admin, { name: 'Review Driver', phone: '91888' + suffix, vehicleId: 'v_3w', city: 'Hyderabad' });
  assert.equal(created.status, 201, JSON.stringify(created.data));
  const d = created.data.driver;
  const driverToken = token({ id: d.userId, name: d.name, phone: d.phone, role: 'DRIVER' });
  const reg = await request('POST', '/api/auth/register-fleet', driverToken, { companyName: `Review Fleet ${suffix}`, fleetSize: 2 });
  assert.equal(reg.status, 201, JSON.stringify(reg.data));
  const fleetId = reg.data.fleetOwner.id;
  const fleetToken = reg.data.token;

  assert.equal((await request('POST', '/api/admin/fleet/assign-driver', admin, { driverId: d.id, fleetOwnerId: 'FLT_missing' })).status, 404);
  const owners = await request('GET', '/api/admin/fleet-owners', admin);
  assert.equal(owners.data.fleetOwners.find(o => o.id === fleetId).verificationStatus, 'PENDING_REVIEW');

  assert.equal((await request('POST', '/api/admin/fleet-owners/review', admin, { fleetOwnerId: fleetId, decision: 'REJECT', note: 'Vehicle papers not provided' })).status, 200);
  const fp = await request('GET', '/api/fleet/profile', fleetToken);
  assert.equal(fp.status, 403);
  assert.match(fp.data.error.message, /Vehicle papers not provided/);
  const sw = await request('POST', '/api/auth/switch-profile', driverToken, { profile: 'FLEET' });
  assert.equal(sw.status, 403);
  assert.equal(sw.data.code, 'PROFILE_REJECTED');
  assert.equal((await request('POST', '/api/admin/fleet/assign-driver', admin, { driverId: d.id, fleetOwnerId: fleetId })).status, 409);
  // Driving is not affected.
  assert.equal((await request('POST', '/api/auth/switch-profile', driverToken, { profile: 'DRIVER' })).status, 200);

  assert.equal((await request('POST', '/api/admin/fleet-owners/review', admin, { fleetOwnerId: fleetId, decision: 'APPROVE' })).status, 200);
  assert.equal((await request('GET', '/api/fleet/profile', fleetToken)).data.fleetOwner.verificationStatus, 'VERIFIED');
  assert.equal((await request('POST', '/api/admin/fleet/assign-driver', admin, { driverId: d.id, fleetOwnerId: fleetId })).status, 200);
  // Unlinking.
  const unlink = await request('POST', '/api/admin/fleet/assign-driver', admin, { driverId: d.id, fleetOwnerId: null });
  assert.equal(unlink.status, 200);
  assert.equal(unlink.data.driver.fleetOwnerId, null);
});

test('a fleet owner who does not drive and was rejected cannot sign in, and is told why', async () => {
  const suffix = String(Math.floor(10000 + Math.random() * 90000));
  const phone = '91999' + suffix;
  const otp = async (extra) => {
    const sent = await request('POST', '/api/auth/send-otp', null, { phone, ...extra });
    return (await request('GET', '/api/admin/otp/requests', admin)).data.requests.find(q => q.id === sent.data.challengeId).code;
  };
  let code = await otp({ appType: 'FLEET_OWNER', isSignUp: true, name: 'Anil' });
  const signup = await request('POST', '/api/auth/verify-otp', null, { phone, otp: code, appType: 'FLEET_OWNER', isSignUp: true, name: 'Anil', companyName: `Anil Movers ${suffix}`, fleetSize: 2 });
  assert.equal(signup.status, 200, JSON.stringify(signup.data));
  const fleetId = (await request('GET', '/api/fleet/profile', signup.data.token)).data.fleetOwner.id;
  assert.equal((await request('POST', '/api/admin/fleet-owners/review', admin, { fleetOwnerId: fleetId, decision: 'REJECT', note: 'Duplicate of an existing fleet' })).status, 200);
  code = await otp({ appType: 'DRIVER' });
  const signin = await request('POST', '/api/auth/verify-otp', null, { phone, otp: code, appType: 'DRIVER' });
  assert.equal(signin.status, 403);
  assert.match(signin.data.error, /Duplicate of an existing fleet/);
});
