// Business web portal: wallet, own vehicles and GST files, in a real browser.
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

test('wallet, own vehicles and GST files on the business web portal', async ({ page, request }) => {
  test.setTimeout(90000);
  const suffix = String(Math.floor(10000 + Math.random() * 90000));
  const admin = sign({ id: 'adm_browser_money', name: 'Browser Admin', phone: '9999944446', role: 'ADMIN' });
  const api = async (method, url, auth, data) => {
    const res = await request.fetch(url, { method, headers: auth ? { Authorization: `Bearer ${auth}` } : {}, data });
    return { status: res.status(), data: await res.json().catch(() => ({})) };
  };
  const reg = await api('POST', '/api/merchant/register', admin, { businessName: `Money Test ${suffix}`, contactName: 'Owner', phone: '98666' + suffix, address: 'Hyderabad', gstin: '36ABCDE1234F1Z5' });
  expect(reg.status).toBe(200);
  const token = reg.data.token;

  await useLocalCdn(page.context());
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.addInitScript((t) => { try { sessionStorage.setItem('vaayu_merchant_token', t); } catch (_) {} }, token);
  await page.goto('/merchant');
  // Home: wallet first, honest numbers (a new business has no performance data and no made-up figures).
  await expect(page.getByTestId('biz-home-balance')).toHaveText('₹0', { timeout: 20000 });
  await expect(page.getByTestId('biz-home-fleet')).toContainText('Own a vehicle?');
  await expect(page.getByTestId('biz-performance-none')).toBeVisible();
  await expect(page.locator('body')).not.toContainText('GOLD SLA');
  await expect(page.locator('body')).not.toContainText('98.4');
  await page.getByTestId('biz-home-add-money').click();
  await expect(page.getByTestId('biz-money')).toBeVisible({ timeout: 20000 });
  await expect(page.getByTestId('biz-wallet-balance')).toHaveText('₹0');

  await page.getByTestId('biz-add-1000').click();
  await expect(page.getByTestId('biz-wallet-balance')).toHaveText('₹1,000');

  await page.getByTestId('biz-nav-fleet').click();
  await page.getByTestId('biz-veh-plate').fill(`TS09ZZ${suffix.slice(0, 4)}`);
  await page.getByTestId('biz-veh-driver-name').fill('Named Driver');
  await page.getByTestId('biz-veh-driver-phone').fill('97444' + suffix);
  await page.getByTestId('biz-veh-add').click();
  const card = page.locator('[data-testid^="biz-vehicle-"]').first();
  await expect(card).toContainText('Being checked');
  await expect(card).toContainText('Driver can sign in');
  const vehicleId = (await card.getAttribute('data-testid')).replace('biz-vehicle-', '');

  const listed = await api('GET', '/api/admin/merchant-vehicles', admin);
  expect(listed.status).toBe(200);
  const row = listed.data.vehicles.find((v) => v.id === vehicleId);
  expect(row.businessName).toContain('Money Test');
  expect(row.status).toBe('PENDING_CHECK');
  expect((await api('GET', '/api/admin/merchant-vehicles', token)).status, 'a business cannot list all vehicles').toBeGreaterThanOrEqual(400);
  const review = await api('POST', '/api/admin/merchant-vehicles/review', admin, { vehicleId, decision: 'ACTIVE' });
  expect(review.status).toBe(200);
  await page.getByTestId('biz-nav-dashboard').click();
  await page.getByTestId('biz-home-manage').click();
  await expect(page.getByTestId(`biz-vehicle-${vehicleId}`)).toContainText('Free for Vaayu orders');
  await page.getByTestId(`biz-vehicle-${vehicleId}`).getByRole('checkbox').click();
  await expect(page.getByTestId(`biz-vehicle-${vehicleId}`)).toContainText('Kept for your own work');
  // Plan my own job: Vaayu will not send orders that clash with it.
  await page.getByTestId(`biz-plan-${vehicleId}`).click();
  const day = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
  await page.getByTestId('biz-plan-start').fill(`${day}T09:00`);
  await page.getByTestId('biz-plan-end').fill(`${day}T11:00`);
  await page.getByTestId('biz-plan-save').click();
  await expect(page.getByTestId('biz-fleet-msg')).toContainText('Job added');
  await expect(page.getByTestId(`biz-vehicle-${vehicleId}`)).toContainText('My job');
  await page.getByTestId('biz-nav-money').click();

  await expect(page.getByTestId('biz-gst-summary')).toContainText('Delivered orders0');
  expect(errors).toEqual([]);
});

test('business portal can be read in Telugu and Hindi', async ({ page, request }) => {
  const suffix = String(Math.floor(10000 + Math.random() * 90000));
  const admin = jwt.sign({ id: 'adm_browser_lang', name: 'Browser Admin', phone: '9999944448', role: 'ADMIN', city: 'Hyderabad' }, secret, { algorithm: 'HS256', expiresIn: 600 });
  const res = await request.fetch('/api/merchant/register', { method: 'POST', headers: { Authorization: `Bearer ${admin}` }, data: { businessName: `Lang Test ${suffix}`, contactName: 'Owner', phone: '98777' + suffix, address: 'Hyderabad', gstin: '36ABCDE1234F1Z5' } });
  const token = (await res.json()).token;
  await useLocalCdn(page.context());
  await page.addInitScript((t) => { try { sessionStorage.setItem('vaayu_merchant_token', t); } catch (_) {} }, token);
  await page.goto('/merchant');
  await expect(page.getByTestId('biz-home-balance')).toBeVisible({ timeout: 20000 });
  await page.getByTestId('biz-nav-fleet').click();
  await page.getByTestId('top-lang-te').click();
  await expect(page.getByTestId('biz-fleet')).toContainText('మీ ఫ్లీట్');
  await page.getByTestId('top-lang-hi').click();
  await expect(page.getByTestId('biz-fleet')).toContainText('आपका फ़्लीट');
  await page.getByTestId('top-lang-en').click();
  await expect(page.getByTestId('biz-fleet')).toContainText('Your fleet');
});
