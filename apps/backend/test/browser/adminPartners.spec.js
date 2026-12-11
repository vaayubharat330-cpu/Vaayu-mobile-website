// Admin "Businesses & Fleets" in a real browser: reject a new business with a reason (the owner's customer app shows
// it), and link a driver to a new fleet, remove them again, then approve the fleet.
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

test('admin reviews businesses and fleets', async ({ browser, request }) => {
  test.skip(!superAdmin, 'No admin account configured in VAAYU_ADMIN_USERS_JSON');
  test.setTimeout(120000);
  const suffix = String(Math.floor(10000 + Math.random() * 90000));
  const admin = sign({ id: 'adm_browser_partners', name: 'Browser Admin', phone: '9999944447', role: 'ADMIN' });
  const call = async (method, url, auth, data) => {
    const res = await request.fetch(url, { method, headers: auth ? { Authorization: `Bearer ${auth}` } : {}, data });
    return { status: res.status(), data: await res.json().catch(() => ({})) };
  };

  // A customer with a new business, and a driver with a new fleet.
  const phone = '98666' + suffix;
  const sent = (await call('POST', '/api/auth/send-otp', null, { phone, isSignUp: true, email: phone + '@test.example', name: 'Kiran' })).data;
  const code = (await call('GET', '/api/admin/otp/requests', admin)).data.requests.find(q => q.id === sent.challengeId).code;
  const customer = (await call('POST', '/api/auth/verify-otp', null, { phone, otp: code, isSignUp: true, email: phone + '@test.example', name: 'Kiran' })).data.token;
  const merchantId = (await call('POST', '/api/merchant/register', customer, { businessName: `Kiran Sweets ${suffix}`, contactName: 'Kiran', phone: `+91 ${phone}` })).data.merchant.id;

  const owner = (await call('POST', '/api/admin/drivers/create', admin, { name: `Fleet Owner ${suffix}`, phone: '91222' + suffix, vehicleId: 'v_3w', city: 'Hyderabad' })).data.driver;
  const fleet = (await call('POST', '/api/auth/register-fleet', sign({ id: owner.userId, name: owner.name, phone: owner.phone, role: 'DRIVER' }), { companyName: `Kiran Fleet ${suffix}`, fleetSize: 2 })).data.fleetOwner;
  const hire = (await call('POST', '/api/admin/drivers/create', admin, { name: `Hired Driver ${suffix}`, phone: '91333' + suffix, vehicleId: 'v_3w', city: 'Hyderabad' })).data.driver;

  const errors = [];
  const context = await browser.newContext();
  await useLocalCdn(context);
  const page = await context.newPage();
  page.on('pageerror', e => errors.push(`admin: ${e.message}`));
  page.on('dialog', d => d.accept());
  await page.goto('/admin.html');
  await page.locator('input[type="email"]').fill(superAdmin.username);
  await page.locator('input[type="password"]').fill(superAdmin.password);
  await page.locator('form button[type="submit"]').click();
  await page.getByText('Businesses & Fleets').first().click({ timeout: 15000 });

  // Business: reject with a reason.
  const card = page.getByTestId(`business-${merchantId}`);
  await expect(card).toContainText(`Kiran Sweets ${suffix}`);
  await expect(card).toContainText('In review');
  await page.getByTestId(`business-note-${merchantId}`).fill('Shop address could not be confirmed');
  await page.getByTestId(`business-reject-${merchantId}`).click();
  await expect(card).toHaveCount(0); // leaves the "In review" list
  await page.getByTestId('partner-filter-REJECTED').click();
  await expect(page.getByTestId(`business-${merchantId}`)).toContainText('Shop address could not be confirmed');

  // Fleet: link a driver with a plate, remove them, approve.
  await page.getByTestId('partner-filter-PENDING_REVIEW').click();
  const fleetCard = page.getByTestId(`fleet-${fleet.id}`);
  await expect(fleetCard).toContainText(`Kiran Fleet ${suffix}`);
  await page.getByTestId(`fleet-link-driver-${fleet.id}`).selectOption(hire.id);
  await page.getByTestId(`fleet-link-plate-${fleet.id}`).fill(`ts09ka${suffix.slice(0, 4)}`);
  await page.getByTestId(`fleet-link-${fleet.id}`).click();
  await expect(page.getByTestId(`fleet-driver-${hire.id}`)).toContainText(`TS09KA${suffix.slice(0, 4)}`);
  await page.getByTestId(`fleet-unlink-${hire.id}`).click();
  await expect(page.getByTestId(`fleet-driver-${hire.id}`)).toHaveCount(0);
  await page.getByTestId(`fleet-approve-${fleet.id}`).click();
  await page.getByTestId('partner-filter-VERIFIED').click();
  await expect(page.getByTestId(`fleet-${fleet.id}`)).toContainText('Approved');

  // The business owner's customer app shows the reason.
  const custContext = await browser.newContext();
  await useLocalCdn(custContext);
  const cust = await custContext.newPage();
  cust.on('pageerror', e => errors.push(`customer: ${e.message}`));
  await cust.addInitScript(t => sessionStorage.setItem('vaayu_customer_token', t), customer);
  await cust.goto('/classic');
  await cust.getByTestId('menu-button').click();
  await expect(cust.getByTestId('profile-business-hint')).toContainText('Business not approved: Shop address could not be confirmed');
  await cust.getByTestId('profile-business').click();
  await expect(cust.getByTestId('profile-switch-error')).toContainText('Shop address could not be confirmed');
  await context.close();
  await custContext.close();
  expect(errors).toEqual([]);
});
