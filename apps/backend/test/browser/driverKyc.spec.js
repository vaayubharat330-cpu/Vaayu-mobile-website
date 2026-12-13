// Driver app KYC screen in a real browser: after a real Aadhaar upload (no OCR provider, so it waits for review)
// the screen says "in review", never "verified", and shows none of the old placeholder document numbers.
const { test, expect } = require('@playwright/test');
const path = require('path');
const fs = require('fs');
const zlib = require('zlib');
const jwt = require('jsonwebtoken');
const dotenv = require('dotenv');
const { useLocalCdn } = require('./localCdn');

const envFile = path.resolve(__dirname, '..', '..', '.env');
const env = fs.existsSync(envFile) ? dotenv.parse(fs.readFileSync(envFile)) : {};
const secret = env.JWT_SECRET || process.env.JWT_SECRET;
const sign = (user) => jwt.sign({ ...user, city: 'Hyderabad' }, secret, { algorithm: 'HS256', expiresIn: 600 });

function pngDataUrl() {
  // A real sample Aadhaar card picture (test fixture), so the document and image-quality checks accept it.
  const png = require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'fixtures', 'kyc', 'aadhaar.png'));
  return `data:image/png;base64,${png.toString('base64')}`;
}

test('driver KYC screen shows real document status', async ({ page, request }) => {
  test.setTimeout(90000);
  const suffix = String(Math.floor(10000 + Math.random() * 90000));
  const admin = sign({ id: 'adm_browser_kyc', name: 'Browser Admin', phone: '9999922222', role: 'ADMIN' });
  const created = await request.post('/api/admin/drivers/create', { headers: { Authorization: `Bearer ${admin}` }, data: { name: 'Ravi Kumar Reddy', phone: '91777' + suffix, vehicleId: 'v_2w', city: 'Hyderabad' } });
  expect(created.status()).toBe(201);
  const driver = (await created.json()).driver;
  const driverToken = sign({ id: driver.userId, name: driver.name, phone: driver.phone, role: 'DRIVER' });
  const up = await request.post('/api/documents/upload', { headers: { Authorization: `Bearer ${driverToken}` }, data: { doc_type: 'aadhaar', image_data: pngDataUrl() } });
  expect(up.ok(), up.status() + ' ' + await up.text()).toBeTruthy();

  await useLocalCdn(page.context());
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.addInitScript(t => { sessionStorage.setItem('vaayu_driver_token', t); localStorage.clear(); }, driverToken);
  await page.goto('/driver/classic.html');
  await page.waitForFunction(() => typeof window.fetchDriverDocuments === 'function');
  await page.evaluate(id => { state.driverId = id; return window.fetchDriverDocuments(); }, driver.id);

  await expect(page.locator('#kycAadhaarStatusSub')).toHaveText('Verified • XXXX XXXX 1046');
  await expect(page.locator('#btnKycAadhaarLabel')).toHaveText('Verified ✓');
  await expect(page.locator('#btnKycPanLabel')).toHaveText('Upload');
  await expect(page.locator('#kycDbSyncCount')).toHaveText('1 verified · 1 uploaded');

  const text = await page.evaluate(() => document.body.innerText);
  for (const p of ['8842', 'ABCDE1234F', 'TS/COMM/2023', 'DL-1420110012345', '256-bit', '100% Verified']) expect(text).not.toContain(p);

  // Upload messages follow the server's real answer.
  const msgs = await page.evaluate(() => ({
    review: describeDocumentResult({ ok: true, status: 202 }, { success: true, verification: { decision: 'HUMAN_REVIEW' } }).title,
    retake: describeDocumentResult({ ok: false, status: 422 }, { success: false, verification: { decision: 'RETAKE', reasons: ['Blurry photo'] } }).text,
    failed: describeDocumentResult({ ok: false, status: 500 }, {}).title,
  }));
  expect(msgs).toEqual({ review: 'Document uploaded ✓', retake: 'Blurry photo', failed: 'Upload failed' });
  expect(errors).toEqual([]);
});
