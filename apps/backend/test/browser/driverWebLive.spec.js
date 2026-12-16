// A real order handled entirely through the driver website: the customer books a cash order by API, the driver
// website pops the offer, the driver accepts it and presses every trip button, enters the pickup code, takes the
// proof-of-delivery photo and enters the delivery code. Then the profile shows the service fee owed (Vaayu's share only).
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
const sign = (user) => jwt.sign({ ...user, city: 'Hyderabad' }, secret, { algorithm: 'HS256', expiresIn: 900 });
const outDir = path.resolve(__dirname, '..', '..', '..', '..', 'scratch', 'claude_transfer', 'driver_web');
fs.mkdirSync(outDir, { recursive: true });

async function readTrip(tripId) {
  const pool = new Pool({ connectionString: databaseUrl, max: 1 });
  try {
    for (let i = 0; i < 30; i++) {
      const { rows } = await pool.query("SELECT data FROM vaayu_records WHERE collection='trips' AND record_key=$1", [`id:${tripId}`]);
      if (rows[0]) return rows[0].data;
      await new Promise((r) => setTimeout(r, 200));
    }
    return undefined;
  } finally { await pool.end(); }
}
function pngFile() {
  const table = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = (buf) => { let c = 0xffffffff; for (const b of buf) c = table[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([len, td, c]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(8, 0); ihdr.writeUInt32BE(8, 4); ihdr[8] = 8; ihdr[9] = 0;
  const raw = Buffer.alloc(9 * 8); for (let i = 0; i < raw.length; i++) raw[i] = i % 9 === 0 ? 0 : (i * 71) & 0xff;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

test('driver website: accept a real cash order and run the whole trip', async ({ browser, request }) => {
  test.setTimeout(240000);
  const suffix = String(Math.floor(10000 + Math.random() * 90000));
  const admin = sign({ id: 'adm_driver_live', name: 'Live Admin', phone: '9999944445', role: 'ADMIN' });
  const call = async (method, url, auth, data) => {
    const res = await request.fetch(url, { method, headers: auth ? { Authorization: `Bearer ${auth}` } : {}, data });
    return { status: res.status(), data: await res.json().catch(() => ({})) };
  };
  const phone = '98998' + suffix;
  const sent = (await call('POST', '/api/auth/send-otp', null, { phone, isSignUp: true, email: phone + '@test.example', name: 'Live Customer' })).data;
  const code = (await call('GET', '/api/admin/otp/requests', admin)).data.requests.find(q => q.id === sent.challengeId).code;
  const customer = (await call('POST', '/api/auth/verify-otp', null, { phone, otp: code, isSignUp: true, email: phone + '@test.example', name: 'Live Customer' })).data.token;
  const driver = (await call('POST', '/api/admin/drivers/create', admin, { name: 'Live Web Driver', phone: '91887' + suffix, vehicleId: 'v_3w', vehicleNumber: 'TS09LW' + suffix.slice(0, 4), city: 'Hyderabad' })).data.driver;
  expect((await call('POST', '/api/admin/drivers/update-kyc', admin, { driverId: driver.id, kycStatus: 'APPROVED' })).status).toBe(200);
  const driverToken = sign({ id: driver.userId, name: driver.name, phone: driver.phone, role: 'DRIVER' });

  const pickup = { lat: Number((17.36 + Math.random() * 0.05).toFixed(5)), lng: Number((78.44 + Math.random() * 0.05).toFixed(5)) };
  const drop = { lat: 17.4400, lng: 78.3489 };
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, geolocation: { latitude: pickup.lat, longitude: pickup.lng }, permissions: ['geolocation'] });
  await useLocalCdn(ctx);
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.addInitScript((t) => sessionStorage.setItem('vaayu_driver_token', t), driverToken);
  await page.goto('/driver/#/duty');
  await page.locator('#duty-toggle').click();
  await expect(page.locator('#duty-toggle')).toHaveText(/GO OFFLINE/, { timeout: 10000 });
  await page.waitForTimeout(2500); // a location ping reaches the server, so this driver is the nearest one

  const booking = await call('POST', '/api/trips/create', customer, { pickupLat: pickup.lat, pickupLng: pickup.lng, dropLat: drop.lat, dropLng: drop.lng, pickupAddress: 'Abids, Hyderabad', dropAddress: 'Hitec City, Hyderabad', vehicleId: 'v_3w', paymentMethod: 'CASH', idempotencyKey: `dwl-${suffix}` });
  expect(booking.status, JSON.stringify(booking.data)).toBe(200);
  const tripId = booking.data.trip.id;
  const stored = await readTrip(tripId);

  // The offer pops up on the website; accept it.
  await expect(page.locator('#offer-accept')).toBeVisible({ timeout: 40000 });
  await page.screenshot({ path: path.join(outDir, 'live_offer.png') });
  await page.locator('#offer-accept').click();
  await expect(page.locator('#trip-status')).toBeVisible({ timeout: 15000 });
  await page.screenshot({ path: path.join(outDir, 'live_trip_accepted.png') });

  await page.locator('#btn-start-arriving').click();
  await page.locator('#btn-arrived-pickup').click({ timeout: 15000 });
  await page.locator('#btn-pickup-code').click({ timeout: 15000 });
  await page.locator('#code-input').fill('0000');
  await page.locator('#code-submit').click();
  await expect(page.locator('[role=alert]').filter({ hasText: /pickup code/i }).first()).toBeVisible({ timeout: 10000 }); // wrong code is refused
  await page.locator('#code-input').fill(String(stored.pickupOtp));
  await page.locator('#code-submit').click();
  await page.locator('#btn-start-transit').click({ timeout: 15000 });
  // A test cannot drive 16 km: move the driver to the drop point (the server's speed check is bypassed for tests),
  // and move the browser's own location too so the website's pings agree.
  expect((await call('POST', '/api/driver/location/update', driverToken, { driverId: driver.id, ...drop, speed: 0, bearing: 0, bypassSpeedFilter: true })).status).toBe(200);
  await ctx.setGeolocation({ latitude: drop.lat, longitude: drop.lng });
  await page.waitForTimeout(2500);
  await page.locator('#btn-arrived-dropoff').click({ timeout: 15000 });
  await page.screenshot({ path: path.join(outDir, 'live_trip_at_drop.png') });
  await page.locator('#btn-complete').click({ timeout: 15000 });
  await page.locator('#recv-name').fill('Ravi at reception');
  await page.setInputFiles('#pod-file', { name: 'proof.png', mimeType: 'image/png', buffer: pngFile() });
  await expect(page.locator('#pod-slot img, #pod-slot canvas').first()).toBeVisible({ timeout: 10000 });
  await page.locator('#pod-continue').click();
  await page.locator('#code-input').fill(String(stored.deliveryOtp));
  await page.locator('#code-submit').click();
  await expect(page.locator('#rate-send')).toBeVisible({ timeout: 15000 });
  await page.locator('[data-star="5"]').click();
  await page.locator('#rate-send').click();

  // What the server now holds: delivered, with the photo and the receiver's name.
  const done = await readTrip(tripId);
  expect(done.status).toBe('DELIVERED');
  const detail = (await call('GET', `/api/trips/${tripId}`, driverToken)).data.trip || {};
  expect(JSON.stringify(detail)).toContain('Ravi at reception');

  // The service fee owed after this cash order: Vaayu's share only, within the Rs 500 limit.
  const profile = (await call('GET', '/api/driver/profile', driverToken)).data;
  expect(profile.service_fee_limit).toBe(500);
  expect(profile.service_fee_owed).toBeGreaterThan(0);
  expect(profile.service_fee_owed).toBeLessThan(Number(done.totalFare ?? done.fareBreakdown?.total));
  expect(profile.available_cash_limit).toBeCloseTo(500 - profile.service_fee_owed, 2);
  expect(errors).toEqual([]);

  // The earnings page on the website shows the same owed amount.
  await page.goto('/driver/#/earnings');
  await expect(page.locator('#page')).toContainText('Service fee you can still owe', { timeout: 10000 });
  // The week card shows what the driver earned (his share), not the whole fare he collected.
  await expect(page.locator('#week-total')).toHaveText(new RegExp('₹' + Number(done.driverEarnings).toLocaleString('en-IN') + '(\\.00)?$'));
  await page.screenshot({ path: path.join(outDir, 'live_earnings_after.png'), fullPage: true });
  // The pay sheet lists the four parts of the fee.
  await page.locator('#btn-fee').click();
  await expect(page.locator('#fee-parts')).toContainText('Platform fee');
  await expect(page.locator('#fee-parts')).toContainText('GST');
  await expect(page.locator('#fee-parts')).toContainText('TCS');
  await expect(page.locator('#fee-parts')).toContainText('Service charge');
  expect(profile.service_fee_parts.platformFee).toBeGreaterThan(0);
  await ctx.close();
});
