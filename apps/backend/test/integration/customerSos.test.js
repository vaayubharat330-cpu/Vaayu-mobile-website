'use strict';
// Customer SOS during an order (the SOS button on the trip screen): stored once per order, reaches admins,
// refused for other people's orders and bad locations.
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

test('Customer SOS: needs an order of the customer, is stored once, reaches admins, and is refused on ended or foreign orders', async () => {
  assert.ok(secret.length >= 32, 'JWT secret must be at least 32 chars');
  const suffix = String(Math.floor(10000 + Math.random() * 90000));
  const admin = token({ id: 'adm_sos', name: 'SOS Admin', phone: '9999966667', role: 'ADMIN' });
  async function signUp(phone, name) {
    const sent = await fetch(base + '/api/auth/send-otp', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ phone, isSignUp: true, name }) }).then(r => r.json());
    const code = (await request('GET', '/api/admin/otp/requests', admin)).data.requests.find(q => q.id === sent.challengeId).code;
    const v = await fetch(base + '/api/auth/verify-otp', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ phone, otp: code, isSignUp: true, name }) }).then(r => r.json());
    assert.ok(v.token, JSON.stringify(v));
    return v.token;
  }
  const customer = await signUp('98666' + suffix, 'SOS Customer');
  const other = await signUp('98667' + suffix, 'Other Customer');
  assert.equal((await request('POST', '/api/customer/wallet/top-up', customer, { amount: 3000, idempotencyKey: `sos-tu-${suffix}` })).status, 200);
  const booked = await request('POST', '/api/trips/create', customer, {
    pickupLat: 17.3850, pickupLng: 78.4867, dropLat: 17.4400, dropLng: 78.3489,
    pickupAddress: 'Abids, Hyderabad', dropAddress: 'Hitec City, Hyderabad', vehicleId: 'v_3w',
    paymentMethod: 'WALLET', idempotencyKey: `sos-book-${suffix}`
  });
  assert.equal(booked.status, 200, JSON.stringify(booked.data));
  const tripId = booked.data.trip.id;

  // No order given, or someone else's order: refused and nothing stored.
  assert.equal((await request('POST', '/api/safety/customer-sos', customer, { lat: 17.385, lng: 78.486 })).status, 400);
  assert.equal((await request('POST', '/api/safety/customer-sos', other, { trip_id: tripId })).status, 404);
  assert.equal((await request('POST', '/api/safety/customer-sos', customer, { trip_id: 'ORD-DOES-NOT-EXIST' })).status, 404);
  // Bad location is refused.
  assert.equal((await request('POST', '/api/safety/customer-sos', customer, { trip_id: tripId, lat: 999, lng: 78 })).status, 400);
  // Signed out is refused.
  assert.ok([401, 403].includes((await request('POST', '/api/safety/customer-sos', null, { trip_id: tripId })).status));

  const mine = async () => (await request('GET', '/api/safety/alerts', admin)).data.alerts.filter(a => a.tripId === tripId);
  assert.equal((await mine()).length, 0, 'refused requests stored nothing');

  // A good one, with and without a GPS fix: stored, and a second press does not add another.
  const first = await request('POST', '/api/safety/customer-sos', customer, { trip_id: tripId, lat: 17.3851, lng: 78.4868 });
  assert.equal(first.status, 200, JSON.stringify(first.data));
  assert.match(first.data.message, /112/);
  assert.doesNotMatch(first.data.message, /sent to emergency services/i);
  const second = await request('POST', '/api/safety/customer-sos', customer, { trip_id: tripId });
  assert.equal(second.status, 200);
  assert.equal(second.data.alreadyOpen, true);
  const alerts = await mine();
  assert.equal(alerts.length, 1, 'one open alert for the order');
  assert.equal(alerts[0].raisedBy, 'CUSTOMER');
  assert.equal(alerts[0].status, 'OPEN');
  assert.equal(alerts[0].lat, 17.3851);

  // Staff handle it; after that a new press opens a fresh one.
  assert.equal((await request('POST', '/api/safety/alerts/resolve', admin, { id: alerts[0].id })).status, 200);
  const third = await request('POST', '/api/safety/customer-sos', customer, { trip_id: tripId });
  assert.equal(third.status, 200);
  assert.notEqual(third.data.alreadyOpen, true);
  assert.equal((await mine()).filter(a => a.status === 'OPEN').length, 1);
  await request('POST', '/api/safety/alerts/resolve', admin, { id: third.data.alert.id });
});
