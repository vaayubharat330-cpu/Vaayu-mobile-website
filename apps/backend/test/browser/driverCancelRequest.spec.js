// Driver cancel request in real browsers: the driver app keeps the trip after a cancel request and clears it when
// the VAAYU team cancels; the admin sees the request pop up live, approves it, and the trip is cancelled.
// Needs an admin account in VAAYU_ADMIN_USERS_JSON and the OTP console (development).
const { test, expect } = require('@playwright/test');
const path = require('path');
const fs = require('fs');
const jwt = require('jsonwebtoken');
const dotenv = require('dotenv');
const { useLocalCdn } = require('./localCdn');

const envFile = path.resolve(__dirname, '..', '..', '.env');
const env = fs.existsSync(envFile) ? dotenv.parse(fs.readFileSync(envFile)) : {};
const secret = env.JWT_SECRET || process.env.JWT_SECRET;
const sign = (user) => jwt.sign({ ...user, city: 'Hyderabad' }, secret, { algorithm: 'HS256', expiresIn: 600 });
const adminAccounts = (() => { try { return JSON.parse(process.env.VAAYU_ADMIN_USERS_JSON || env.VAAYU_ADMIN_USERS_JSON || '[]'); } catch (_) { return []; } })();
const superAdmin = adminAccounts.find(a => a.role === 'SUPER_ADMIN') || adminAccounts[0];
const VIDEO = `data:video/webm;base64,${Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3]), Buffer.alloc(2048, 7)]).toString('base64')}`;

