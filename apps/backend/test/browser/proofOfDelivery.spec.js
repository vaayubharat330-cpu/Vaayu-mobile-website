// Proof of delivery in the customer app, in a real browser: after a real delivery with the delivery OTP, a photo
// and the receiver's name, the customer's order list shows the proof and loads the private photo.
const { test, expect } = require('@playwright/test');
const path = require('path');
const fs = require('fs');
const zlib = require('zlib');
const jwt = require('jsonwebtoken');
const dotenv = require('dotenv');
const { Pool } = require('pg');
const { useLocalCdn } = require('./localCdn');

const envFile = path.resolve(__dirname, '..', '..', '.env');
const env = fs.existsSync(envFile) ? dotenv.parse(fs.readFileSync(envFile)) : {};
const secret = env.JWT_SECRET || process.env.JWT_SECRET;
const databaseUrl = process.env.DATABASE_URL || env.DATABASE_URL;
const sign = (user) => jwt.sign({ ...user, city: 'Hyderabad' }, secret, { algorithm: 'HS256', expiresIn: 600 });

async function readTrip(tripId) {
  const pool = new Pool({ connectionString: databaseUrl, max: 1 });
  try {
    // The trip is saved to the database a moment after the booking answers: wait for it instead of reading once.
    for (let i = 0; i < 30; i++) {
      const { rows } = await pool.query("SELECT data FROM vaayu_records WHERE collection='trips' AND record_key=$1", [`id:${tripId}`]);
      if (rows[0]) return rows[0].data;
      await new Promise((r) => setTimeout(r, 200));
    }
    return undefined;
  } finally { await pool.end(); }
}

function pngDataUrl() {
  const table = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = (buf) => { let c = 0xffffffff; for (const b of buf) c = table[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([len, td, c]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(8, 0); ihdr.writeUInt32BE(8, 4); ihdr[8] = 8; ihdr[9] = 0;
  const raw = Buffer.alloc(9 * 8); for (let i = 0; i < raw.length; i++) raw[i] = i % 9 === 0 ? 0 : (i * 71) & 0xff;
  const png = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
  return `data:image/png;base64,${png.toString('base64')}`;
}

test('customer sees proof of delivery and opens the delivery photo', async ({ page, request }) => {
  test.setTimeout(120000);
  const suffix = String(Math.floor(10000 + Math.random() * 90000));
  const admin = sign({ id: 'adm_browser_pod', name: 'Browser Admin', phone: '9999944444', role: 'ADMIN' });
  const call = async (method, url, auth, data) => {
    const res = await request.fetch(url, { method, headers: auth ? { Authorization: `Bearer ${auth}` } : {}, data });
    return { status: res.status(), data: await res.json().catch(() => ({})) };
  };

  const phone = '98999' + suffix;
  const sent = (await call('POST', '/api/auth/send-otp', null, { phone, isSignUp: true, email: phone + '@test.example', name: 'Pod Customer' })).data;
  const code = (await call('GET', '/api/admin/otp/requests', admin)).data.requests.find(q => q.id === sent.challengeId).code;
  const customer = (await call('POST', '/api/auth/verify-otp', null, { phone, otp: code, isSignUp: true, email: phone + '@test.example', name: 'Pod Customer' })).data.token;

  const driver = (await call('POST', '/api/admin/drivers/create', admin, { name: 'Pod Browser Driver', phone: '91888' + suffix, vehicleId: 'v_3w', vehicleNumber: 'TS09PB' + suffix.slice(0, 4), city: 'Hyderabad' })).data.driver;
  expect((await call('POST', '/api/admin/drivers/update-kyc', admin, { driverId: driver.id, kycStatus: 'APPROVED' })).status).toBe(200);
  const driverToken = sign({ id: driver.userId, name: driver.name, phone: driver.phone, role: 'DRIVER' });
  // Own pickup point for this run, so this test's driver is the nearest one.
  const pickup = { lat: Number((17.36 + Math.random() * 0.05).toFixed(5)), lng: Number((78.44 + Math.random() * 0.05).toFixed(5)) };
  const drop = { lat: 17.4400, lng: 78.3489 };
  const at = async (p) => expect((await call('POST', '/api/driver/location/update', driverToken, { driverId: driver.id, ...p, speed: 0, bearing: 0, bypassSpeedFilter: true })).status).toBe(200);
  expect((await call('POST', '/api/driver/update', driverToken, { driver_id: driver.id, status: 'ONLINE', ...pickup })).status).toBe(200);
  await at(pickup);

  const booking = await call('POST', '/api/trips/create', customer, { pickupLat: pickup.lat, pickupLng: pickup.lng, dropLat: drop.lat, dropLng: drop.lng, pickupAddress: 'Abids, Hyderabad', dropAddress: 'Hitec City, Hyderabad', vehicleId: 'v_3w', paymentMethod: 'CASH', idempotencyKey: `bpod-${suffix}` });
  expect(booking.status, JSON.stringify(booking.data)).toBe(200);
  const tripId = booking.data.trip.id;
  const stored = await readTrip(tripId);
  const step = (action, extra = {}) => call('POST', `/api/orders/${action}`, driverToken, { orderId: tripId, idempotencyKey: `bpod-${action}-${tripId}`, ...extra });
  for (const a of ['accept', 'start-arriving', 'arrived-pickup']) expect((await step(a)).status, a).toBe(200);
  expect((await step('confirm-pickup', { otp: String(stored.pickupOtp) })).status).toBe(200);
  expect((await step('start-transit')).status).toBe(200);
  await at(drop);
  expect((await step('arrived-dropoff')).status).toBe(200);
  const photo = await call('POST', '/api/trip/proof-photo', driverToken, { trip_id: tripId, image_data: pngDataUrl() });
  expect(photo.status).toBe(200);
  expect((await step('complete', { otp: String(stored.deliveryOtp), proof: { receiverName: 'Ravi at reception', podPhotoUrl: photo.data.proofPhotoRef } })).status).toBe(200);
  expect((await call('POST', '/api/driver/update', driverToken, { driver_id: driver.id, status: 'OFFLINE', ...drop })).status).toBe(200);

  // ---- Customer app: My Orders shows the proof; the photo loads with the customer's sign-in.
  await useLocalCdn(page.context());
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.addInitScript(t => sessionStorage.setItem('vaayu_customer_token', t), customer);
  await page.goto('/classic');
  await expect(page.getByTestId('menu-button')).toBeVisible({ timeout: 15000 });
  await page.getByTestId('menu-button').click();
  await page.getByTestId('nav-ORDERS_HISTORY').first().click();
  const proof = page.getByTestId('delivery-proof').first();
  await expect(proof).toContainText('Received by: Ravi at reception');
  await expect(proof).toContainText('delivery OTP checked');
  await proof.getByTestId('delivery-proof-show-photo').click();
  const img = proof.getByTestId('delivery-proof-photo');
  await expect(img).toBeVisible();
  expect(await img.evaluate(el => el.naturalWidth)).toBe(8);
  expect(errors).toEqual([]);
});
