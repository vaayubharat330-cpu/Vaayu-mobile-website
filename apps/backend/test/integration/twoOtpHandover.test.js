const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const dotenv = require(path.join(__dirname, '..', '..', 'node_modules', 'dotenv'));
const jwt = require(path.join(__dirname, '..', '..', 'node_modules', 'jsonwebtoken'));
const { Pool } = require(path.join(__dirname, '..', '..', 'node_modules', 'pg'));
const WebSocket = require(path.join(__dirname, '..', '..', 'node_modules', 'ws'));

// Joins a trip's live channel and returns whether the server allowed it.
function tryJoinTripRoom(authToken, tripId) {
  const wsBase = base.replace(/^http/, 'ws');
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`${wsBase}/ws?token=${authToken}`);
    const timer = setTimeout(() => { ws.terminate(); reject(new Error('Timed out joining trip room')); }, 5000);
    ws.on('open', () => ws.send(JSON.stringify({ action: 'join', room: `trip:${tripId}` })));
    ws.on('message', raw => {
      let m; try { m = JSON.parse(raw.toString()); } catch (_) { return; }
      if (m.event === 'room_joined' && m.room === `trip:${tripId}`) { clearTimeout(timer); ws.close(); resolve(m.success === true); }
    });
    ws.on('error', err => { clearTimeout(timer); reject(err); });
  });
}

const envFile = path.resolve(__dirname, '..', '..', '.env');
const parsed = fs.existsSync(envFile) ? dotenv.parse(fs.readFileSync(envFile)) : {};
const secret = process.env.VAAYU_TEST_JWT_SECRET || parsed.JWT_SECRET || '';
const { clearOpenOrders } = require('../helpers/clearOpenOrders');
const base = process.env.VAAYU_TEST_BASE || 'http://127.0.0.1:4000';
const databaseUrl = process.env.DATABASE_URL || parsed.DATABASE_URL || '';

function token(user) {
  return jwt.sign({ ...user, city: 'Hyderabad' }, secret, { algorithm: 'HS256', expiresIn: 600 });
}

async function request(method, url, auth, body) {
  const options = { method, headers: { Authorization: `Bearer ${auth}` } };
  if (body !== undefined) {
    options.headers['Content-Type'] = 'application/json';
    options.body = JSON.stringify(body);
  }
  const res = await fetch(base + url, options);
  const text = await res.text();
  let data = null;
  try { data = JSON.parse(text); } catch (_) { data = { raw: text }; }
  return { status: res.status, data };
}

async function readTrip(tripId) {
  const pool = new Pool({ connectionString: databaseUrl, max: 1 });
  try {
    const { rows } = await pool.query("SELECT data FROM vaayu_records WHERE collection='trips' AND record_key=$1", [`id:${tripId}`]);
    assert.equal(rows.length, 1, `Authoritative PostgreSQL trip ${tripId} must exist`);
    return rows[0].data;
  } finally { await pool.end(); }
}


async function transition(driverToken, tripId, action, extra = {}) {
  return request('POST', `/api/orders/${action}`, driverToken, { orderId: tripId, idempotencyKey: `two-otp-${action}-${tripId}-${extra.otp || ''}`, ...extra });
}
function assertState(trip, expected, label) {
  assert.equal(trip.status, expected, `${label}: PostgreSQL state must be ${expected}`);
  assert.ok(Number.isInteger(Number(trip.version)) && Number(trip.version) > 0, `${label}: version must remain valid`);
}