test('cancel request: driver keeps the trip, admin approves live, trip is cancelled', async ({ browser, request }) => {
  test.skip(!superAdmin, 'No admin account configured in VAAYU_ADMIN_USERS_JSON');
  test.setTimeout(120000);
  const suffix = String(Math.floor(10000 + Math.random() * 90000));
  const apiAdmin = sign({ id: 'adm_browser_cx', name: 'Browser Admin', phone: '9999933333', role: 'ADMIN' });
  const call = async (method, url, auth, data) => {
    const res = await request.fetch(url, { method, headers: auth ? { Authorization: `Bearer ${auth}` } : {}, data });
    return { status: res.status(), data: await res.json().catch(() => ({})) };
  };

  // Customer with wallet money, driver online at pickup, a booked and accepted trip.
  const phone = '98666' + suffix;
  const sent = (await call('POST', '/api/auth/send-otp', null, { phone, isSignUp: true, email: phone + '@test.example', name: 'Cx Customer' })).data;
  const code = (await call('GET', '/api/admin/otp/requests', apiAdmin)).data.requests.find(q => q.id === sent.challengeId).code;
  const customer = (await call('POST', '/api/auth/verify-otp', null, { phone, otp: code, isSignUp: true, email: phone + '@test.example', name: 'Cx Customer' })).data.token;
  expect((await call('POST', '/api/customer/wallet/top-up', customer, { amount: 2000, idempotencyKey: `bcx-${suffix}` })).status).toBe(200);
  const driver = (await call('POST', '/api/admin/drivers/create', apiAdmin, { name: 'Cx Driver', phone: '91555' + suffix, vehicleId: 'v_3w', vehicleNumber: 'TS09BX' + suffix.slice(0, 4), city: 'Hyderabad' })).data.driver;
  expect((await call('POST', '/api/admin/drivers/update-kyc', apiAdmin, { driverId: driver.id, kycStatus: 'APPROVED' })).status).toBe(200);
  const driverToken = sign({ id: driver.userId, name: driver.name, phone: driver.phone, role: 'DRIVER' });
  // Own pickup point for this run, so this test's driver is the nearest one (other test drivers stay online elsewhere).
  const pickup = { lat: Number((17.36 + Math.random() * 0.05).toFixed(5)), lng: Number((78.44 + Math.random() * 0.05).toFixed(5)) };
  expect((await call('POST', '/api/driver/update', driverToken, { driver_id: driver.id, status: 'ONLINE', ...pickup })).status).toBe(200);
  expect((await call('POST', '/api/driver/location/update', driverToken, { driverId: driver.id, ...pickup, speed: 0, bearing: 0, bypassSpeedFilter: true })).status).toBe(200);
  const booking = await call('POST', '/api/trips/create', customer, { pickupLat: pickup.lat, pickupLng: pickup.lng, dropLat: 17.44, dropLng: 78.3489, pickupAddress: 'Abids, Hyderabad', dropAddress: 'Hitec City, Hyderabad', vehicleId: 'v_3w', paymentMethod: 'WALLET', idempotencyKey: `bcx-book-${suffix}` });
  expect(booking.status, JSON.stringify(booking.data)).toBe(200);
  const tripId = booking.data.trip.id;
  expect((await call('POST', '/api/orders/accept', driverToken, { orderId: tripId, idempotencyKey: `bcx-acc-${tripId}` })).status).toBe(200);

  const errors = [];

  // ---- Admin signed in, on the cancellations tab.
  const adminContext = await browser.newContext();
  await useLocalCdn(adminContext);
  const adminPage = await adminContext.newPage();
  adminPage.on('pageerror', e => errors.push(`admin: ${e.message}`));
  await adminPage.goto('/admin.html');
  await adminPage.locator('input[type="email"]').fill(superAdmin.username);
  await adminPage.locator('input[type="password"]').fill(superAdmin.password);
  await adminPage.locator('form button[type="submit"]').click();
  await expect(adminPage.getByText('Order Cancellations & Proof').first()).toBeVisible({ timeout: 15000 });
  await adminPage.getByText('Order Cancellations & Proof').first().click();
  await adminPage.waitForTimeout(1500); // websocket joins its rooms

  // ---- Driver app: files the cancel request through its own screen code; the trip stays.
  const driverContext = await browser.newContext();
  await useLocalCdn(driverContext);
  const driverPage = await driverContext.newPage();
  driverPage.on('pageerror', e => errors.push(`driver: ${e.message}`));
  await driverPage.addInitScript(t => { sessionStorage.setItem('vaayu_driver_token', t); localStorage.clear(); }, driverToken);
  await driverPage.goto('/driver/classic.html');
  await driverPage.waitForFunction(() => typeof window.submitOrderRejection === 'function');
  await driverPage.evaluate(({ id, tripId, video }) => {
    state.driverId = id;
    currentTrip = { tripId };
    currentTripStatus = 'DRIVER_ACCEPTED';
    currentRejectionReason = 'vehicle_breakdown';
    currentRejectionTag = 'Tyre puncture';
    rejectionVideoDataUrl = video;
    rejectionVideoDuration = 6;
    return submitOrderRejection();
  }, { id: driver.id, tripId, video: VIDEO });
  expect(await driverPage.evaluate(() => currentTrip && currentTrip.tripId)).toBe(tripId);
  await expect(driverPage.locator('#appToastTitle')).toHaveText('Cancel request sent');

  // ---- Admin: live notice, then approve from the list.
  await expect(adminPage.getByTestId('live-notices')).toContainText('Cancel request from Cx Driver', { timeout: 10000 });
  const rejection = (await call('GET', '/api/admin/rejections', apiAdmin)).data.rejections.find(r => r.orderId === tripId);
  expect(rejection.kind).toBe('CANCEL_REQUEST');
  // The panel refreshes itself after a live event; no reload needed.
  await adminPage.getByTestId(`approve-${rejection.id}`).click({ timeout: 15000 });
  await expect(adminPage.getByTestId(`rejection-status-${rejection.id}`)).toHaveText('APPROVED · TRIP CANCELLED', { timeout: 10000 });

  // ---- Driver app clears the trip when told (same message the server sends to the driver room).
  await driverPage.evaluate(id => handleTripCancelledByTeam({ orderId: id, reason: 'Approved.' }), tripId);
  expect(await driverPage.evaluate(() => currentTrip)).toBeNull();
  await expect(driverPage.locator('#appToastTitle')).toHaveText('Trip cancelled');

  const wallet = (await call('GET', '/api/customer/wallet', customer)).data.wallet;
  expect(Number(wallet.balance)).toBe(2000);
  expect((await call('POST', '/api/driver/update', driverToken, { driver_id: driver.id, status: 'OFFLINE', ...pickup })).status).toBe(200);
  expect(errors).toEqual([]);
  await adminContext.close();
  await driverContext.close();
});
