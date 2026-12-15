'use strict';
// The driver a business names for its own vehicle can sign in to the Vaayu Partner app right away.
// They have no orders until Vaayu has checked the driving licence, and their earnings go to the business.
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
  let data = null; try { data = JSON.parse(text); } catch (_) { data = { raw: text }; }
  return { status: res.status, data };
}
const admin = token({ id: 'adm_vehdrv', name: 'Vehicle Driver Admin', phone: '9999966661', role: 'ADMIN' });

test('the driver named for a business vehicle can sign in to the driver app, locked until the licence is checked', async () => {
  const suffix = String(Math.floor(10000 + Math.random() * 90000));
  const reg = await request('POST', '/api/merchant/register', admin, { businessName: `Veh Login ${suffix}`, contactName: 'Owner', phone: '98333' + suffix, address: 'Hyderabad' });
  assert.equal(reg.status, 200, JSON.stringify(reg.data));
  const biz = reg.data.token;
  const driverPhone = '97333' + suffix;
  const added = await request('POST', '/api/merchant/vehicles', biz, { registrationNumber: `TS09LG${suffix.slice(0, 4)}`, vehicleId: 'v_ace', driver: { name: 'Named Driver', phone: driverPhone } });
  assert.equal(added.status, 200, JSON.stringify(added.data));
  assert.ok(added.data.vehicle.driverProfileId, 'the driver gets a login when the vehicle is added');
  const vehicleId = added.data.vehicle.id;

  // The owner sees that the driver is waiting for the licence check.
  const listed = await request('GET', '/api/merchant/vehicles', biz);
  assert.equal(listed.data.vehicles.find(v => v.id === vehicleId).driverStatus, 'CHECKING');

  // The driver signs in with their own number (a code is sent to them).
  const sent = await request('POST', '/api/auth/send-otp', null, { phone: driverPhone, appType: 'DRIVER' });
  assert.equal(sent.status, 200, JSON.stringify(sent.data));
  const code = (await request('GET', '/api/admin/otp/requests', admin)).data.requests.find(q => q.id === sent.data.challengeId).code;
  const login = await request('POST', '/api/auth/verify-otp', null, { phone: driverPhone, otp: code, appType: 'DRIVER' });
  assert.equal(login.status, 200, JSON.stringify(login.data));
  const driverToken = login.data.token;

  // No orders yet: the driver cannot go online until Vaayu gives access.
  const online = await request('POST', '/api/driver/status', driverToken, { status: 'ONLINE' });
  assert.equal(online.status, 403, JSON.stringify(online.data));
  // The driver's profile says the vehicle belongs to a business, so the app can say where earnings go.
  const profile = await request('GET', '/api/driver/profile', driverToken);
  assert.equal(profile.status, 200, JSON.stringify(profile.data));
  assert.equal(profile.data.own_vehicle && profile.data.own_vehicle.ownedByBusiness, true);

  // The same phone cannot be named twice.
  const again = await request('POST', '/api/merchant/vehicles', biz, { registrationNumber: `TS09LH${suffix.slice(0, 4)}`, vehicleId: 'v_2w', driver: { name: 'Same Driver', phone: driverPhone } });
  assert.equal(again.status, 200);
  assert.ok(again.data.driverWarning, 'the owner is told this number is already a Vaayu driver');
});
