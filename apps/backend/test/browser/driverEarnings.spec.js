// Driver app Pocket in a real browser, after a real wallet-paid delivery: the balance and the earnings by day
// come from the server (fare minus commission and GST, not the full fare), and a payout request goes through
// and holds the money. Uses the OTP console (development) and reads the trip OTPs from Postgres.
const { test, expect } = require('@playwright/test');
const path = require('path');
const fs = require('fs');
const jwt = require('jsonwebtoken');
const dotenv = require('dotenv');
const { Pool } = require('pg');
const { useLocalCdn } = require('./localCdn');

const envFile = path.resolve(__dirname, '..', '..', '.env');
const env = fs.existsSync(envFile) ? dotenv.parse(fs.readFileSync(envFile)) : {};
const secret = env.JWT_SECRET || process.env.JWT_SECRET;
const databaseUrl = process.env.DATABASE_URL || env.DATABASE_URL;
const sign = (user) => jwt.sign({ ...user, city: 'Hyderabad' }, secret, { algorithm: 'HS256', expiresIn: 600 });
const admin = () => sign({ id: 'adm_browser_earn', name: 'Browser Admin', phone: '9999911111', role: 'ADMIN' });
const paise = r => Math.round(Number(r) * 100);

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

test('driver Pocket shows server earnings and requests a payout', async ({ page, request }) => {
  test.setTimeout(120000);
  const suffix = String(Math.floor(10000 + Math.random() * 90000));
  const call = async (method, url, auth, data) => {
    const res = await request.fetch(url, { method, headers: auth ? { Authorization: `Bearer ${auth}` } : {}, data });
    return { status: res.status(), data: await res.json().catch(() => ({})) };
  };

  // Customer with wallet money.
  const phone = '98333' + suffix;
  const sent = (await call('POST', '/api/auth/send-otp', null, { phone, isSignUp: true, email: phone + '@test.example', name: 'Earn Customer' })).data;
  const code = (await call('GET', '/api/admin/otp/requests', admin())).data.requests.find(q => q.id === sent.challengeId).code;
  const customer = (await call('POST', '/api/auth/verify-otp', null, { phone, otp: code, isSignUp: true, email: phone + '@test.example', name: 'Earn Customer' })).data.token;
  expect((await call('POST', '/api/customer/wallet/top-up', customer, { amount: 2000, idempotencyKey: `tu-earn-${suffix}` })).status).toBe(200);

  // Driver online at pickup.
  const created = await call('POST', '/api/admin/drivers/create', admin(), { name: 'Earn Driver', phone: '91777' + suffix, vehicleId: 'v_3w', vehicleNumber: 'TS09ER' + suffix.slice(0, 4), city: 'Hyderabad' });
  expect(created.status).toBe(201);
  const driver = created.data.driver;
  await call('POST', '/api/admin/drivers/update-kyc', admin(), { driverId: driver.id, kycStatus: 'APPROVED' });
  const driverToken = sign({ id: driver.userId, name: driver.name, phone: driver.phone, role: 'DRIVER' });
  // Own pickup point for this run, so this test's driver is the nearest one (other test drivers stay online elsewhere).
  const pickup = { lat: Number((17.36 + Math.random() * 0.05).toFixed(5)), lng: Number((78.44 + Math.random() * 0.05).toFixed(5)) }, drop = { lat: 17.4400, lng: 78.3489 };
  await call('POST', '/api/driver/update', driverToken, { driver_id: driver.id, status: 'ONLINE', ...pickup });
  await call('POST', '/api/driver/location/update', driverToken, { driverId: driver.id, ...pickup, speed: 0, bearing: 0 });

  // A wallet-paid delivery, start to finish.
  const booking = await call('POST', '/api/trips/create', customer, { pickupLat: pickup.lat, pickupLng: pickup.lng, dropLat: drop.lat, dropLng: drop.lng, pickupAddress: 'Abids', dropAddress: 'Hitec City', vehicleId: 'v_3w', paymentMethod: 'WALLET', idempotencyKey: `earn-book-${suffix}` });
  expect(booking.status, JSON.stringify(booking.data)).toBe(200);
  const tripId = booking.data.trip.id;
  const farePaise = paise(booking.data.trip.totalFare);
  const stored = await readTrip(tripId);
  const step = (action, extra = {}) => call('POST', `/api/orders/${action}`, driverToken, { orderId: tripId, idempotencyKey: `earn-${action}-${tripId}`, ...extra });
  for (const a of ['accept', 'start-arriving', 'arrived-pickup']) expect((await step(a)).status, a).toBe(200);
  expect((await step('confirm-pickup', { otp: String(stored.pickupOtp) })).status).toBe(200);
  expect((await step('start-transit')).status).toBe(200);
  await call('POST', '/api/driver/location/update', driverToken, { driverId: driver.id, ...drop, speed: 0, bearing: 0, bypassSpeedFilter: true });
  expect((await step('arrived-dropoff')).status).toBe(200);
  expect((await step('complete', { otp: String(stored.deliveryOtp) })).status).toBe(200);

  // The driver's share follows the trip's own fee breakdown (per-vehicle pricing), the same rule the server settles by.
  const net = require('../../src/services/pricing/basicFareSplit').splitTripPaise(booking.data.trip, farePaise).driverNetPaise;
  const rupees = (p) => `₹${(p / 100).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

  // ---- Driver app.
  await useLocalCdn(page.context());
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.addInitScript(t => { sessionStorage.setItem('vaayu_driver_token', t); localStorage.clear(); }, driverToken);
  await page.goto('/driver/classic.html');
  await page.waitForFunction(() => typeof window.loadDriverEarnings === 'function');
  await page.evaluate(id => window.loadDriverFromDatabase ? window.loadDriverFromDatabase(id) : null, driver.id);
  // Signed in (the token is in the session): show the cockpit as the app does after OTP sign-in.
  await page.evaluate(() => { state.isLoggedIn = true; updateLoginScreenVisibility(); });
  await page.evaluate(() => window.loadDriverEarnings());
  await page.evaluate(() => document.getElementById('sectionPocket').classList.remove('hidden'));

  await expect(page.locator('#pocketBalanceMain')).toHaveText(rupees(net), { timeout: 10000 });
  await expect(page.locator('#pocketBalanceMain')).not.toHaveText(rupees(farePaise));
  await page.locator('#cardWeeklyEarnings').click();
  const today = page.locator('#dailyEarningsList [data-earnings-day]').first();
  await expect(today).toContainText('TODAY');
  await expect(today).toContainText('1 trip');
  await expect(today).toContainText(rupees(net));
  await expect(page.locator('#weeklyEarningsModal')).not.toContainText('Surge');
  await page.locator('#btnCloseWeeklyEarnings').click();

  // ---- Payout: ₹100 is held at once and listed as pending review.
  await page.locator('#btnPocketWithdraw').click();
  await page.locator('#inputWithdrawAmount').fill('100');
  await page.locator('#inputPayoutUpiId').fill('earn.driver@okbank');
  const dialogs = [];
  page.on('dialog', d => { dialogs.push(d.message()); d.dismiss(); });
  await page.locator('#btnConfirmTransfer').click();
  await expect(page.locator('#pocketBalanceMain')).toHaveText(rupees(net - 10000), { timeout: 10000 });
  expect(dialogs).toEqual([]);
  const wallet = (await call('GET', '/api/driver/wallet', driverToken)).data.wallet;
  expect(wallet.withdrawablePaise).toBe(net - 10000);
  expect(wallet.payouts[0].status).toBe('PENDING');
  expect(wallet.payouts[0].upiId).toBe('earn.driver@okbank');

  // Asking for more than is left gives a readable message, not "[object Object]".
  await page.locator('#btnPocketWithdraw').click();
  await page.locator('#inputWithdrawAmount').fill(String((net - 10000) / 100 + 50));
  await page.locator('#btnConfirmTransfer').click();
  await expect.poll(() => dialogs.length).toBe(1);
  expect(dialogs[0]).not.toContain('[object Object]');

  expect(errors).toEqual([]);
});
