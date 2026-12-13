// The whole driver journey with brand-new accounts, in real browsers:
// driver registers (every button) -> legal reviews and records the police answer -> admin gives or refuses access.
// Sample documents are generated with new valid numbers (scratch/claude_transfer/e2e_assets/gen_docs.py) because the
// same PAN or licence cannot be registered twice, so this test runs only on request: make fresh sets with
// test/tools/gen_kyc_samples.py (see its header), then set E2E_ASSETS to the folder holding setA, setB, setC and the face photos.
// Needs an admin account in VAAYU_ADMIN_USERS_JSON.
const { test, expect } = require('@playwright/test');
const path = require('path');
const fs = require('fs');
const jwt = require('jsonwebtoken');
const dotenv = require('dotenv');
const { useLocalCdn } = require('./localCdn');

const envFile = path.resolve(__dirname, '..', '..', '.env');
const env = fs.existsSync(envFile) ? dotenv.parse(fs.readFileSync(envFile)) : {};
const secret = env.JWT_SECRET || process.env.JWT_SECRET;
const accounts = (() => { try { return JSON.parse(process.env.VAAYU_ADMIN_USERS_JSON || env.VAAYU_ADMIN_USERS_JSON || '[]'); } catch (_) { return []; } })();
const superAdmin = accounts.find(a => a.role === 'SUPER_ADMIN') || accounts[0];
const sign = (user) => jwt.sign({ ...user, city: 'Hyderabad' }, secret, { algorithm: 'HS256', expiresIn: 1800 });
const ASSETS = process.env.E2E_ASSETS || '';
const KYC = path.resolve(__dirname, '..', 'fixtures', 'kyc');
const set = (n) => !ASSETS ? null : ({ dir: path.join(ASSETS, 'set' + n), v: JSON.parse(fs.readFileSync(path.join(ASSETS, 'set' + n, 'values.json'), 'utf8')) });
const dataUrl = (file) => `data:image/${/\.png$/.test(file) ? 'png' : 'jpeg'};base64,${fs.readFileSync(file).toString('base64')}`;
const adminApi = () => ({ Authorization: `Bearer ${sign({ id: 'adm_e2e', name: 'E2E Admin', phone: '9999900077', role: 'ADMIN' })}` });
const legalToken = () => sign({ id: 'legal_e2e', name: 'Legal Reviewer', username: 'legal', role: 'LEGAL' });

async function newDriver(request, name, vehicle) {
  const suffix = String(Math.floor(10000 + Math.random() * 90000));
  const created = await request.post('/api/admin/drivers/create', { headers: adminApi(), data: { name, phone: '9177' + suffix.padStart(6, '0'), vehicleId: 'v_2w', vehicleNumber: vehicle, city: 'Hyderabad' } });
  expect(created.status(), await created.text()).toBe(201);
  const d = (await created.json()).driver;
  return { ...d, token: sign({ id: d.userId, name: d.name, phone: d.phone, role: 'DRIVER' }) };
}
const bearer = (t) => ({ Authorization: `Bearer ${t}` });
const goOnline = (request, d) => request.post('/api/driver/status', { headers: bearer(d.token), data: { isOnline: true } });
// What the driver app really uses for its duty switch.
const appOnline = (request, d) => request.post('/api/driver/update', { headers: bearer(d.token), data: { driver_id: d.userId, status: 'ONLINE' } });

async function uploadStep(page, file, expect_ = 'ok') {
  await page.setInputFiles('#file', file);
  if (expect_ === 'ok') await expect(page.locator('#fb.ok')).toBeVisible({ timeout: 60000 });
  else await expect(page.locator('#fb.err')).toBeVisible({ timeout: 60000 });
}
async function waitStep(page, n) { await expect(page.locator('main, #app').first()).toContainText(`Step ${n} / 9`, { timeout: 15000 }); }

