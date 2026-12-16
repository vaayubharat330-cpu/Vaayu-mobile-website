// Business web Book: saved places and the map picker, using the person's own saved places.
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

test('business Book: saved places and map picker', async ({ page, request }) => {
  test.setTimeout(90000);
  const suffix = String(Math.floor(10000 + Math.random() * 90000));
  const admin = sign({ id: 'adm_browser_places', name: 'Browser Admin', phone: '9999944447', role: 'ADMIN' });
  const cust = sign({ id: 'usr_cust_primary_test', name: 'Suraj', phone: '9876543210', role: 'CUSTOMER' });
  const call = async (method, url, auth, data) => {
    const res = await request.fetch(url, { method, headers: { Authorization: `Bearer ${auth}` }, data });
    return { status: res.status(), data: await res.json().catch(() => ({})) };
  };
  const reg = await call('POST', '/api/merchant/register', admin, { businessName: `Places Test ${suffix}`, contactName: 'Owner', phone: '98777' + suffix, address: 'Hyderabad' });
  expect(reg.status).toBe(200);
  const saved = await call('POST', '/api/customer/addresses', cust, { label: 'Godown 2', address: 'Madhapur, Hyderabad', lat: 17.4486, lng: 78.3908 });
  expect([200, 201]).toContain(saved.status);

  await useLocalCdn(page.context());
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.addInitScript(([m, c]) => { try { sessionStorage.setItem('vaayu_merchant_token', m); sessionStorage.setItem('vaayu_customer_token', c); } catch (_) {} }, [reg.data.token, cust]);
  await page.goto('/merchant');
  await page.getByTestId('biz-nav-new-booking').click();
  await page.getByTestId('biz-pickup-places').click();
  await expect(page.getByTestId('place-pick-map')).toBeVisible({ timeout: 15000 });
  await expect(page.getByText('Godown 2').first()).toBeVisible({ timeout: 15000 });
  await page.getByText('Godown 2').first().click();
  await expect(page.locator('input.v2-route-input').first()).toHaveValue('Madhapur, Hyderabad');
  // The map picker opens from the drop row.
  await page.getByTestId('biz-drop-places').click();
  await page.getByTestId('place-pick-map').click();
  await expect(page.getByTestId('map-confirm')).toBeVisible({ timeout: 15000 });
  expect(errors).toEqual([]);
});
