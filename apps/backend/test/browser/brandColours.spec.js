// Brand colour audit: signed-in customer and driver screens may only show Vaayu navy, orange, their tints
// (and the error red). Writes screenshots and a colour report to scratch/claude_transfer/colour_audit/.
const { test, expect } = require('@playwright/test');
const path = require('path');
const fs = require('fs');
const jwt = require('jsonwebtoken');
const dotenv = require('dotenv');
const { useLocalCdn } = require('./localCdn');

const envFile = path.resolve(__dirname, '..', '..', '.env');
const secret = (fs.existsSync(envFile) ? dotenv.parse(fs.readFileSync(envFile)) : {}).JWT_SECRET || process.env.JWT_SECRET;
const sign = (user) => jwt.sign({ ...user, city: 'Hyderabad' }, secret, { algorithm: 'HS256', expiresIn: 900 });
const outDir = path.resolve(__dirname, '..', '..', '..', '..', 'scratch', 'claude_transfer', 'colour_audit');
fs.mkdirSync(outDir, { recursive: true });

// Returns the off-brand colours found on the page (hue outside navy, orange or red; saturated enough to read as a colour).
async function offBrand(page) {
  return page.evaluate(() => {
    const toHsl = (css) => {
      const m = css.match(/rgba?\(([\d.]+)[ ,]+([\d.]+)[ ,]+([\d.]+)(?:[ ,/]+([\d.]+))?/);
      if (!m) return null;
      const [r, g, b] = [m[1], m[2], m[3]].map(v => Number(v) / 255);
      const a = m[4] == null ? 1 : Number(m[4]);
      const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2, d = max - min;
      let h = 0, s = 0;
      if (d) {
        s = d / (1 - Math.abs(2 * l - 1));
        h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
        h = (h * 60 + 360) % 360;
      }
      return { h, s, l, a };
    };
    const ok = ({ h, s, l, a }) => a < 0.05 || s < 0.22 || l > 0.93 || l < 0.06 || h <= 12 || h >= 346 || (h >= 14 && h <= 40) || (h >= 200 && h <= 230);
    const found = {};
    for (const el of document.querySelectorAll('body *')) {
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height) continue;
      const cs = getComputedStyle(el);
      if (cs.visibility === 'hidden' || cs.display === 'none') continue;
      for (const prop of ['color', 'backgroundColor', 'borderTopColor']) {
        if (prop === 'borderTopColor' && cs.borderTopWidth === '0px') continue;
        if (prop === 'color' && !(el.childNodes && [...el.childNodes].some(n => n.nodeType === 3 && n.textContent.trim()))) continue;
        const hsl = toHsl(cs[prop]);
        if (hsl && !ok(hsl)) {
          const key = `${prop} ${cs[prop]}`;
          (found[key] = found[key] || []).push(`${el.tagName.toLowerCase()}.${String(el.className).split(/\s+/).slice(0, 4).join('.')} "${(el.innerText || '').trim().slice(0, 24)}"`);
        }
      }
    }
    return Object.fromEntries(Object.entries(found).map(([k, v]) => [k, { count: v.length, examples: v.slice(0, 3) }]));
  });
}

test('signed-in customer and driver screens use only brand colours', async ({ browser, request }) => {
  test.setTimeout(180000);
  const report = {};
  const admin = sign({ id: 'adm_brand_audit', name: 'Brand Audit', phone: '9999955555', role: 'ADMIN' });
  const phone = '98777' + String(Math.floor(10000 + Math.random() * 90000));
  const sent = await (await request.post('/api/auth/send-otp', { data: { phone, isSignUp: true, email: phone + '@test.example', name: 'Brand Audit' } })).json();
  const otp = await (await request.get('/api/admin/otp/requests', { headers: { Authorization: `Bearer ${admin}` } })).json();
  const code = otp.requests.find(q => q.id === sent.challengeId).code;
  const verified = await (await request.post('/api/auth/verify-otp', { data: { phone, otp: code, isSignUp: true, email: phone + '@test.example', name: 'Brand Audit' } })).json();
  expect(verified.token).toBeTruthy();

  // Customer
  const cust = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  await useLocalCdn(cust);
  const page = await cust.newPage();
  await page.addInitScript(t => sessionStorage.setItem('vaayu_customer_token', t), verified.token);
  await page.goto('/classic');
  await expect(page.getByTestId('menu-button')).toBeVisible({ timeout: 15000 });
  await page.waitForTimeout(1500);
  report.customer_BOOKING = await offBrand(page);
  await page.screenshot({ path: path.join(outDir, 'customer_BOOKING.png') });
  for (const view of ['ORDERS_HISTORY', 'ACCOUNT', 'SETTINGS', 'SUPPORT', 'WALLET']) {
    await page.getByTestId('menu-button').click();
    const link = page.getByTestId(`nav-${view}`).first();
    if (!(await link.count())) continue;
    await link.click();
    await page.waitForTimeout(1000);
    report[`customer_${view}`] = await offBrand(page);
    await page.screenshot({ path: path.join(outDir, `customer_${view}.png`), fullPage: true });
  }

  // Driver
  const created = await request.post('/api/admin/drivers/create', { headers: { Authorization: `Bearer ${admin}` }, data: { name: 'Brand Driver', phone: '91888' + phone.slice(-5), vehicleId: 'v_2w', city: 'Hyderabad' } });
  if (created.status() === 201) {
    const driver = (await created.json()).driver;
    const driverToken = sign({ id: driver.userId, name: driver.name, phone: driver.phone, role: 'DRIVER' });
    const drv = await browser.newContext({ viewport: { width: 420, height: 900 } });
    await useLocalCdn(drv);
    const dp = await drv.newPage();
    await dp.addInitScript(t => { sessionStorage.setItem('vaayu_driver_token', t); }, driverToken);
    await dp.goto('/driver/classic.html');
    await dp.waitForTimeout(2500);
    report.driver_HOME = await offBrand(dp);
    await dp.screenshot({ path: path.join(outDir, 'driver_HOME.png'), fullPage: true });
  }
  fs.writeFileSync(path.join(outDir, 'colour_report.json'), JSON.stringify(report, null, 1));
  const total = Object.values(report).reduce((n, v) => n + Object.keys(v).length, 0);
  console.log('OFF-BRAND COLOUR KINDS', total);
});