test('fresh driver: register, legal clears, admin gives access; a second driver is refused', async ({ browser, request }) => {
  test.skip(!superAdmin, 'No admin account configured');
  test.skip(!ASSETS || !fs.existsSync(path.join(ASSETS, 'setA')), 'Set E2E_ASSETS to a folder of fresh sample documents (test/tools/gen_kyc_samples.py)');
  test.setTimeout(900000);
  const A = set('A'), B = set('B');
  const errors = [];
  const note = (who) => (e) => errors.push(`${who}: ${e.message || e}`);

  // ================= DRIVER A: registers through the web page, every button =================
  const a = await newDriver(request, 'Suresh Babu Naidu', A.v.vehicle);
  const driverCtx = await browser.newContext(); await useLocalCdn(driverCtx);
  const dp = await driverCtx.newPage(); dp.on('pageerror', note('driver'));
  await dp.addInitScript(([t, id]) => { sessionStorage.setItem('vaayu_reg_token', t); sessionStorage.setItem('vaayu_reg_id', id); }, [a.token, a.userId]);
  await dp.goto('/register');

  // Consent: voice button, language switcher, "say it again", then agree.
  await expect(dp.getByRole('heading', { name: 'Before we start' })).toBeVisible();
  await dp.locator('#mute').click(); await expect(dp.locator('#mute')).toContainText(/off/i);
  await dp.locator('#mute').click(); await expect(dp.locator('#mute')).toContainText(/on/i);
  await dp.selectOption('#lang', 'te'); await expect(dp.getByRole('heading').first()).not.toContainText('Before we start');
  await dp.selectOption('#lang', 'hi'); await expect(dp.getByRole('heading').first()).toContainText('शुरू करने');
  await dp.selectOption('#lang', 'en');
  await dp.getByRole('button', { name: 'Say it again' }).click();
  // Before they have agreed, nothing is locked yet; once the case exists the driver cannot go online.
  await dp.click('#agree');
  await expect(dp.getByRole('heading', { name: 'About you' })).toBeVisible();
  const early = await goOnline(request, a);
  expect(early.status(), 'no access before an admin gives it').toBe(403);
  expect(await early.text()).toContain('ACCESS_PENDING');
  const earlyApp = await appOnline(request, a);
  expect(earlyApp.status(), 'the app duty switch is locked too').toBe(403);

  // About you: every field is checked.
  await dp.click('#save_profile'); await expect(dp.locator('#fb')).toBeVisible();
  await dp.fill('#f_name', 'Su'); await dp.fill('#f_addr', '12 MG Road, Ameerpet'); await dp.fill('#f_city', 'Hyderabad'); await dp.fill('#f_pin', '12345');
  await dp.click('#save_profile'); await expect(dp.locator('#fb')).toContainText(/name|address/i);
  await dp.fill('#f_name', 'Suresh Babu Naidu'); await dp.fill('#f_pin', '500016');
  await dp.click('#save_profile');

  // Step 1 selfie: a photo with no face is refused with a reason, a real face photo is accepted.
  await waitStep(dp, 1);
  await uploadStep(dp, path.join(KYC, 'noise.png'), 'err');
  await expect(dp.getByRole('button', { name: 'Try again' })).toBeVisible();
  await uploadStep(dp, path.join(ASSETS, 'face1.jpg'));
  // Step 2 Aadhaar (optional)
  await waitStep(dp, 2);
  await expect(dp.locator('#skip')).toBeVisible();
  await uploadStep(dp, path.join(A.dir, 'aadhaar.png'));
  // Step 3 PAN: blurry photo and a wrong document are both refused, then the right one is taken.
  await waitStep(dp, 3);
  await uploadStep(dp, path.join(KYC, 'licence_blurry.png'), 'err');
  await uploadStep(dp, path.join(A.dir, 'licence.png'), 'err');
  await expect(dp.locator('#fb')).toContainText(/not the document|different|PAN/i);
  await uploadStep(dp, path.join(A.dir, 'pan.png'));
  // Step 4 bank: typed instead of a photo, a bad IFSC is refused first.
  await waitStep(dp, 4);
  await dp.click('#type_bank');
  await dp.fill('#f_holder', 'Suresh Babu Naidu'); await dp.fill('#f_ifsc', 'BAD'); await dp.fill('#f_acc', '123456789012');
  await dp.click('#save_bank'); await expect(dp.locator('#fb')).toContainText(/IFSC/i);
  await dp.fill('#f_ifsc', 'sbin0001234');
  await dp.click('#save_bank');
  // Step 5 licence, 6 RC, 7 PUC (skipped), 8 insurance, 9 vehicle photo
  await waitStep(dp, 5); await uploadStep(dp, path.join(A.dir, 'licence.png'));
  await waitStep(dp, 6); await uploadStep(dp, path.join(A.dir, 'rc.png'));
  await waitStep(dp, 7); await dp.click('#skip');
  await waitStep(dp, 8); await uploadStep(dp, path.join(A.dir, 'insurance.png'));
  await waitStep(dp, 9); await uploadStep(dp, path.join(A.dir, 'plate.png'));
  await expect(dp.getByText('All your documents are in')).toBeVisible({ timeout: 15000 });

  // What the server holds: only the minimum, and the case is now waiting for the police step.
  const msgs = await (await request.get('/api/driver/messages', { headers: bearer(a.token) })).json();
  expect(msgs.details.fullName).toBe('Suresh Babu Naidu');
  expect(msgs.details.bank.accountLast4).toBe('9012');
  expect(JSON.stringify(msgs)).not.toContain('123456789012');
  const lg = { headers: bearer(legalToken()) };
  const caseA = await (await request.get(`/api/legal/cases/${encodeURIComponent(a.id)}`, lg)).json();
  expect(caseA.case.status).toBe('POLICE_PENDING');
  const kinds = caseA.documents.map(d => d.type);
  for (const t of ['PAN', 'DRIVING_LICENSE', 'AADHAAR']) expect(kinds.join()).toContain(t);
  expect(JSON.stringify(caseA)).not.toContain(A.v.aadhaar); // never the full Aadhaar number

  // ================= LEGAL: reviews A in the browser =================
  const legalCtx = await browser.newContext(); const lp = await legalCtx.newPage(); lp.on('pageerror', note('legal'));
  lp.on('dialog', d => d.accept());
  await lp.addInitScript(([t]) => { sessionStorage.setItem('vaayu_legal_token', t); sessionStorage.setItem('vaayu_legal_user', JSON.stringify({ name: 'Legal Reviewer', role: 'LEGAL' })); }, [legalToken()]);
  await lp.goto('/legal');
  const row = lp.locator('tr.row', { hasText: String(a.phone).slice(-10) });
  await expect(row).toBeVisible(); await expect(row).toContainText(/police/i);
  await lp.getByRole('button', { name: /Waiting to send to police/ }).click();
  await expect(row).toBeVisible();
  await lp.getByRole('button', { name: 'All' }).click();
  await row.click();
  await expect(lp.locator('h2', { hasText: 'Suresh Babu Naidu' })).toBeVisible();
  await expect(lp.locator('.kv').first()).toContainText('500016');
  await expect(lp.locator('.doc').first()).toBeVisible();
  expect(await lp.locator('.doc').count()).toBeGreaterThanOrEqual(5);
  const dl = lp.waitForEvent('download');
  await lp.getByRole('button', { name: /Download verification package/ }).click();
  expect((await dl).suggestedFilename()).toContain('vaayu-verification');
  // Police step: empty reference is refused, then the real one is recorded.
  await lp.getByRole('button', { name: 'Mark as sent' }).click();
  await expect(lp.locator('body')).toContainText(/reference|acknowledgement/i);
  await lp.getByPlaceholder('Reference or acknowledgement number').fill('PV-2026-0451');
  await lp.getByPlaceholder('Police station or agency').fill('Banjara Hills PS');
  await lp.getByRole('button', { name: 'Mark as sent' }).click();
  await expect(lp.getByRole('button', { name: 'Cleared' })).toBeVisible({ timeout: 10000 });
  await expect(lp.getByRole('button', { name: 'Adverse' })).toBeVisible();
  await lp.getByRole('button', { name: 'Cleared' }).click();
  await expect(lp.locator('body')).toContainText(/cleared/i, { timeout: 10000 });
  await expect(lp.getByRole('button', { name: /make active|give access/i })).toHaveCount(0);
  // The driver is still locked out: legal does not give access.
  expect((await goOnline(request, a)).status()).toBe(403);
  // Legal's access log lists what was looked at.
  const log = await (await request.get(`/api/legal/access-log?driver_id=${encodeURIComponent(a.id)}`, lg)).json();
  expect(JSON.stringify(log)).toContain('VIEW_CASE');
  const driverInbox = await (await request.get('/api/driver/messages', { headers: bearer(a.token) })).json();
  expect(JSON.stringify(driverInbox.messages)).toMatch(/APPROVED|approved/);

  // ================= ADMIN: Driver Access tab =================
  const adminCtx = await browser.newContext(); await useLocalCdn(adminCtx);
  const ap = await adminCtx.newPage(); ap.on('pageerror', note('admin')); ap.on('dialog', d => d.accept());
  await ap.goto('/admin.html');
  await ap.locator('input[type="email"]').fill(superAdmin.username);
  await ap.locator('input[type="password"]').fill(superAdmin.password);
  await ap.locator('form button[type="submit"]').click();
  await expect(ap.getByText('Driver Access (after legal)').first()).toBeVisible({ timeout: 20000 });
  await ap.getByText('Driver Access (after legal)').first().click();
  const arow = ap.locator(`tr[data-driver="${a.id}"]`);
  await expect(arow).toBeVisible({ timeout: 10000 });
  await expect(arow).toContainText('CLEARED'); await expect(arow).toContainText('PV-2026-0451'); await expect(arow).toContainText('Not yet');
  await arow.getByRole('button', { name: 'Give access' }).click();
  await expect(ap.getByRole('status')).toContainText('Access given', { timeout: 10000 });
  await expect(arow).toContainText('Allowed');
  await expect(arow.getByRole('button', { name: 'Suspend' })).toBeVisible();

  // The driver can now go online, and is approved.
  const online = await goOnline(request, a);
  expect(online.status(), await online.text()).toBe(200);
  expect((await appOnline(request, a)).status()).toBe(200);
  const prof = await (await request.get(`/api/admin/onboarding/cases`, { headers: adminApi() })).json();
  expect(prof.cases.find(c => c.driverId === a.id).kycStatus).toBe('APPROVED');
  // Suspend and restore from the same screen.
  await arow.getByRole('button', { name: 'Suspend' }).click();
  await expect(arow).toContainText('SUSPENDED', { timeout: 10000 });
  expect((await goOnline(request, a)).status()).toBe(403);
  await arow.getByRole('button', { name: 'Restore access' }).click();
  await expect(arow).toContainText('Allowed', { timeout: 10000 });
  expect((await goOnline(request, a)).status()).toBe(200);

  // ================= DRIVER B: documents in by API, police answer ADVERSE =================
  const b = await newDriver(request, 'Mahesh Kumar Goud', B.v.vehicle);
  const post = (p, data) => request.post(p, { headers: bearer(b.token), data });
  expect((await post('/api/documents/consent', { agreed: true, version: 'v1', language: 'en', channel: 'WEB' })).ok()).toBeTruthy();
  expect((await post('/api/documents/personal-details', { full_name: 'Mahesh Kumar Goud', current_address: { line: '5 Road No 2 Jubilee Hills', city: 'Hyderabad', pincode: '500033' } })).ok()).toBeTruthy();
  for (const [type, file] of [['PROFILE_PHOTO', path.join(ASSETS, 'face3.jpg')], ['PAN', path.join(B.dir, 'pan.png')], ['DRIVING_LICENSE', path.join(B.dir, 'licence.png')], ['VEHICLE_PHOTO', path.join(B.dir, 'plate.png')]]) {
    const r = await post('/api/documents/upload', { driver_id: b.userId, doc_type: type, document_type: type, image_data: dataUrl(file) });
    expect(r.ok(), `${type}: ${await r.text()}`).toBeTruthy();
  }
  // B's PAN number given again on a brand-new account is refused (duplicate identity).
  const c = await newDriver(request, 'Anil Kumar Varma', set('C').v.vehicle);
  const dupe = await request.post('/api/documents/upload', { headers: bearer(c.token), data: { driver_id: c.userId, doc_type: 'PAN', document_type: 'PAN', image_data: dataUrl(path.join(B.dir, 'pan.png')) } });
  expect(dupe.ok()).toBeFalsy();

  await lp.goto('/legal');
  const brow = lp.locator('tr.row', { hasText: String(b.phone).slice(-10) });
  await expect(brow).toBeVisible(); await brow.click();
  await lp.getByPlaceholder('Reference or acknowledgement number').fill('PV-2026-0452');
  await lp.getByRole('button', { name: 'Mark as sent' }).click();
  await expect(lp.getByRole('button', { name: 'Adverse' })).toBeVisible({ timeout: 10000 });
  await lp.getByRole('button', { name: 'Adverse' }).click();
  await expect(lp.locator('body')).toContainText(/adverse/i, { timeout: 10000 });

  await ap.getByTestId('driver-access').getByRole('button', { name: 'Refresh' }).click();
  const brow2 = ap.locator(`tr[data-driver="${b.id}"]`);
  await expect(brow2).toBeVisible({ timeout: 10000 });
  await expect(brow2).toContainText('ADVERSE'); await expect(brow2).toContainText('Not allowed');
  await expect(brow2.getByRole('button', { name: 'Give access' })).toHaveCount(0);
  // Even by force, the server refuses access for an adverse answer, and the driver stays out.
  const forced = await request.post(`/api/admin/onboarding/cases/${encodeURIComponent(b.id)}/access`, { headers: adminApi(), data: { status: 'ACTIVE' } });
  expect(forced.status()).toBe(409);
  expect((await goOnline(request, b)).status()).toBe(403);
  expect((await appOnline(request, b)).status()).toBe(403);
  const binbox = await (await request.get('/api/driver/messages', { headers: bearer(b.token) })).json();
  expect(JSON.stringify(binbox.messages)).toMatch(/NOT_APPROVED|not approved/i);

  expect(errors).toEqual([]);
});
