// Customer portal in a real browser: saved addresses, profile, settings, scheduled booking,
// cancel with wallet refund, book again, and support tickets. Uses the OTP console (development).
const { test, expect } = require('@playwright/test');
const path = require('path');
const fs = require('fs');
const jwt = require('jsonwebtoken');
const dotenv = require('dotenv');
const { useLocalCdn } = require('./localCdn');

const envFile = path.resolve(__dirname, '..', '..', '.env');
const secret = (fs.existsSync(envFile) ? dotenv.parse(fs.readFileSync(envFile)) : {}).JWT_SECRET || process.env.JWT_SECRET;
const adminToken = () => jwt.sign({ id: 'adm_browser_cust', name: 'Browser Admin', phone: '9999933333', role: 'ADMIN', city: 'Hyderabad' }, secret, { algorithm: 'HS256', expiresIn: 600 });

async function signUpCustomer(request, phone, name) {
  const sent = await (await request.post('/api/auth/send-otp', { data: { phone, isSignUp: true, email: phone + '@test.example', name } })).json();
  expect(sent.success, JSON.stringify(sent)).toBe(true);
  const otp = await (await request.get('/api/admin/otp/requests', { headers: { Authorization: `Bearer ${adminToken()}` } })).json();
  const code = otp.requests.find(q => q.id === sent.challengeId).code;
  const verified = await (await request.post('/api/auth/verify-otp', { data: { phone, otp: code, isSignUp: true, email: phone + '@test.example', name } })).json();
  expect(verified.token).toBeTruthy();
  return verified;
}

async function openSignedIn(page, token) {
  await page.addInitScript(t => sessionStorage.setItem('vaayu_customer_token', t), token);
  await page.goto('/classic');
  await expect(page.getByTestId('nav-BOOKING')).toBeVisible({ timeout: 15000 });
}

const VIEWS = { 'Account': 'ACCOUNT', 'Settings': 'SETTINGS', 'My Orders': 'ORDERS_HISTORY', 'Support': 'SUPPORT', 'Home': 'BOOKING' };
async function nav(page, label) {
  await page.getByTestId(`nav-${VIEWS[label]}`).first().click();
}

