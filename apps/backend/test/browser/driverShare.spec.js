// Driver app share screen: links and QR come from this server; no tunnel address, no outside QR service.
const { test, expect } = require('@playwright/test');
const { useLocalCdn } = require('./localCdn');

test('driver share screen shows this server\'s link and a locally made QR code', async ({ page }) => {
  await useLocalCdn(page.context());
  const outside = [];
  page.on('request', r => { if (/qrserver|trycloudflare/.test(r.url())) outside.push(r.url()); });
  await page.goto('/driver/classic.html');
  await page.evaluate(() => document.getElementById('shareModal').classList.remove('hidden'));
  await page.evaluate(() => (document.getElementById('btnShareApp') || document.getElementById('btnMobileShare')).click());
  const first = page.locator('#shareLinkList input').first();
  await expect(first).toHaveValue(/\/driver\/$/, { timeout: 10000 });
  await expect(page.locator('#shareQrImg')).toBeVisible({ timeout: 10000 });
  expect(await page.locator('#shareQrImg').evaluate(img => img.naturalWidth > 0)).toBe(true);
  await expect(page.locator('#shareModal')).not.toContainText('trycloudflare');
  expect(outside).toEqual([]);
});
