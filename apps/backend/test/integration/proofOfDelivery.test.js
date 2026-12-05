'use strict';
// Proof of delivery on the live server: a delivery completed with the receiver's OTP always records proof
// (OTP checked, time, driver); a photo and receiver name are kept when the driver gives them. The photo is private:
// the booking customer, the driver and VAAYU staff can see it; another customer cannot, nor can anyone signed out.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const zlib = require('node:zlib');
const dotenv = require(path.join(__dirname, '..', '..', 'node_modules', 'dotenv'));
const jwt = require(path.join(__dirname, '..', '..', 'node_modules', 'jsonwebtoken'));
const { Pool } = require(path.join(__dirname, '..', '..', 'node_modules', 'pg'));

const envFile = path.resolve(__dirname, '..', '..', '.env');
const parsed = fs.existsSync(envFile) ? dotenv.parse(fs.readFileSync(envFile)) : {};
const secret = process.env.VAAYU_TEST_JWT_SECRET || parsed.JWT_SECRET || '';
const { clearOpenOrders } = require('../helpers/clearOpenOrders');
const base = process.env.VAAYU_TEST_BASE || 'http://127.0.0.1:4000';
const databaseUrl = process.env.DATABASE_URL || parsed.DATABASE_URL || '';
const token = user => jwt.sign({ ...user, city: 'Hyderabad' }, secret, { algorithm: 'HS256', expiresIn: 600 });

async function request(method, url, auth, body) {
  const options = { method, headers: auth ? { Authorization: `Bearer ${auth}` } : {} };
  if (body !== undefined) { options.headers['Content-Type'] = 'application/json'; options.body = JSON.stringify(body); }
  const res = await fetch(base + url, options);
  const text = await res.text();
  let data = null;
  try { data = JSON.parse(text); } catch (_) { data = { raw: text }; }
  return { status: res.status, data, headers: res.headers };
}

async function readTrip(tripId) {
  const pool = new Pool({ connectionString: databaseUrl, max: 1 });
  try {
    const { rows } = await pool.query("SELECT data FROM vaayu_records WHERE collection='trips' AND record_key=$1", [`id:${tripId}`]);
    return rows[0] && rows[0].data;
  } finally { await pool.end(); }
}

function pngDataUrl() {
  const table = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = (buf) => { let c = 0xffffffff; for (const b of buf) c = table[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([len, td, c]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(8, 0); ihdr.writeUInt32BE(8, 4); ihdr[8] = 8; ihdr[9] = 0;
  const raw = Buffer.alloc(9 * 8); for (let i = 0; i < raw.length; i++) raw[i] = i % 9 === 0 ? 0 : (i * 53) & 0xff;
  const png = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
  return `data:image/png;base64,${png.toString('base64')}`;
}

async function signUpCustomer(admin, phone, name) {
  const sent = await fetch(base + '/api/auth/send-otp', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ phone, isSignUp: true, name }) }).then(x => x.json());
  const code = (await request('GET', '/api/admin/otp/requests', admin)).data.requests.find(q => q.id === sent.challengeId).code;
  const verified = await fetch(base + '/api/auth/verify-otp', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ phone, otp: code, isSignUp: true, name }) }).then(x => x.json());
  assert.ok(verified.token, JSON.stringify(verified));
  return verified.token;
}

