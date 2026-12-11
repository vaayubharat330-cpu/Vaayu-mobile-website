// Driver sign-up in a real browser with no camera: each photo is picked from the gallery (never made up), the
// application is filed after the phone is verified, and the admin sees the four photos before deciding.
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
// A real 1x1 JPEG.
const JPEG = Buffer.from('/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=', 'base64');

test('driver signs up with real photos and the admin sees them', async ({ browser, request }) => {
  test.skip(!superAdmin, 'No admin account configured in VAAYU_ADMIN_USERS_JSON');
  test.setTimeout(120000);
  const suffix = String(Math.floor(10000 + Math.random() * 90000));
  const phone = '97666' + suffix;
  const admin = sign({ id: 'adm_browser_regphotos', name: 'Browser Admin', phone: '9999944448', role: 'ADMIN' });
  const errors = [];

  const context = await browser.newContext();
  const page = await context.newPage();
  page.on('pageerror', e => errors.push(`driver: ${e.message}`));
  await page.goto('/driver/classic.html');
  await page.locator('#btnOpenDriverRegister').waitFor({ state: 'attached' });
  await page.evaluate(() => openAuthBottomSheet());
  await page.locator('#btnOpenDriverRegister').click();
  await page.locator('#regName').fill('Ravi Kumar');
  await page.locator('#regPhone').fill(phone);
  await expect(page.locator('#regVehicle option')).not.toHaveCount(0);
  await page.locator('#regVehicle').selectOption({ index: 1 });
  await page.locator('#regLicense').fill(`TS0920${suffix}`);
  await page.locator('#btnRegContinue').click();
  await page.locator('#regVehicleNumber').fill(`TS09EA${suffix.slice(0, 4)}`);
  await page.locator('#btnRegContinueToPhotos').click();

  // Skipping the photos is not allowed any more.
  await page.locator('#btnRegProceedToVerify').click();
  await expect(page.locator('#regCapturesError')).toContainText('Add these photos first');

  for (const button of ['#btnCaptureLicense', '#btnCaptureRc', '#btnCaptureVehicle', '#btnCaptureSelfie']) {
    await page.locator(button).click();
    const chooser = page.waitForEvent('filechooser');
    await page.locator('#btnCameraShutter').click();
    await (await chooser).setFiles({ name: 'doc.jpg', mimeType: 'image/jpeg', buffer: JPEG });
    await expect(page.locator('#documentCameraScanModal')).toBeHidden();
  }
  await expect(page.locator('#badgeDocSelfie')).toContainText('Captured');

  await page.locator('#btnRegProceedToVerify').click();
  await expect(page.locator('#regOtpCode')).toBeVisible();
  const challenge = (await (await request.get('/api/admin/otp/requests', { headers: { Authorization: `Bearer ${admin}` } })).json())
    .requests.find(q => q.maskedPhone === `******${phone.slice(-4)}` && q.status === 'PENDING');
  await page.locator('#regOtpCode').fill(challenge.code);
  await page.locator('#btnRegVerify').click();
  await expect(page.locator('#regSuccessAppId')).toContainText('drv_app_', { timeout: 15000 });

  // Admin: the application shows all four photos.
  const adminPage = await context.newPage();
  await useLocalCdn(context);
  adminPage.on('pageerror', e => errors.push(`admin: ${e.message}`));
  await adminPage.goto('/admin.html');
  await adminPage.locator('input[type="email"]').fill(superAdmin.username);
  await adminPage.locator('input[type="password"]').fill(superAdmin.password);
  await adminPage.locator('form button[type="submit"]').click();
  await adminPage.getByText('Drivers & Applications').first().click({ timeout: 15000 });
  const appId = (await page.locator('#regSuccessAppId').innerText()).match(/drv_app_[\w]+/)[0];
  const photos = adminPage.getByTestId(`application-photos-${appId}`);
  for (const key of ['license_front', 'rc_front', 'vehicle_photo', 'driver_selfie']) {
    await expect(photos.getByTestId(`application-photo-${key}`)).toBeVisible({ timeout: 15000 });
  }
  expect(errors).toEqual([]);
  await context.close();
});
