// Driver website: the "Your application" card shows where the driver stands and takes them to the registration page
// already signed in; a driver still waiting for access is told why when going online.
const { test, expect } = require('@playwright/test');
const path = require('path');
const fs = require('fs');
const jwt = require('jsonwebtoken');
const dotenv = require('dotenv');
const { useLocalCdn } = require('./localCdn');

const envFile = path.resolve(__dirname, '..', '..', '.env');
const env = fs.existsSync(envFile) ? dotenv.parse(fs.readFileSync(envFile)) : {};
const secret = env.JWT_SECRET || process.env.JWT_SECRET;
const sign = (user) => jwt.sign({ ...user, city: 'Hyderabad' }, secret, { algorithm: 'HS256', expiresIn: 900 });

test('driver website: application card and the reason shown while access is pending', async ({ page, request, context }) => {
  test.setTimeout(90000);
  await useLocalCdn(context);
  const suffix = String(Math.floor(10000 + Math.random() * 90000));
  const admin = sign({ id: 'adm_web_app', name: 'Browser Admin', phone: '9999922299', role: 'ADMIN' });
  const created = await request.post('/api/admin/drivers/create', { headers: { Authorization: `Bearer ${admin}` }, data: { name: 'Web Application Driver ' + suffix, phone: '91777' + suffix, vehicleId: 'v_2w', city: 'Hyderabad' } });
  expect(created.status()).toBe(201);
  const d = (await created.json()).driver;
  const token = sign({ id: d.userId, name: d.name, phone: d.phone, role: 'DRIVER' });
  const auth = { Authorization: `Bearer ${token}` };
  expect((await request.post('/api/documents/consent', { headers: auth, data: { agreed: true, version: 'v1', language: 'en' } })).ok()).toBeTruthy();

  // The server says why going online is refused.
  const refused = await request.post('/api/driver/update', { headers: auth, data: { driver_id: d.userId, status: 'ONLINE' } });
  expect(refused.status()).toBe(403);
  expect(await refused.text()).toContain('still being checked');

  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.addInitScript(([t]) => { sessionStorage.setItem('vaayu_driver_token', t); }, [token]);
  await page.goto('/driver/');
  await page.waitForFunction(() => typeof window.loadApplicationCard === 'function');
  await page.evaluate(() => window.loadApplicationCard());
  await expect(page.locator('#applicationStage')).toContainText('Started', { timeout: 15000 });
  await expect(page.locator('#applicationCard')).not.toHaveClass(/hidden/);
  // Continue goes to the registration page, already signed in.
  await page.evaluate(() => document.getElementById('applicationContinue').click());
  await expect(page).toHaveURL(/\/register/);
  await expect(page.getByRole('heading', { name: /About you|Selfie|Step|Before we start/ }).first()).toBeVisible({ timeout: 15000 });
  expect(errors).toEqual([]);
});
