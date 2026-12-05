'use strict';
// Driver reject / cancel on the live server:
//  - before accepting, a rejection with video proof sends the trip back to dispatch;
//  - after accepting, it is only a cancel request: the trip stays with the driver until staff approve (trip
//    cancelled, wallet fare returned) or decline (driver continues);
//  - staff can end a trip only by cancelling it (with a reason) or failing it at the drop point; they cannot
//    jump a trip to DELIVERED or IN_TRANSIT.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const dotenv = require(path.join(__dirname, '..', '..', 'node_modules', 'dotenv'));
const jwt = require(path.join(__dirname, '..', '..', 'node_modules', 'jsonwebtoken'));

const envFile = path.resolve(__dirname, '..', '..', '.env');
const parsed = fs.existsSync(envFile) ? dotenv.parse(fs.readFileSync(envFile)) : {};
const secret = process.env.VAAYU_TEST_JWT_SECRET || parsed.JWT_SECRET || '';
const { clearOpenOrders } = require('../helpers/clearOpenOrders');
const base = process.env.VAAYU_TEST_BASE || 'http://127.0.0.1:4000';
const token = user => jwt.sign({ ...user, city: 'Hyderabad' }, secret, { algorithm: 'HS256', expiresIn: 600 });
const paise = rupees => Math.round(Number(rupees) * 100);

async function request(method, url, auth, body) {
  const options = { method, headers: auth ? { Authorization: `Bearer ${auth}` } : {} };
  if (body !== undefined) { options.headers['Content-Type'] = 'application/json'; options.body = JSON.stringify(body); }
  const res = await fetch(base + url, options);
  const text = await res.text();
  let data = null;
  try { data = JSON.parse(text); } catch (_) { data = { raw: text }; }
  return { status: res.status, data };
}

// A WebM header followed by padding: enough for the server's format check.
const VIDEO = `data:video/webm;base64,${Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3]), Buffer.alloc(2048, 7)]).toString('base64')}`;

