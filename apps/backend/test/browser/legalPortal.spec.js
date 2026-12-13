// The legal team page in a real browser: a case waiting for the police check is listed, opens with the driver's
// details and consent, a driver is refused, and the page shows server errors plainly.
const { test, expect } = require('@playwright/test');
const path = require('path');
const fs = require('fs');
const jwt = require('jsonwebtoken');
const dotenv = require('dotenv');

const envFile = path.resolve(__dirname, '..', '..', '.env');
const env = fs.existsSync(envFile) ? dotenv.parse(fs.readFileSync(envFile)) : {};
const secret = env.JWT_SECRET || process.env.JWT_SECRET;
const sign = (user) => jwt.sign({ ...user, city: 'Hyderabad' }, secret, { algorithm: 'HS256', expiresIn: 600 });

test('legal team page: list, open a driver, see consent and details, police step is protected', async ({ page, request }) => {
  const suffix = String(Math.floor(10000 + Math.random() * 90000));
  const admin = sign({ id: 'adm_legal_ui', name: 'Browser Admin', phone: '9999922223', role: 'ADMIN' });
  const created = await request.post('/api/admin/drivers/create', { headers: { Authorization: `Bearer ${admin}` }, data: { name: 'Legal Page Driver ' + suffix, phone: '91666' + suffix, vehicleId: 'v_2w', city: 'Hyderabad' } });
  expect(created.status()).toBe(201);
  const driver = (await created.json()).driver;
  const driverToken = sign({ id: driver.userId, name: driver.name, phone: driver.phone, role: 'DRIVER' });
  const auth = { Authorization: `Bearer ${driverToken}` };
  expect((await request.post('/api/documents/consent', { headers: auth, data: { agreed: true, version: 'v1', language: 'te' } })).ok()).toBeTruthy();
  expect((await request.post('/api/documents/personal-details', { headers: auth, data: { date_of_birth: '1992-02-02', emergency_contact: { name: 'Lakshmi', phone: '9000011111' } } })).ok()).toBeTruthy();

  const legalToken = sign({ id: 'legal_ui', name: 'Legal Reviewer', username: 'legal', role: 'LEGAL' });
  await page.addInitScript(([t]) => { sessionStorage.setItem('vaayu_legal_token', t); sessionStorage.setItem('vaayu_legal_user', JSON.stringify({ name: 'Legal Reviewer', role: 'LEGAL' })); }, [legalToken]);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text()); });

  await page.goto('/legal');
  await expect(page.locator('.bar')).toContainText('Legal team');
  await expect(page.locator('#who')).toContainText('Legal Reviewer');
  const row = page.locator('tr.row', { hasText: 'Legal Page Driver ' + suffix });
  await expect(row).toBeVisible();
  await expect(row).toContainText('Applied');
  await row.click();

  await expect(page.locator('h2', { hasText: 'Legal Page Driver ' + suffix })).toBeVisible();
  await expect(page.locator('.kv').first()).toContainText('1992-02-02');
  await expect(page.locator('.kv').first()).toContainText('Lakshmi');
  await expect(page.locator('.kv').first()).toContainText('te');
  // Not yet at the police step: no "mark as sent" form, and no access button.
  await expect(page.getByRole('button', { name: 'Mark as sent' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /make active/i })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /Download verification package/ })).toBeVisible();

  // The server also refuses it.
  const refused = await request.post(`/api/legal/cases/${encodeURIComponent(driver.id)}/police/submit`, { headers: { Authorization: `Bearer ${legalToken}` }, data: { reference: 'PV-9' } });
  expect(refused.status()).toBe(409);

  // A signed-out visitor sees the sign-in form, not data.
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page.getByRole('button', { name: 'Sign in' })).toBeVisible();
  await expect(page.locator('tr.row')).toHaveCount(0);
  expect(errors).toEqual([]);
});
