// Service fee limit, end to end through the API: a long cash order puts the driver over the Rs 500 limit, after that he
// cannot go online or accept a cash order, staff record his payment, and he is unblocked by himself.
const { test, expect } = require('@playwright/test');
const path = require('path');
const fs = require('fs');
const jwt = require('jsonwebtoken');
const dotenv = require('dotenv');
const { useLocalCdn } = require('./localCdn');
const { Pool } = require('pg');

const envFile = path.resolve(__dirname, '..', '..', '.env');
const env = fs.existsSync(envFile) ? dotenv.parse(fs.readFileSync(envFile)) : {};
const secret = env.JWT_SECRET || process.env.JWT_SECRET;
const databaseUrl = process.env.DATABASE_URL || env.DATABASE_URL;
const adminAccounts = (() => { try { return JSON.parse(process.env.VAAYU_ADMIN_USERS_JSON || env.VAAYU_ADMIN_USERS_JSON || '[]'); } catch (_) { return []; } })();
const superAdmin = adminAccounts.find(a => a.role === 'SUPER_ADMIN') || adminAccounts[0];
const sign = (user) => jwt.sign({ ...user, city: 'Hyderabad' }, secret, { algorithm: 'HS256', expiresIn: 900 });

async function readTrip(tripId) {
  const pool = new Pool({ connectionString: databaseUrl, max: 1 });
  try {
    for (let i = 0; i < 30; i++) {
      const { rows } = await pool.query("SELECT data FROM vaayu_records WHERE collection='trips' AND record_key=$1", [`id:${tripId}`]);
      if (rows[0]) return rows[0].data;
      await new Promise((r) => setTimeout(r, 200));
    }
  } finally { await pool.end(); }
}