test('Driver reject before accepting, cancel request after accepting, staff cancel with refund', async () => {
  assert.ok(secret.length >= 32, 'JWT secret must be at least 32 chars');
  const suffix = String(Math.floor(10000 + Math.random() * 90000));
  const admin = token({ id: 'adm_cancel', name: 'Cancel Admin', phone: '9999966666', role: 'ADMIN' });

  // Customer with wallet money (real OTP sign-up through the development OTP console).
  const phone = '98555' + suffix;
  const sent = await fetch(base + '/api/auth/send-otp', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ phone, isSignUp: true, name: 'Cancel Customer' }) }).then(x => x.json());
  const code = (await request('GET', '/api/admin/otp/requests', admin)).data.requests.find(q => q.id === sent.challengeId).code;
  const verified = await fetch(base + '/api/auth/verify-otp', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ phone, otp: code, isSignUp: true, name: 'Cancel Customer' }) }).then(x => x.json());
  const customer = verified.token;
  assert.ok(customer, JSON.stringify(verified));
  assert.equal((await request('POST', '/api/customer/wallet/top-up', customer, { amount: 3000, idempotencyKey: `cx-tu-${suffix}` })).status, 200);
  const balance = async () => paise((await request('GET', '/api/customer/wallet', customer)).data.wallet.balance);

  // Driver online at the pickup point.
  const created = await request('POST', '/api/admin/drivers/create', admin, { name: 'Cancel Driver', phone: '91444' + suffix, vehicleId: 'v_3w', vehicleNumber: 'TS09CX' + suffix.slice(0, 4), city: 'Hyderabad' });
  assert.equal(created.status, 201, JSON.stringify(created.data));
  const driver = created.data.driver;
  assert.equal((await request('POST', '/api/admin/drivers/update-kyc', admin, { driverId: driver.id, kycStatus: 'APPROVED' })).status, 200);
  const driverToken = token({ id: driver.userId, name: driver.name, phone: driver.phone, role: 'DRIVER' });
  // Own pickup point for this run, so this test's driver is the nearest one (other test drivers stay online elsewhere).
  const pickup = { lat: Number((17.36 + Math.random() * 0.05).toFixed(5)), lng: Number((78.44 + Math.random() * 0.05).toFixed(5)) };
  const drop = { lat: 17.4400, lng: 78.3489 };
  const online = async () => {
    await clearOpenOrders();
    assert.equal((await request('POST', '/api/driver/update', driverToken, { driver_id: driver.id, status: 'ONLINE', ...pickup })).status, 200);
    assert.equal((await request('POST', '/api/driver/location/update', driverToken, { driverId: driver.id, ...pickup, speed: 0, bearing: 0, bypassSpeedFilter: true })).status, 200);
  };
  await online();

  let n = 0;
  const book = async () => {
    const r = await request('POST', '/api/trips/create', customer, {
      pickupLat: pickup.lat, pickupLng: pickup.lng, dropLat: drop.lat, dropLng: drop.lng,
      pickupAddress: 'Abids, Hyderabad', dropAddress: 'Hitec City, Hyderabad', vehicleId: 'v_3w',
      paymentMethod: 'WALLET', idempotencyKey: `cx-book-${suffix}-${++n}`
    });
    assert.equal(r.status, 200, JSON.stringify(r.data));
    return r.data.trip;
  };
  const step = (tripId, action) => request('POST', `/api/orders/${action}`, driverToken, { orderId: tripId, idempotencyKey: `cx-${action}-${tripId}` });
  const reject = (tripId) => request('POST', '/api/trip/emergency-reject', driverToken, { driver_id: driver.id, order_id: tripId, reason: 'vehicle_breakdown', notes: 'Tyre puncture', video_data: VIDEO, duration: 6 });
  const getTrip = async (tripId) => {
    const r = await request('GET', `/api/trips/${tripId}`, customer);
    return r.data.trip || r.data;
  };
  const rejectionFor = async (tripId) => (await request('GET', '/api/admin/rejections', admin)).data.rejections.filter(r => r.orderId === tripId);

  // ---- 1. After accepting: a cancel request keeps the trip with the driver.
  const startBalance = await balance();
  const tripA = await book();
  assert.equal(await balance(), startBalance - paise(tripA.totalFare), 'fare held at booking');
  for (const a of ['accept', 'start-arriving']) assert.equal((await step(tripA.id, a)).status, 200, a);

  let r = await reject(tripA.id);
  assert.equal(r.status, 202, JSON.stringify(r.data));
  assert.equal(r.data.kind, 'CANCEL_REQUEST');
  assert.equal((await getTrip(tripA.id)).status, 'DRIVER_ARRIVING', 'trip stays with the driver until staff reply');
  assert.equal((await reject(tripA.id)).status, 409, 'only one open cancel request per trip');

  // Declined: the driver continues.
  let [reqA] = await rejectionFor(tripA.id);
  assert.equal(reqA.kind, 'CANCEL_REQUEST');
  assert.equal(reqA.tripStatusAtRequest, 'DRIVER_ARRIVING');
  r = await request('POST', '/api/admin/rejections/update', admin, { rejectionId: reqA.id, action: 'REJECT' });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal(r.data.rejection.status, 'DECLINED_CONTINUE_TRIP');
  assert.equal((await getTrip(tripA.id)).status, 'DRIVER_ARRIVING');
  assert.doesNotMatch(JSON.stringify(r.data), /₹\s?100/, 'no invented penalty amount');

  // Asked again and approved: trip cancelled, fare returned to the wallet.
  assert.equal((await reject(tripA.id)).status, 202);
  reqA = (await rejectionFor(tripA.id)).find(x => x.status === 'PENDING_REVIEW');
  r = await request('POST', '/api/admin/rejections/update', admin, { rejectionId: reqA.id, action: 'APPROVE' });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal(r.data.rejection.status, 'APPROVED_TRIP_CANCELLED');
  assert.equal(r.data.trip.status, 'CANCELLED');
  assert.equal((await getTrip(tripA.id)).status, 'CANCELLED');
  assert.equal(await balance(), startBalance, 'approved cancel request returns the fare');

  // ---- 2. Staff cannot jump a trip forward; cancelling needs a reason and refunds.
  await online();
  const tripB = await book();
  assert.equal((await step(tripB.id, 'accept')).status, 200);
  for (const status of ['DELIVERED', 'IN_TRANSIT', 'DRIVER_ASSIGNED']) {
    assert.equal((await request('POST', '/api/admin/trips/update-status', admin, { tripId: tripB.id, status, reason: 'test' })).status, 400, status);
  }
  assert.equal((await request('POST', '/api/admin/trips/update-status', admin, { tripId: tripB.id, status: 'CANCELLED' })).status, 400, 'reason required');
  assert.equal((await request('POST', '/api/admin/trips/update-status', admin, { tripId: tripB.id, status: 'FAILED', reason: 'Not at drop' })).status, 409, 'FAILED only at the drop point');
  r = await request('POST', '/api/admin/trips/update-status', admin, { tripId: tripB.id, status: 'CANCELLED', reason: 'Customer called support' });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal(r.data.trip.status, 'CANCELLED');
  assert.equal(await balance(), startBalance, 'staff cancel returns the fare');
  assert.equal((await request('POST', '/api/admin/trips/update-status', admin, { tripId: tripB.id, status: 'CANCELLED', reason: 'again' })).status, 409, 'cannot cancel twice');
  assert.equal(await balance(), startBalance, 'no double refund');

  // ---- 3. Before accepting: a rejection sends the trip back to dispatch at once.
  await online();
  const tripC = await book();
  const assigned = await getTrip(tripC.id);
  if (assigned.status === 'DRIVER_ASSIGNED' && (assigned.driver?.id === driver.id || assigned.driverId === driver.id)) {
    r = await reject(tripC.id);
    assert.equal(r.status, 201, JSON.stringify(r.data));
    assert.equal(r.data.tripStatus, 'SEARCHING_DRIVER');
    const [rejC] = await rejectionFor(tripC.id);
    assert.equal(rejC.kind, 'REJECTION');
  }
  // Clean up: cancel by staff (refunds).
  assert.equal((await request('POST', '/api/admin/trips/cancel-override', admin, { orderId: tripC.id, reason: 'Test clean-up' })).status, 200);
  assert.equal(await balance(), startBalance);
  // Sign the driver off so later tests' bookings at the same pickup go to their own drivers.
  assert.equal((await request('POST', '/api/driver/update', driverToken, { driver_id: driver.id, status: 'OFFLINE', ...pickup })).status, 200);
});
