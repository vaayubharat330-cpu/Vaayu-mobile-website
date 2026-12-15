// The new driver website (/driver/): sign-in page, every signed-in screen on a wide and a narrow screen,
// no script errors, no sideways scrolling, language switch, and going online. Screenshots go to
// scratch/claude_transfer/driver_web/ so the design can be looked at.
const { test, expect } = require('@playwright/test');
const path = require('path');
const fs = require('fs');
const jwt = require('jsonwebtoken');
const dotenv = require('dotenv');
const { useLocalCdn } = require('./localCdn');

const envFile = path.resolve(__dirname, '..', '..', '.env');
const secret = (fs.existsSync(envFile) ? dotenv.parse(fs.readFileSync(envFile)) : {}).JWT_SECRET || process.env.JWT_SECRET;
const sign = (user) => jwt.sign({ ...user, city: 'Hyderabad' }, secret, { algorithm: 'HS256', expiresIn: 900 });
const outDir = path.resolve(__dirname, '..', '..', '..', '..', 'scratch', 'claude_transfer', 'driver_web');
fs.mkdirSync(outDir, { recursive: true });
const GEO = { latitude: 17.4435, longitude: 78.3772 };
const ROUTES = ['duty', 'trips', 'earnings', 'records/history', 'account', 'incentives', 'refer', 'videos', 'help', 'documents', 'vehicle', 'fleet'];

async function noSideScroll(page) {
  return page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
}

test('sign-in page: full width, language switch, apply link', async ({ browser }) => {
  for (const [name, vp] of [['wide', { width: 1440, height: 900 }], ['phone', { width: 390, height: 844 }]]) {
    const ctx = await browser.newContext({ viewport: vp });
    await useLocalCdn(ctx);
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    await page.goto('/driver/');
    await expect(page.locator('#lphone')).toBeVisible();
    expect(await noSideScroll(page)).toBeLessThanOrEqual(1);
    await page.screenshot({ path: path.join(outDir, `login_${name}.png`) });
    await page.locator('.formside [data-lang="hi"]').click();
    await expect(page.locator('#lsend')).toHaveText('कोड भेजें');
    await page.screenshot({ path: path.join(outDir, `login_${name}_hi.png`) });
    await page.locator('.formside [data-lang="en"]').click();
    await page.locator('#lapply').click();
    await expect(page.locator('#apply-next')).toBeVisible();
    await page.screenshot({ path: path.join(outDir, `apply_${name}.png`) });
    expect(errors).toEqual([]);
    await ctx.close();
  }
});

test('signed-in screens render without errors and without sideways scrolling', async ({ browser, request }) => {
  test.setTimeout(180000);
  const admin = sign({ id: 'adm_driver_web', name: 'Driver Web', phone: '9999955556', role: 'ADMIN' });
  const phone = '91777' + String(Math.floor(10000 + Math.random() * 90000));
  const created = await request.post('/api/admin/drivers/create', { headers: { Authorization: `Bearer ${admin}` }, data: { name: 'Web Driver', phone, vehicleId: 'v_3w', city: 'Hyderabad' } });
  expect(created.status()).toBe(201);
  const driver = (await created.json()).driver;
  await request.post('/api/admin/drivers/update-kyc', { headers: { Authorization: `Bearer ${admin}` }, data: { driverId: driver.id, kycStatus: 'APPROVED' } });
  const token = sign({ id: driver.userId, name: driver.name, phone: driver.phone, role: 'DRIVER' });

  for (const [name, vp] of [['wide', { width: 1440, height: 900 }], ['phone', { width: 390, height: 844 }]]) {
    const ctx = await browser.newContext({ viewport: vp, geolocation: GEO, permissions: ['geolocation'] });
    await useLocalCdn(ctx);
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    await page.addInitScript((t) => sessionStorage.setItem('vaayu_driver_token', t), token);
    await page.goto('/driver/#/duty');
    await expect(page.locator('#duty-toggle')).toBeVisible({ timeout: 15000 });
    for (const r of ROUTES) {
      await page.goto('/driver/#/' + r);
      await page.waitForTimeout(900);
      await expect(page.locator('#page')).not.toContainText('Loading…', { timeout: 10000 });
      expect(await noSideScroll(page), `${r} scrolls sideways on ${name}`).toBeLessThanOrEqual(1);
      await page.screenshot({ path: path.join(outDir, `${r.replace('/', '_')}_${name}.png`), fullPage: true });
    }
    expect(errors).toEqual([]);
    await ctx.close();
  }
});

test('going online and offline from the duty screen', async ({ browser, request }) => {
  const admin = sign({ id: 'adm_driver_web2', name: 'Driver Web', phone: '9999955557', role: 'ADMIN' });
  const phone = '91666' + String(Math.floor(10000 + Math.random() * 90000));
  const created = await request.post('/api/admin/drivers/create', { headers: { Authorization: `Bearer ${admin}` }, data: { name: 'Duty Driver', phone, vehicleId: 'v_3w', city: 'Hyderabad' } });
  const driver = (await created.json()).driver;
  await request.post('/api/admin/drivers/update-kyc', { headers: { Authorization: `Bearer ${admin}` }, data: { driverId: driver.id, kycStatus: 'APPROVED' } });
  const token = sign({ id: driver.userId, name: driver.name, phone: driver.phone, role: 'DRIVER' });
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, geolocation: GEO, permissions: ['geolocation'] });
  await useLocalCdn(ctx);
  const page = await ctx.newPage();
  await page.addInitScript((t) => sessionStorage.setItem('vaayu_driver_token', t), token);
  await page.goto('/driver/#/duty');
  await page.locator('#duty-toggle').click();
  await expect(page.locator('#duty-toggle')).toHaveText(/GO OFFLINE/, { timeout: 10000 });
  await expect(page.locator('#chiptext')).toHaveText('Online');
  await page.screenshot({ path: path.join(outDir, 'duty_online_wide.png') });
  await page.locator('#duty-toggle').click();
  await expect(page.locator('#duty-toggle')).toHaveText(/GO ONLINE/, { timeout: 10000 });
  await ctx.close();
});