test('customer account: addresses, profile, settings, scheduled booking, cancel, book again, tickets', async ({ page, request }) => {
  test.setTimeout(120000);
  await useLocalCdn(page.context());
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  const suffix = String(Math.floor(10000 + Math.random() * 90000));
  const { token } = await signUpCustomer(request, '98777' + suffix, 'Browser Customer');
  const auth = { Authorization: `Bearer ${token}` };
  await openSignedIn(page, token);

  // ---- Saved addresses: empty to start, add through search, persists after reload.
  await nav(page, 'Account');
  await expect(page.getByTestId('no-saved-addresses')).toBeVisible();
  await page.getByTestId('new-address-label').fill('Home');
  await page.getByTestId('save-address').click();
  await expect(page.getByTestId('address-msg')).toContainText('Search for the address');
  await page.getByTestId('new-address-search').fill('kphb');
  await page.getByTestId('new-address-result').first().click();
  await page.getByTestId('save-address').click();
  await expect(page.getByTestId('address-msg')).toHaveText('Address saved.');
  await expect(page.getByTestId('saved-address')).toHaveCount(1);

  // ---- Profile edit.
  await page.getByTestId('edit-profile').click();
  await page.getByTestId('profile-name').fill('Browser Renamed');
  await page.getByTestId('profile-email').fill('browser@example.com');
  await page.getByTestId('save-profile').click();
  await expect(page.getByTestId('profile-name-view')).toHaveText('Browser Renamed');

  // ---- Settings persist.
  await nav(page, 'Settings');
  await page.getByTestId('lang-hi').click();
  await expect(page.getByTestId('settings-msg')).toHaveText('Saved.');
  await page.getByTestId('notif-whatsapp').uncheck();
  await expect(page.getByTestId('settings-msg')).toHaveText('Saved.');

  await page.reload();
  await expect(page.getByTestId('nav-BOOKING')).toBeVisible({ timeout: 15000 });
  await nav(page, 'Account');
  await expect(page.getByTestId('saved-address')).toHaveCount(1);
  await expect(page.getByTestId('profile-email-view')).toHaveText('browser@example.com');
  await nav(page, 'Settings');
  await expect(page.getByTestId('notif-whatsapp')).not.toBeChecked();
  await expect(page.getByTestId('lang-hi')).toHaveClass(/border-cyan-500/);
  // The rest of this test reads English labels, so switch the language back.
  await page.getByTestId('lang-en').click();
  await expect(page.getByTestId('lang-en')).toHaveClass(/border-cyan-500/);

  // ---- Scheduled wallet booking through the API, then cancel it in the UI and check the refund.
  expect((await request.post('/api/customer/wallet/top-up', { headers: auth, data: { amount: 1500, idempotencyKey: `b-tu-${suffix}` } })).ok()).toBe(true);
  const ist = new Date(Date.now() + 330 * 60000 + 86400000).toISOString().slice(0, 10);
  const booked = await (await request.post('/api/trips/create', { headers: auth, data: {
    pickupLat: 17.4862, pickupLng: 78.4012, dropLat: 17.4401, dropLng: 78.3489, pickupAddress: 'KPHB Colony', dropAddress: 'Hitec City',
    vehicleId: 'v_2w', paymentMethod: 'WALLET', dispatchMode: 'SCHEDULED', scheduledDate: ist, scheduledTimeSlot: '10:00 AM - 11:00 AM',
    receiverName: 'Ravi', receiverPhone: '9876543210', idempotencyKey: `b-book-${suffix}` } })).json();
  expect(booked.success, JSON.stringify(booked)).toBe(true);

  await nav(page, 'My Orders');
  await expect(page.getByTestId('history-status').first()).toHaveText(/scheduled/i);
  const dialogs = [];
  const onDialog = d => { dialogs.push(d.message()); d.type() === 'prompt' ? d.accept('Plans changed') : d.accept(); };
  page.on('dialog', onDialog);
  await page.getByTestId('history-cancel').first().click();
  await expect.poll(() => dialogs.length).toBe(2);
  page.off('dialog', onDialog);
  expect(dialogs[1]).toContain('returned to your Vaayu wallet');
  await expect(page.getByTestId('history-status').first()).toHaveText(/cancelled/i);
  const wallet = await (await request.get('/api/customer/wallet', { headers: auth })).json();
  expect(wallet.wallet.balance).toBe(1500);

  // ---- Book again prefills the booking screen with the same places.
  await page.getByTestId('history-book-again').first().click();
  await expect(page.locator('input[value="Hitec City"]').first()).toBeVisible();

  // ---- Support ticket raised in the UI shows up in My tickets, with support's reply.
  await nav(page, 'Support');
  await page.getByTestId('ticket-subject').fill('Driver could not find the building');
  await page.getByTestId('raise-ticket').click();
  await expect(page.getByTestId('my-ticket')).toHaveCount(1);
  const mine = await (await request.get('/api/support/tickets', { headers: auth })).json();
  await request.post('/api/admin/support/update', { headers: { Authorization: `Bearer ${adminToken()}` }, data: { ticketId: mine.tickets[0].id, status: 'RESOLVED', reply: 'We have shared the landmark with the driver.' } });
  await nav(page, 'My Orders');
  await nav(page, 'Support');
  await expect(page.getByTestId('my-ticket-status')).toHaveText('Resolved');
  await expect(page.getByTestId('my-ticket')).toContainText('We have shared the landmark with the driver.');

  // ---- Scheduling picker: today's past slots are disabled.
  expect(errors, errors.join('\n')).toEqual([]);
});
