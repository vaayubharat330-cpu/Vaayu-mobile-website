// "Request a call back" in a real browser: the customer taps it, and a signed-in admin sees it pop up live
// and finds it in Customer Support with a CALL BACK tag. A driver SOS shows up the same way.
// Needs an admin account in VAAYU_ADMIN_USERS_JSON (username, password, role) and the OTP console.
const { test, expect } = require('@playwright/test');
const path = require('path');
const fs = require('fs');
const jwt = require('jsonwebtoken');
const dotenv = require('dotenv');
const { useLocalCdn } = require('./localCdn');

const envFile = path.resolve(__dirname, '..', '..', '.env');
const env = fs.existsSync(envFile) ? dotenv.parse(fs.readFileSync(envFile)) : {};
const secret = env.JWT_SECRET || process.env.JWT_SECRET;
const adminAccounts = (() => { try { return JSON.parse(process.env.VAAYU_ADMIN_USERS_JSON || env.VAAYU_ADMIN_USERS_JSON || '[]'); } catch (_) { return []; } })();
const superAdmin = adminAccounts.find(a => a.role === 'SUPER_ADMIN') || adminAccounts[0];
const apiAdmin = () => jwt.sign({ id: 'adm_browser_cb', name: 'Browser Admin', phone: '9999922222', role: 'ADMIN', city: 'Hyderabad' }, secret, { algorithm: 'HS256', expiresIn: 600 });

async function signUpCustomer(request, phone, name) {
  const sent = await (await request.post('/api/auth/send-otp', { data: { phone, isSignUp: true, email: phone + '@test.example', name } })).json();
  expect(sent.success, JSON.stringify(sent)).toBe(true);
  const otp = await (await request.get('/api/admin/otp/requests', { headers: { Authorization: `Bearer ${apiAdmin()}` } })).json();
  const code = otp.requests.find(q => q.id === sent.challengeId).code;
  const verified = await (await request.post('/api/auth/verify-otp', { data: { phone, otp: code, isSignUp: true, email: phone + '@test.example', name } })).json();
  expect(verified.token).toBeTruthy();
  return verified;
}

test('call-back request and driver SOS reach the admin panel live', async ({ browser, request }) => {
  test.skip(!superAdmin, 'No admin account configured in VAAYU_ADMIN_USERS_JSON');
  test.setTimeout(120000);
  const suffix = String(Math.floor(10000 + Math.random() * 90000));
  const errors = [];

  // ---- Admin signs in through the real login form and opens Customer Support.
  const adminContext = await browser.newContext();
  await useLocalCdn(adminContext);
  const adminPage = await adminContext.newPage();
  adminPage.on('pageerror', e => errors.push(`admin: ${e.message}`));
  await adminPage.goto('/admin.html');
  await adminPage.locator('input[type="email"]').fill(superAdmin.username);
  await adminPage.locator('input[type="password"]').fill(superAdmin.password);
  await adminPage.locator('form button[type="submit"]').click();
  await expect(adminPage.getByText('Customer Support').first()).toBeVisible({ timeout: 15000 });
  await adminPage.getByText('Customer Support').first().click();
  await adminPage.waitForTimeout(1500); // websocket joins its rooms

  // ---- Customer asks for a call back from Support. No phone number is shown anywhere.
  const { token, user } = await signUpCustomer(request, '98444' + suffix, 'Callback Browser');
  const customerContext = await browser.newContext();
  await useLocalCdn(customerContext);
  const customerPage = await customerContext.newPage();
  customerPage.on('pageerror', e => errors.push(`customer: ${e.message}`));
  await customerPage.addInitScript(t => sessionStorage.setItem('vaayu_customer_token', t), token);
  await customerPage.goto('/classic');
  await expect(customerPage.getByTestId('menu-button')).toBeVisible({ timeout: 15000 });
  await customerPage.getByTestId('menu-button').click();
  await customerPage.getByTestId('nav-SUPPORT').first().click();
  await expect(customerPage.locator('body')).not.toContainText('1800');
  await expect(customerPage.locator('body')).not.toContainText(/insur/i);
  await customerPage.getByTestId('request-callback').click();
  await expect(customerPage.getByTestId('callback-msg')).toContainText('Our team will call you');
  await customerPage.getByTestId('request-callback').click();
  await expect(customerPage.getByTestId('callback-msg')).toContainText('already asked');

  // ---- The admin sees it pop up without reloading, and in the ticket list with the CALL BACK tag.
  const notices = adminPage.getByTestId('live-notices');
  await expect(notices).toContainText('Call back', { timeout: 10000 });
  await expect(notices).toContainText(user.phone);
  await expect(adminPage.getByText('📞 CALL BACK').first()).toBeVisible({ timeout: 10000 });

  // ---- A driver SOS pops up too, and the operator marks it handled.
  const created = await (await request.post('/api/admin/drivers/create', { headers: { Authorization: `Bearer ${apiAdmin()}` }, data: { name: 'SOS Browser Driver', phone: '91666' + suffix, vehicleId: 'v_2w', vehicleNumber: 'TS09SB' + suffix.slice(0, 4), city: 'Hyderabad' } })).json();
  const driver = created.driver;
  const driverToken = jwt.sign({ id: driver.userId, name: driver.name, phone: driver.phone, role: 'DRIVER', city: 'Hyderabad' }, secret, { algorithm: 'HS256', expiresIn: 600 });
  const sos = await (await request.post('/api/safety/sos-trigger', { headers: { Authorization: `Bearer ${driverToken}` }, data: { lat: 17.4, lng: 78.45 } })).json();
  expect(sos.success, JSON.stringify(sos)).toBe(true);
  await expect(notices).toContainText('SOS from driver SOS Browser Driver', { timeout: 10000 });
  await expect(adminPage.getByTestId('sos-alerts')).toContainText('SOS Browser Driver', { timeout: 10000 });
  adminPage.once('dialog', d => d.accept('Called the driver'));
  await adminPage.getByTestId('sos-alerts').locator('div', { hasText: 'SOS Browser Driver' }).getByRole('button', { name: 'Mark handled' }).last().click();
  await expect(adminPage.getByTestId('sos-alerts').getByText('SOS Browser Driver')).toHaveCount(0, { timeout: 10000 });

  expect(errors).toEqual([]);
  await adminContext.close();
  await customerContext.close();
});
