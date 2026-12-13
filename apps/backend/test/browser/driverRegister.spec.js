// The web registration page for drivers (the page a WhatsApp link opens): consent, name and address, then the
// photo steps. A photo that fails the check shows the reason and stays on the same step.
const { test, expect } = require('@playwright/test');
const path = require('path');
const fs = require('fs');
const jwt = require('jsonwebtoken');
const dotenv = require('dotenv');

const envFile = path.resolve(__dirname, '..', '..', '.env');
const env = fs.existsSync(envFile) ? dotenv.parse(fs.readFileSync(envFile)) : {};
const secret = env.JWT_SECRET || process.env.JWT_SECRET;
const sign = (user) => jwt.sign({ ...user, city: 'Hyderabad' }, secret, { algorithm: 'HS256', expiresIn: 600 });

test('driver registration page: consent, details, a photo step with a clear reason when the photo is refused', async ({ page, request }) => {
  const suffix = String(Math.floor(10000 + Math.random() * 90000));
  const admin = sign({ id: 'adm_reg_ui', name: 'Browser Admin', phone: '9999922224', role: 'ADMIN' });
  const created = await request.post('/api/admin/drivers/create', { headers: { Authorization: `Bearer ${admin}` }, data: { name: 'Register Page Driver ' + suffix, phone: '91555' + suffix, vehicleId: 'v_2w', city: 'Hyderabad' } });
  expect(created.status()).toBe(201);
  const driver = (await created.json()).driver;
  const token = sign({ id: driver.userId, name: driver.name, phone: driver.phone, role: 'DRIVER' });
  await page.addInitScript(([t, id]) => { sessionStorage.setItem('vaayu_reg_token', t); sessionStorage.setItem('vaayu_reg_id', id); }, [token, driver.userId]);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));

  await page.goto('/register');
  await expect(page.getByRole('heading', { name: 'Before we start' })).toBeVisible();
  await page.selectOption('#lang', 'hi');
  await expect(page.getByRole('heading')).toContainText('शुरू करने');
  await page.selectOption('#lang', 'en');
  await page.click('#agree');

  await expect(page.getByRole('heading', { name: 'About you' })).toBeVisible();
  await page.fill('#f_name', 'Ra');
  await page.fill('#f_addr', '12 MG Road, Ameerpet');
  await page.fill('#f_city', 'Hyderabad');
  await page.fill('#f_pin', '500016');
  await page.click('#save_profile');
  await expect(page.locator('#fb')).toContainText('full name');
  await page.fill('#f_name', 'Ravi Kumar Reddy');
  await page.click('#save_profile');

  await expect(page.getByRole('heading', { name: 'Selfie' })).toBeVisible();
  await expect(page.locator('main')).toContainText('Step 1 / 9');
  await page.setInputFiles('#file', path.resolve(__dirname, '..', 'fixtures', 'kyc', 'aadhaar.png'));
  await expect(page.locator('#fb')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Selfie' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible();

  // What was typed is saved on the server.
  const status = await request.get(`/api/driver/messages?driver_id=${encodeURIComponent(driver.userId)}`, { headers: { Authorization: `Bearer ${token}` } });
  const body = await status.json();
  expect(body.details.fullName).toBe('Ravi Kumar Reddy');
  expect(errors).toEqual([]);
});
