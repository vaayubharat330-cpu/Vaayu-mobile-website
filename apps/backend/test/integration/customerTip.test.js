'use strict';
// Tipping a driver: the route is signed-in customers only, needs the customer's own delivered trip, and checks the amount.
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

test('Tip route: signed-in customer only, own trip only, amount checked, and an order that is not delivered cannot be tipped', async () => {
  assert.ok(secret.length >= 32, 'JWT secret must be at least 32 chars');
  const suffix = String(Math.floor(10000 + Math.random() * 90000));
  const admin = token({ id: 'adm_tip', name: 'Tip Admin', phone: '9999966668', role: 'ADMIN' });
  async function signUp(phone, name) {
    const sent = await fetch(base + '/api/auth/send-otp', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ phone, isSignUp: true, name }) }).then(r => r.json());
    const code = (await request('GET', '/api/admin/otp/requests', admin)).data.requests.find(q => q.id === sent.challengeId).code;
    const v = await fetch(base + '/api/auth/verify-otp', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ phone, otp: code, isSignUp: true, name }) }).then(r => r.json());
    assert.ok(v.token, JSON.stringify(v));
    return v.token;
  }
  const customer = await signUp('98668' + suffix, 'Tip Customer');
  const other = await signUp('98669' + suffix, 'Other Customer');
  assert.equal((await request('POST', '/api/customer/wallet/top-up', customer, { amount: 3000, idempotencyKey: `tip-tu-${suffix}` })).status, 200);
  const booked = await request('POST', '/api/trips/create', customer, {
    pickupLat: 17.3850, pickupLng: 78.4867, dropLat: 17.4400, dropLng: 78.3489,
    pickupAddress: 'Abids, Hyderabad', dropAddress: 'Hitec City, Hyderabad', vehicleId: 'v_3w',
    paymentMethod: 'WALLET', idempotencyKey: `tip-book-${suffix}`
  });
  assert.equal(booked.status, 200, JSON.stringify(booked.data));
  const tripId = booked.data.trip.id;
  const balance = async () => (await request('GET', '/api/customer/wallet', customer)).data.wallet.balance;
  const before = await balance();

  assert.ok([401, 403].includes((await request('POST', '/api/customer/trips/tip', null, { trip_id: tripId, amount: 20 })).status), 'signed out is refused');
  assert.equal((await request('POST', '/api/customer/trips/tip', customer, { amount: 20 })).status, 400, 'no trip');
  for (const amount of [0, 5, 501, 'x', -20]) {
    assert.equal((await request('POST', '/api/customer/trips/tip', customer, { trip_id: tripId, amount })).status, 400, `amount ${amount}`);
  }
  assert.equal((await request('POST', '/api/customer/trips/tip', other, { trip_id: tripId, amount: 20 })).status, 404, "someone else's trip");
  assert.equal((await request('POST', '/api/customer/trips/tip', customer, { trip_id: 'ORD-DOES-NOT-EXIST', amount: 20 })).status, 404);
  const early = await request('POST', '/api/customer/trips/tip', customer, { trip_id: tripId, amount: 20 });
  assert.equal(early.status, 409, JSON.stringify(early.data));
  assert.equal(early.data.error.code, 'TRIP_NOT_DELIVERED');
  assert.equal(await balance(), before, 'no tip, no money moved');
});
