// One driver app for driving and owning a fleet, in a real browser.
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
const admin = sign({ id: 'adm_browser_fleet', name: 'Browser Admin', phone: '9999944446', role: 'ADMIN' });

// The OTP console lists codes by app with the phone masked to its last 4 digits.
async function latestCode(request, app, phone) {
  for (let i = 0; i < 20; i++) {
    const list = (await (await request.get('/api/admin/otp/requests', { headers: { Authorization: `Bearer ${admin}` } })).json()).requests || [];
    const hit = list.find(r => r.app === app && r.status === 'PENDING' && String(r.maskedPhone || '').endsWith(phone.slice(-4)));
    if (hit) return String(hit.code);
    await new Promise(r => setTimeout(r, 250));
  }
  throw new Error(`no ${app} OTP for ${phone}`);
}

async function signInThroughDriverApp(page, request, phone) {
  await page.locator('#btnStartDrivingHero').click();
  await page.locator('#modalLoginPhoneInput').fill(phone);
  await page.locator('#btnProceedToOtp').click();
  const code = await latestCode(request, 'DRIVER', phone);
  const boxes = page.locator('.login-otp-box');
  await expect(boxes.first()).toBeVisible({ timeout: 15000 });
  for (let i = 0; i < code.length; i++) await boxes.nth(i).fill(code[i]);
  await page.locator('#btnVerifyLogin').click();
}

test('a driver registers a fleet and switches Drive ↔ My Fleet', async ({ page, request }) => {
  test.setTimeout(90000);
  const suffix = String(Math.floor(10000 + Math.random() * 90000));
  const created = await request.post('/api/admin/drivers/create', { headers: { Authorization: `Bearer ${admin}` }, data: { name: 'Fleet Driver', phone: '91555' + suffix, vehicleId: 'v_3w', city: 'Hyderabad' } });
  expect(created.status()).toBe(201);
  const driver = (await created.json()).driver;
  const driverToken = sign({ id: driver.userId, name: driver.name, phone: driver.phone, role: 'DRIVER' });

  await useLocalCdn(page.context());
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.addInitScript(() => {
    if (sessionStorage.getItem('seeded')) return;
    sessionStorage.setItem('seeded', '1');
    localStorage.setItem('vaayu_partner_state', JSON.stringify({ status: 'OFFLINE', permissionsGranted: true, permissions: { location: true, overlay: true, camera: true, notifications: true, battery: true, microphone: true }, floatingOverlayEnabled: false }));
  });
  await page.goto('/driver/classic.html');
  await signInThroughDriverApp(page, request, driver.phone.replace(/\D/g, '').slice(-10));
  const save = page.getByRole('button', { name: 'Save Selected & Continue' });
  await save.waitFor({ timeout: 5000 }).then(() => save.click()).catch(() => {});
  await page.waitForTimeout(500);
  await expect(page.locator('#btnRoleSwitcher')).toBeVisible({ timeout: 15000 });
  await expect(page.locator('#roleSwitcherLabel')).toHaveText('🏢 My Fleet');
  await expect(page.locator('#webNavBtnFleet')).toBeHidden();

  // No fleet yet: My Fleet opens on registration, no OTP.
  await page.locator('#btnRoleSwitcher').click();
  await expect(page.locator('#fleetOwnerAuthCard')).toBeVisible();
  await page.locator('#fleetSelfRegCompany').fill(`Rao Transports ${suffix}`);
  await page.locator('#fleetSelfRegSize').fill('3');
  await page.locator('#btnFleetSelfRegister').click();
  await expect(page.locator('#fleetOwnerContent')).toBeVisible({ timeout: 15000 });
  await expect(page.locator('#fleetCompanyNameDisplay')).toHaveText(`Rao Transports ${suffix}`);
  await expect(page.locator('#fleetVerificationBadge')).toHaveText('In review');
  await expect(page.locator('#webNavBtnFleet')).toBeVisible();
  await expect(page.locator('#roleSwitcherLabel')).toHaveText('🚚 Back to Drive');

  // Back to driving.
  await page.locator('#btnRoleSwitcher').click();
  await expect(page.locator('#sectionMain')).toBeVisible();
  await expect(page.locator('#dutyToggleBtn')).toBeVisible();
  const text = await page.evaluate(() => document.body.innerText);
  for (const p of ['Royal Logistics', '3 active trucks', '2-in-1 Mode']) expect(text).not.toContain(p);
  expect(errors).toEqual([]);
});

test('a fleet owner who does not drive registers from the landing page and sees only My Fleet', async ({ page, request }) => {
  test.setTimeout(90000);
  const suffix = String(Math.floor(10000 + Math.random() * 90000));
  const phone = '91666' + suffix;
  await useLocalCdn(page.context());
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.addInitScript(() => { if (!sessionStorage.getItem('seeded')) { sessionStorage.setItem('seeded', '1'); localStorage.clear(); } });
  await page.goto('/driver/classic.html');
  await page.locator('#btnLandingFleetRegisterHero').click();
  await expect(page.locator('#fleetRegisterView')).toBeVisible();
  await page.locator('#fleetRegCompanyName').fill(`Lakshmi Logistics ${suffix}`);
  await page.locator('#fleetRegContactName').fill('Lakshmi');
  await page.locator('#fleetRegPhone').fill(phone);
  await page.locator('#fleetRegSize').fill('4');
  await page.locator('#btnSubmitFleetRegister').click();
  await expect(page.locator('#fleetRegOtpRow')).toBeVisible({ timeout: 15000 });

  await page.locator('#fleetRegOtp').fill(await latestCode(request, 'FLEET_OWNER', phone));
  await page.locator('#btnSubmitFleetRegister').click();

  await expect(page.locator('#fleetOwnerContent')).toBeVisible({ timeout: 15000 });
  await expect(page.locator('#fleetCompanyNameDisplay')).toHaveText(`Lakshmi Logistics ${suffix}`);
  await expect(page.locator('#dutyToggleBtn')).toBeHidden();
  await expect(page.locator('#webNavBtnMain')).toBeHidden();
  await expect(page.locator('#fleetBackToDrive')).toBeHidden();

  // Still the fleet after a reload.
  await page.reload();
  await expect(page.locator('#fleetOwnerContent')).toBeVisible({ timeout: 15000 });
  await expect(page.locator('#dutyToggleBtn')).toBeHidden();

  // A new session: the ordinary driver sign-in takes the owner straight to My Fleet.
  const second = await page.context().browser().newContext();
  const again = await second.newPage();
  await useLocalCdn(second);
  again.on('pageerror', e => errors.push(e.message));
  await again.goto(page.url());
  await signInThroughDriverApp(again, request, phone);
  await expect(again.locator('#fleetOwnerContent')).toBeVisible({ timeout: 15000 });
  await expect(again.locator('#dutyToggleBtn')).toBeHidden();
  await second.close();
  expect(errors).toEqual([]);
});