test('at the limit: no going online, no accepting; staff payment unblocks him', async ({ browser, request }) => {
  test.setTimeout(180000);
  const suffix = String(Math.floor(10000 + Math.random() * 90000));
  const admin = sign({ id: 'adm_fee_limit', name: 'Fee Admin', phone: '9999944446', role: 'ADMIN' });
  const call = async (method, url, auth, data) => {
    const res = await request.fetch(url, { method, headers: auth ? { Authorization: `Bearer ${auth}` } : {}, data });
    return { status: res.status(), data: await res.json().catch(() => ({})) };
  };
  const phone = '98997' + suffix;
  const sent = (await call('POST', '/api/auth/send-otp', null, { phone, isSignUp: true, email: phone + '@test.example', name: 'Fee Customer' })).data;
  const code = (await call('GET', '/api/admin/otp/requests', admin)).data.requests.find(q => q.id === sent.challengeId).code;
  const customer = (await call('POST', '/api/auth/verify-otp', null, { phone, otp: code, isSignUp: true, email: phone + '@test.example', name: 'Fee Customer' })).data.token;
  const driver = (await call('POST', '/api/admin/drivers/create', admin, { name: 'Fee Limit Driver', phone: '91886' + suffix, vehicleId: 'v_ace', vehicleNumber: 'TS09FL' + suffix.slice(0, 4), city: 'Hyderabad' })).data.driver;
  expect((await call('POST', '/api/admin/drivers/update-kyc', admin, { driverId: driver.id, kycStatus: 'APPROVED' })).status).toBe(200);
  const dt = sign({ id: driver.userId, name: driver.name, phone: driver.phone, role: 'DRIVER' });

  const pickup = { lat: Number((17.36 + Math.random() * 0.05).toFixed(5)), lng: Number((78.44 + Math.random() * 0.05).toFixed(5)) };
  const drop = { lat: 16.5062, lng: 80.6480 }; // Vijayawada: a long order, so its fee is large
  const at = async (p) => expect((await call('POST', '/api/driver/location/update', dt, { driverId: driver.id, ...p, speed: 0, bearing: 0, bypassSpeedFilter: true })).status).toBe(200);
  expect((await call('POST', '/api/driver/update', dt, { driver_id: driver.id, status: 'ONLINE', ...pickup })).status).toBe(200);
  await at(pickup);

  const book = (key) => call('POST', '/api/trips/create', customer, { pickupLat: pickup.lat, pickupLng: pickup.lng, dropLat: drop.lat, dropLng: drop.lng, pickupAddress: 'Abids, Hyderabad', dropAddress: 'Vijayawada', vehicleId: 'v_ace', paymentMethod: 'CASH', idempotencyKey: key });
  const first = await book(`fl1-${suffix}`);
  expect(first.status, JSON.stringify(first.data)).toBe(200);
  const tripId = first.data.trip.id;
  const stored = await readTrip(tripId);
  const step = (action, extra = {}) => call('POST', `/api/orders/${action}`, dt, { orderId: tripId, idempotencyKey: `fl-${action}-${tripId}`, ...extra });
  // Under the limit: accepting is allowed, even though this order will take him over it.
  for (const a of ['accept', 'start-arriving', 'arrived-pickup']) expect((await step(a)).status, a).toBe(200);
  expect((await step('confirm-pickup', { otp: String(stored.pickupOtp) })).status).toBe(200);
  expect((await step('start-transit')).status).toBe(200);
  await at(drop);
  expect((await step('arrived-dropoff')).status).toBe(200);
  expect((await step('complete', { otp: String(stored.deliveryOtp), proof: { receiverName: 'Fee Receiver' } })).status).toBe(200);

  const prof = (await call('GET', '/api/driver/profile', dt)).data;
  expect(prof.service_fee_owed, JSON.stringify(prof.service_fee_parts)).toBeGreaterThanOrEqual(500);
  expect(prof.available_cash_limit).toBe(0);

  // Over the limit: offline, cannot go online, cannot accept another cash order.
  expect((await call('POST', '/api/driver/update', dt, { driver_id: driver.id, status: 'ONLINE', ...drop })).status).toBe(403);
  const second = await book(`fl2-${suffix}`);
  expect(second.status).toBe(200);
  const refused = await call('POST', '/api/orders/accept', dt, { orderId: second.data.trip.id, idempotencyKey: `fl-acc2-${suffix}` });
  expect(refused.status).toBe(403); // never offered to him, so it is not his to accept
  // He is not even offered cash orders while at the limit (offers are filtered; the accept check is a second line).
  await new Promise(r => setTimeout(r, 3000));
  const offers = (await call('GET', '/api/driver/offers', dt)).data.offers || [];
  expect(offers.some(o => o.orderId === second.data.trip.id)).toBe(false);

  // Staff record the payment: more than owed is refused; the exact amount unblocks him.
  const owed = prof.service_fee_owed;
  const tooMuch = await call('POST', '/api/admin/drivers/service-fee-payment', admin, { driverId: driver.id, amount: owed + 100, reference: `UPI-X-${suffix}` });
  expect(tooMuch.status).toBe(409);
  if (superAdmin) {
    // Staff do it in the admin portal: Service Fees tab, amount and receipt number, Record payment.
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    await useLocalCdn(ctx);
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(`admin: ${e.message}`));
    await page.goto('/admin.html');
    await page.locator('input[type="email"]').fill(superAdmin.username);
    await page.locator('input[type="password"]').fill(superAdmin.password);
    await page.locator('form button[type="submit"]').click();
    await page.getByText('Service Fees').first().click({ timeout: 15000 });
    const row = page.getByTestId(`fee-row-${driver.id}`);
    await expect(row).toBeVisible({ timeout: 15000 });
    await expect(page.getByTestId(`fee-owed-${driver.id}`)).toContainText('AT LIMIT');
    await expect(page.getByTestId(`fee-record-${driver.id}`)).toBeDisabled(); // no amount yet
    await page.getByTestId(`fee-amount-${driver.id}`).fill(String(Math.round((owed - 100) * 100) / 100));
    await page.getByTestId(`fee-ref-${driver.id}`).fill(`UPI-A-${suffix}`);
    await page.getByTestId(`fee-record-${driver.id}`).click();
    await expect(page.getByTestId('fee-msg')).toContainText('can take orders', { timeout: 10000 });
    await expect(page.getByTestId(`fee-owed-${driver.id}`)).not.toContainText('AT LIMIT');
    expect(errors).toEqual([]);
    await ctx.close();
  } else {
    const part = await call('POST', '/api/admin/drivers/service-fee-payment', admin, { driverId: driver.id, amount: owed - 100, reference: `UPI-A-${suffix}` });
    expect(part.status, JSON.stringify(part.data)).toBe(200);
    expect(part.data.can_work).toBe(true);
  }
  const again = await call('POST', '/api/admin/drivers/service-fee-payment', admin, { driverId: driver.id, amount: owed - 100, reference: `UPI-A-${suffix}` });
  expect(again.data.duplicate).toBe(true); // the same reference is not counted twice
  expect((await call('POST', '/api/driver/update', dt, { driver_id: driver.id, status: 'ONLINE', ...drop })).status).toBe(200);
  const after = (await call('GET', '/api/driver/profile', dt)).data;
  expect(after.service_fee_owed).toBeCloseTo(100, 2);
  expect(after.available_cash_limit).toBeCloseTo(400, 2);
});
