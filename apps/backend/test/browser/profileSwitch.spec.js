// One customer app for personal and business use, in a real browser: a signed-in customer registers a business
// on the same number without a second OTP, lands in the business screens, and switches back to personal.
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

test('personal ↔ business switch in the customer app', async ({ page, request }) => {
  test.setTimeout(90000);
  const suffix = String(Math.floor(10000 + Math.random() * 90000));
  const admin = sign({ id: 'adm_browser_profiles', name: 'Browser Admin', phone: '9999944445', role: 'ADMIN' });
  const call = async (method, url, auth, data) => {
    const res = await request.fetch(url, { method, headers: auth ? { Authorization: `Bearer ${auth}` } : {}, data });
    return { status: res.status(), data: await res.json().catch(() => ({})) };
  };
  const phone = '98777' + suffix;
  const sent = (await call('POST', '/api/auth/send-otp', null, { phone, isSignUp: true, email: phone + '@test.example', name: 'Meena Shah' })).data;
  const code = (await call('GET', '/api/admin/otp/requests', admin)).data.requests.find(q => q.id === sent.challengeId).code;
  const customer = (await call('POST', '/api/auth/verify-otp', null, { phone, otp: code, isSignUp: true, email: phone + '@test.example', name: 'Meena Shah' })).data.token;

  await useLocalCdn(page.context());
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.addInitScript(t => { if (!sessionStorage.getItem('vaayu_customer_token')) sessionStorage.setItem('vaayu_customer_token', t); }, customer);
  await page.goto('/classic');
  await page.getByTestId('menu-button').click();
  await expect(page.getByTestId('profile-business-hint')).toContainText('Register it on this same number');

  // No business yet → registration form, prefilled from the signed-in account, no OTP.
  await page.getByTestId('profile-business').click();
  await expect(page.getByTestId('business-register-form')).toBeVisible({ timeout: 15000 });
  await expect(page.getByTestId('business-register-form')).toContainText(`+91 ${phone}`);
  await page.getByTestId('business-register-name').fill(`Meena Textiles ${suffix}`);
  await page.getByTestId('business-register-submit').click();
  await expect(page.getByTestId('business-profile-switch')).toBeVisible({ timeout: 15000 });
  await expect(page.getByText(`Meena Textiles ${suffix}`).first()).toBeVisible();

  // Back to personal: same account, and the menu now names the business.
  await page.getByTestId('switch-to-personal').click();
  // The business page now returns to the new customer site; this check reads the classic page's profile menu.
  await expect(page.getByTestId('mode-switch')).toBeVisible({ timeout: 15000 });
  await page.goto('/classic');
  await expect(page.getByTestId('menu-button')).toBeVisible({ timeout: 15000 });
  await page.getByTestId('menu-button').click();
  await expect(page.getByTestId('profile-business-hint')).toContainText(`Meena Textiles ${suffix}`);

  // And to business again: opens directly, no registration.
  await page.getByTestId('profile-business').click();
  await expect(page.getByTestId('business-profile-switch')).toBeVisible({ timeout: 15000 });
  await expect(page.getByTestId('business-register-form')).toHaveCount(0);

  // Business screens without any session send you to the one sign-in.
  const fresh = await page.context().newPage();
  await fresh.goto('/merchant-classic');
  await expect(fresh).toHaveURL(/\/\?profile=business$/, { timeout: 15000 });
  expect(errors).toEqual([]);
});