test('Proof of delivery: recorded with every delivery, photo visible only to the right people', async () => {
  assert.ok(secret.length >= 32, 'JWT secret must be at least 32 chars');
  assert.ok(databaseUrl, 'DATABASE_URL is required');
  const suffix = String(Math.floor(10000 + Math.random() * 90000));
  const admin = token({ id: 'adm_pod', name: 'POD Admin', phone: '9999977777', role: 'ADMIN' });
  const customer = await signUpCustomer(admin, '98777' + suffix, 'POD Customer');
  const stranger = await signUpCustomer(admin, '98778' + suffix, 'Other Customer');

  const created = await request('POST', '/api/admin/drivers/create', admin, { name: 'POD Driver', phone: '91666' + suffix, vehicleId: 'v_3w', vehicleNumber: 'TS09PD' + suffix.slice(0, 4), city: 'Hyderabad' });
  assert.equal(created.status, 201, JSON.stringify(created.data));
  const driver = created.data.driver;
  assert.equal((await request('POST', '/api/admin/drivers/update-kyc', admin, { driverId: driver.id, kycStatus: 'APPROVED' })).status, 200);
  const driverToken = token({ id: driver.userId, name: driver.name, phone: driver.phone, role: 'DRIVER' });
  // Own pickup point for this run, so this test's driver is the nearest one.
  const pickup = { lat: Number((17.36 + Math.random() * 0.05).toFixed(5)), lng: Number((78.44 + Math.random() * 0.05).toFixed(5)) };
  const drop = { lat: 17.4400, lng: 78.3489 };
  const at = async (point) => assert.equal((await request('POST', '/api/driver/location/update', driverToken, { driverId: driver.id, ...point, speed: 0, bearing: 0, bypassSpeedFilter: true })).status, 200);
  await clearOpenOrders();
  assert.equal((await request('POST', '/api/driver/update', driverToken, { driver_id: driver.id, status: 'ONLINE', ...pickup })).status, 200);
  await at(pickup);

  const deliver = async (n, proof) => {
    await at(pickup);
    const booking = await request('POST', '/api/trips/create', customer, {
      pickupLat: pickup.lat, pickupLng: pickup.lng, dropLat: drop.lat, dropLng: drop.lng,
      pickupAddress: 'Abids, Hyderabad', dropAddress: 'Hitec City, Hyderabad', vehicleId: 'v_3w',
      paymentMethod: 'CASH', idempotencyKey: `pod-book-${suffix}-${n}`
    });
    assert.equal(booking.status, 200, JSON.stringify(booking.data));
    const tripId = booking.data.trip.id;
    const step = (action, extra = {}) => request('POST', `/api/orders/${action}`, driverToken, { orderId: tripId, idempotencyKey: `pod-${action}-${tripId}`, ...extra });
    const stored = await readTrip(tripId);
    for (const a of ['accept', 'start-arriving', 'arrived-pickup']) assert.equal((await step(a)).status, 200, a);
    assert.equal((await step('confirm-pickup', { otp: String(stored.pickupOtp) })).status, 200);
    assert.equal((await step('start-transit')).status, 200);
    await at(drop);
    assert.equal((await step('arrived-dropoff')).status, 200);
    let finalProof = null;
    if (proof) {
      const photo = await request('POST', '/api/trip/proof-photo', driverToken, { trip_id: tripId, image_data: pngDataUrl() });
      assert.equal(photo.status, 200, JSON.stringify(photo.data));
      finalProof = { receiverName: proof.receiverName, podPhotoUrl: photo.data.proofPhotoRef };
    }
    const wrong = await step('complete', { otp: '0000' === String(stored.deliveryOtp) ? '1111' : '0000', proof: finalProof });
    assert.notEqual(wrong.status, 200, 'a wrong delivery OTP must not complete the trip');
    const done = await request('POST', '/api/orders/complete', driverToken, { orderId: tripId, idempotencyKey: `pod-complete-ok-${tripId}`, otp: String(stored.deliveryOtp), proof: finalProof });
    assert.equal(done.status, 200, JSON.stringify(done.data));
    return tripId;
  };

  // ---- With a photo and receiver name.
  const tripId = await deliver(1, { receiverName: 'Lakshmi (security desk)' });
  const trip = await readTrip(tripId);
  assert.equal(trip.status, 'DELIVERED');
  assert.equal(trip.proofOfDelivery.otpVerified, true);
  assert.equal(trip.proofOfDelivery.receiverName, 'Lakshmi (security desk)');
  assert.match(trip.proofOfDelivery.podPhotoUrl, /^\/private-proof-photos\/pod_[a-f0-9]{32}\.png$/);
  assert.ok(trip.proofOfDelivery.capturedAt);

  // The customer's trip list carries the proof the app shows.
  const history = await request('GET', '/api/trips/history', customer);
  const listed = (history.data.trips || history.data.history || []).find(t => t.id === tripId);
  assert.ok(listed, 'delivered trip in the customer history');
  assert.equal(listed.proofOfDelivery.receiverName, 'Lakshmi (security desk)');

  // Who can open the photo.
  const photoUrl = `/api/trip/proof-photo?ref=${encodeURIComponent(trip.proofOfDelivery.podPhotoUrl)}`;
  const fetchPhoto = (auth) => fetch(base + photoUrl, { headers: auth ? { Authorization: `Bearer ${auth}` } : {} });
  const mine = await fetchPhoto(customer);
  assert.equal(mine.status, 200);
  assert.equal(mine.headers.get('content-type'), 'image/png');
  assert.equal((await fetchPhoto(driverToken)).status, 200, 'driver on the trip');
  assert.equal((await fetchPhoto(admin)).status, 200, 'admin');
  assert.equal((await fetchPhoto(token({ id: 'sup_pod', role: 'SUPPORT_AGENT' }))).status, 200, 'support agent');
  assert.equal((await fetchPhoto(stranger)).status, 403, 'another customer');
  assert.ok([401, 403].includes((await fetchPhoto(null)).status), 'signed out');
  assert.equal((await fetchPhoto(token({ id: 'mer_other', role: 'MERCHANT', merchantId: 'MER_NOT_THIS' }))).status, 403, 'a business that did not book it');

  // ---- Straight away, the same driver gets the next job (the accepted job's dispatch lock was released),
  //      and without photo or name the OTP check is still recorded as proof.
  const plain = await readTrip(await deliver(2, null));
  assert.equal(plain.proofOfDelivery.otpVerified, true);
  assert.equal(plain.proofOfDelivery.podPhotoUrl, null);

  assert.equal((await request('POST', '/api/driver/update', driverToken, { driver_id: driver.id, status: 'OFFLINE', ...drop })).status, 200);
});