// Two-person hand-over: the sender reads the pickup OTP to the driver, a different receiver reads
// the delivery OTP to the driver. Each person only ever sees their own code; the driver sees neither.
test('Two OTPs: sender confirms pickup, separate receiver confirms delivery', async () => {
  assert.ok(secret.length >= 32, 'JWT secret must be at least 32 chars');
  assert.ok(databaseUrl, 'DATABASE_URL is required');

  const admin = token({ id: 'adm_two_otp', name: 'Two OTP Admin', phone: '9999966666', role: 'ADMIN' });
  const suffix = String(Math.floor(10000 + Math.random() * 90000));
  const created = await request('POST', '/api/admin/drivers/create', admin, {
    name: 'Two OTP Driver', phone: '91222' + suffix, vehicleId: 'v_2w', vehicleNumber: 'TS09TO' + suffix.slice(0, 4), city: 'Hyderabad'
  });
  assert.equal(created.status, 201, JSON.stringify(created.data));
  const driver = created.data.driver;
  assert.equal((await request('POST', '/api/admin/drivers/update-kyc', admin, { driverId: driver.id, kycStatus: 'APPROVED' })).status, 200);

  const driverToken = token({ id: driver.userId, name: driver.name, phone: driver.phone, role: 'DRIVER' });
  const pickup = { lat: 17.3654, lng: 78.4958 }; // own spot, so drivers left online by other tests are farther away
  const drop = { lat: 17.4400, lng: 78.3489 };
  await clearOpenOrders();
  assert.equal((await request('POST', '/api/driver/update', driverToken, { driver_id: driver.id, status: 'ONLINE', ...pickup })).status, 200);
  assert.equal((await request('POST', '/api/driver/location/update', driverToken, { driverId: driver.id, ...pickup, speed: 0, bearing: 0 })).status, 200);

  const senderPhone = '98111' + suffix;
  const receiverPhone = '97222' + suffix;
  const sender = token({ id: `cust_sender_${suffix}`, name: 'Sender', phone: senderPhone, role: 'CUSTOMER' });
  const receiver = token({ id: `cust_receiver_${suffix}`, name: 'Receiver', phone: `+91 ${receiverPhone}`, role: 'CUSTOMER' });
  const stranger = token({ id: `cust_stranger_${suffix}`, name: 'Stranger', phone: '96333' + suffix, role: 'CUSTOMER' });

  const badPhone = await request('POST', '/api/trips/create', sender, {
    pickupLat: pickup.lat, pickupLng: pickup.lng, dropLat: drop.lat, dropLng: drop.lng, vehicleId: 'v_2w',
    receiverPhone: '12345', paymentMethod: 'CASH_ON_DELIVERY', idempotencyKey: `two-otp-bad-${suffix}`
  });
  assert.equal(badPhone.status, 400, 'An invalid receiver phone must be rejected');

  const booking = await request('POST', '/api/trips/create', sender, {
    pickupLat: pickup.lat, pickupLng: pickup.lng, dropLat: drop.lat, dropLng: drop.lng,
    pickupAddress: 'Abids, Hyderabad', dropAddress: 'Hitec City, Hyderabad', vehicleId: 'v_2w',
    receiverName: 'Ravi Receiver', receiverPhone, paymentMethod: 'CASH_ON_DELIVERY', idempotencyKey: `two-otp-${suffix}`
  });
  assert.equal(booking.status, 200, JSON.stringify(booking.data));
  const tripId = booking.data.trip.id;
  const stored = await readTrip(tripId);
  assert.equal(stored.receiverPhone, receiverPhone, 'Receiver phone must be stored normalised');
  assert.equal(stored.receiverName, 'Ravi Receiver');

  // Sender: pickup OTP only.
  assert.equal(String(booking.data.trip.pickupOtp), String(stored.pickupOtp));
  assert.equal(Object.hasOwn(booking.data.trip, 'deliveryOtp'), false, 'Sender must not see the receiver\'s delivery OTP');

  // Receiver: delivery OTP only, via incoming deliveries and via the trip detail.
  const incoming = await request('GET', '/api/customer/incoming-deliveries', receiver);
  assert.equal(incoming.status, 200, JSON.stringify(incoming.data));
  const parcel = incoming.data.deliveries.find(d => d.id === tripId);
  assert.ok(parcel, 'The parcel must appear in the receiver\'s incoming deliveries');
  assert.equal(String(parcel.deliveryOtp), String(stored.deliveryOtp));
  assert.equal(Object.hasOwn(parcel, 'pickupOtp'), false);
  const receiverView = await request('GET', `/api/trips/${encodeURIComponent(tripId)}`, receiver);
  assert.equal(receiverView.status, 200, 'Receiver must be able to follow the trip');
  assert.equal(String(receiverView.data.trip.deliveryOtp), String(stored.deliveryOtp));
  assert.equal(Object.hasOwn(receiverView.data.trip, 'pickupOtp'), false, 'Receiver must not see the sender\'s pickup OTP');

  // Stranger and driver: nothing.
  assert.equal((await request('GET', `/api/trips/${encodeURIComponent(tripId)}`, stranger)).status, 403);
  const strangerIncoming = await request('GET', '/api/customer/incoming-deliveries', stranger);
  assert.equal(strangerIncoming.data.deliveries.some(d => d.id === tripId), false);

  // Live updates: the receiver may follow the trip's live channel; a stranger may not.
  assert.equal(await tryJoinTripRoom(receiver, tripId), true, 'Receiver must be able to follow the trip live');
  assert.equal(await tryJoinTripRoom(stranger, tripId), false, 'A stranger must not be able to follow the trip live');

  // A receiver may read the trip but may not act on it.
  const receiverCancel = await request('POST', '/api/orders/transition', receiver, { orderId: tripId, nextState: 'CANCELLED', idempotencyKey: `two-otp-rcv-cancel-${suffix}` });
  assert.notEqual(receiverCancel.status, 200, 'Receiver must not be able to cancel the sender\'s order');

  let result = await transition(driverToken, tripId, 'accept');
  assert.equal(result.status, 200);
  const driverView = await request('GET', `/api/trips/${encodeURIComponent(tripId)}`, driverToken);
  for (const field of ['pickupOtp', 'deliveryOtp', 'trackingToken']) {
    assert.equal(Object.hasOwn(driverView.data.trip, field), false, `Driver must never see ${field}`);
  }

  assert.equal((await transition(driverToken, tripId, 'start-arriving')).status, 200);
  assert.equal((await transition(driverToken, tripId, 'arrived-pickup')).status, 200);
  // The receiver's code cannot be used at pickup.
  result = await transition(driverToken, tripId, 'confirm-pickup', { otp: String(stored.deliveryOtp) === String(stored.pickupOtp) ? '0000' : String(stored.deliveryOtp) });
  assert.equal(result.status, 400, 'The delivery OTP must not unlock pickup');
  result = await transition(driverToken, tripId, 'confirm-pickup', { otp: String(booking.data.trip.pickupOtp) });
  assert.equal(result.status, 200, 'Sender\'s pickup OTP must confirm pickup');
  assert.equal((await transition(driverToken, tripId, 'start-transit')).status, 200);
  assert.equal((await request('POST', '/api/driver/location/update', driverToken, { driverId: driver.id, ...drop, speed: 0, bearing: 0, bypassSpeedFilter: true })).status, 200);
  assert.equal((await transition(driverToken, tripId, 'arrived-dropoff')).status, 200);
  // The sender's code cannot be used at drop.
  result = await transition(driverToken, tripId, 'complete', { otp: String(stored.pickupOtp) === String(stored.deliveryOtp) ? '0000' : String(stored.pickupOtp) });
  assert.equal(result.status, 400, 'The pickup OTP must not complete delivery');
  result = await transition(driverToken, tripId, 'complete', { otp: String(parcel.deliveryOtp), proof: { receiverName: 'Ravi Receiver' } });
  assert.equal(result.status, 200, 'Receiver\'s delivery OTP must complete delivery');
  assert.equal((await readTrip(tripId)).status, 'DELIVERED');
});
