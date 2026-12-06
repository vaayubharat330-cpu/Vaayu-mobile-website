'use strict';
// Customer portal features on the live server: scheduled bookings are held, customers cancel (with a
// wallet refund), saved addresses and settings live on the account, and customers see their own tickets.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const dotenv = require(path.join(__dirname, '..', '..', 'node_modules', 'dotenv'));
const jwt = require(path.join(__dirname, '..', '..', 'node_modules', 'jsonwebtoken'));

const envFile = path.resolve(__dirname, '..', '..', '.env');
const parsed = fs.existsSync(envFile) ? dotenv.parse(fs.readFileSync(envFile)) : {};
const secret = process.env.VAAYU_TEST_JWT_SECRET || parsed.JWT_SECRET || '';
const { clearOpenOrders } = require('../helpers/clearOpenOrders');
const base = process.env.VAAYU_TEST_BASE || 'http://127.0.0.1:4000';
const token = (user) => jwt.sign({ ...user, city: 'Hyderabad' }, secret, { algorithm: 'HS256', expiresIn: 600 });

async function request(method, url, auth, body) {
  const options = { method, headers: auth ? { Authorization: `Bearer ${auth}` } : {} };
  if (body !== undefined) { options.headers['Content-Type'] = 'application/json'; options.body = JSON.stringify(body); }
  const res = await fetch(base + url, options);
  const text = await res.text();
  let data; try { data = JSON.parse(text); } catch (_) { data = { raw: text }; }
  return { status: res.status, data };
}

// Today's date in Hyderabad, shifted by `days`.
function istDate(days) {
  const d = new Date(Date.now() + 330 * 60_000 + days * 86_400_000);
  return d.toISOString().slice(0, 10);
}

async function signUp(admin, phone, name) {
  const sent = await request('POST', '/api/auth/send-otp', null, { phone, isSignUp: true, name });
  assert.equal(sent.data.success, true, JSON.stringify(sent.data));
  const code = (await request('GET', '/api/admin/otp/requests', admin)).data.requests.find(q => q.id === sent.data.challengeId).code;
  const verified = await request('POST', '/api/auth/verify-otp', null, { phone, otp: code, isSignUp: true, name });
  assert.ok(verified.data.token, JSON.stringify(verified.data));
  return verified.data;
}

test('Customer portal: scheduling, cancel and refund, saved addresses, settings, my tickets', async () => {
  assert.ok(secret.length >= 32, 'JWT secret must be at least 32 chars');
  const suffix = String(Math.floor(10000 + Math.random() * 90000));
  const admin = token({ id: 'adm_cust_portal', name: 'Portal Admin', phone: '9999944444', role: 'ADMIN' });
  const { token: customer, user } = await signUp(admin, '98555' + suffix, 'Portal Customer');
  const other = (await signUp(admin, '98666' + suffix, 'Other Customer')).token;

  // An online driver right at pickup: a NOW booking would be offered to them at once.
  const created = await request('POST', '/api/admin/drivers/create', admin, { name: 'Sched Driver', phone: '91444' + suffix, vehicleId: 'v_2w', vehicleNumber: 'TS09SC' + suffix.slice(0, 4), city: 'Hyderabad' });
  assert.equal(created.status, 201, JSON.stringify(created.data));
  const driver = created.data.driver;
  assert.equal((await request('POST', '/api/admin/drivers/update-kyc', admin, { driverId: driver.id, kycStatus: 'APPROVED' })).status, 200);
  const driverToken = token({ id: driver.userId, name: driver.name, phone: driver.phone, role: 'DRIVER' });
  const pickup = { lat: 17.3850, lng: 78.4867 }, drop = { lat: 17.4400, lng: 78.3489 };
  await clearOpenOrders();
  assert.equal((await request('POST', '/api/driver/update', driverToken, { driver_id: driver.id, status: 'ONLINE', ...pickup })).status, 200);
  assert.equal((await request('POST', '/api/driver/location/update', driverToken, { driverId: driver.id, ...pickup, speed: 0, bearing: 0 })).status, 200);

  const booking = (extra) => ({ pickupLat: pickup.lat, pickupLng: pickup.lng, dropLat: drop.lat, dropLng: drop.lng, pickupAddress: 'Abids', dropAddress: 'Hitec City', vehicleId: 'v_2w', paymentMethod: 'CASH_ON_DELIVERY', ...extra });

  // ---- Scheduling: bad and past slots are refused; a valid slot is held, not sent to the driver.
  let r = await request('POST', '/api/trips/create', customer, booking({ dispatchMode: 'SCHEDULED', scheduledDate: istDate(1), scheduledTimeSlot: '9am', idempotencyKey: `s-bad-${suffix}` }));
  assert.equal(r.status, 400, 'A malformed slot must be refused');
  r = await request('POST', '/api/trips/create', customer, booking({ dispatchMode: 'SCHEDULED', scheduledDate: istDate(-1), scheduledTimeSlot: '09:00 AM - 10:00 AM', idempotencyKey: `s-past-${suffix}` }));
  assert.equal(r.status, 400, 'A past slot must be refused');
  r = await request('POST', '/api/trips/create', customer, booking({ dispatchMode: 'SCHEDULED', scheduledDate: istDate(9), scheduledTimeSlot: '09:00 AM - 10:00 AM', idempotencyKey: `s-far-${suffix}` }));
  assert.equal(r.status, 400, 'More than 7 days ahead must be refused');

  r = await request('POST', '/api/trips/create', customer, booking({ dispatchMode: 'SCHEDULED', scheduledDate: istDate(2), scheduledTimeSlot: '10:00 AM - 11:00 AM', idempotencyKey: `s-ok-${suffix}` }));
  assert.equal(r.status, 200, JSON.stringify(r.data));
  const scheduled = r.data.trip;
  assert.equal(scheduled.status, 'CREATED', 'A scheduled booking stays with us until its dispatch time');
  assert.equal(scheduled.driver, null);
  assert.equal(r.data.dispatch.status, 'SCHEDULED');
  assert.equal(scheduled.scheduledFor, new Date(`${istDate(2)}T04:30:00.000Z`).toISOString(), '10:00 AM IST');
  assert.equal(new Date(scheduled.scheduledFor) - new Date(scheduled.dispatchAt), 30 * 60_000);
  const offers = await request('GET', `/api/driver/offers?driverId=${encodeURIComponent(driver.id)}`, driverToken);
  assert.ok(!JSON.stringify(offers.data).includes(scheduled.id), 'The driver must not be offered a held booking');
  // No path may send it out early: a manual dispatch attempt is refused.
  r = await request('POST', '/api/dispatch/match', admin, { orderId: scheduled.id });
  assert.notEqual(r.status, 200, 'Manual dispatch of a held booking must be refused');
  r = await request('GET', `/api/trips/${encodeURIComponent(scheduled.id)}`, customer);
  assert.equal(r.data.trip.status, 'CREATED');

  // A NOW booking carries no slot.
  r = await request('POST', '/api/trips/create', customer, booking({ idempotencyKey: `now-${suffix}` }));
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal(r.data.trip.dispatchMode, 'NOW');
  assert.equal(r.data.trip.scheduledDate, null);
  const nowTrip = r.data.trip;

  // ---- Cancel: the customer cancels their own bookings; another customer cannot.
  r = await request('POST', '/api/orders/transition', other, { orderId: scheduled.id, nextState: 'CANCELLED', idempotencyKey: `c-other-${suffix}` });
  assert.notEqual(r.status, 200, 'Another customer must not cancel this booking');
  r = await request('POST', '/api/orders/transition', customer, { orderId: scheduled.id, nextState: 'CANCELLED', reason: 'Plans changed', idempotencyKey: `c-s-${suffix}` });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  r = await request('POST', '/api/orders/transition', customer, { orderId: nowTrip.id, nextState: 'CANCELLED', reason: 'Booked by mistake', idempotencyKey: `c-n-${suffix}` });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  r = await request('GET', `/api/trips/${encodeURIComponent(nowTrip.id)}`, customer);
  assert.equal(r.data.trip.status, 'CANCELLED');

  // Wallet booking cancelled before pickup: the fare comes back.
  assert.equal((await request('POST', '/api/customer/wallet/top-up', customer, { amount: 1000, idempotencyKey: `tu-${suffix}` })).status, 200);
  r = await request('POST', '/api/trips/create', customer, booking({ paymentMethod: 'WALLET', dispatchMode: 'SCHEDULED', scheduledDate: istDate(1), scheduledTimeSlot: '11:00 AM - 12:00 PM', idempotencyKey: `w-${suffix}` }));
  assert.equal(r.status, 200, JSON.stringify(r.data));
  const walletTrip = r.data.trip;
  let w = await request('GET', '/api/customer/wallet', customer);
  assert.equal(Math.round(w.data.wallet.balance * 100), Math.round((1000 - Number(walletTrip.totalFare)) * 100), 'Fare held at booking');
  r = await request('POST', '/api/orders/transition', customer, { orderId: walletTrip.id, nextState: 'CANCELLED', idempotencyKey: `c-w-${suffix}` });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  w = await request('GET', '/api/customer/wallet', customer);
  assert.equal(w.data.wallet.balance, 1000, 'Cancelled wallet booking must be refunded in full');

  // ---- Saved addresses live on the account.
  r = await request('GET', '/api/customer/addresses', customer);
  assert.deepEqual(r.data.addresses, [], 'A new customer has no saved addresses (no made-up examples)');
  assert.equal((await request('POST', '/api/customer/addresses', customer, { label: 'Home', address: 'KPHB' })).status, 400, 'An address needs its map location');
  assert.equal((await request('POST', '/api/customer/addresses', customer, { label: '', address: 'KPHB', lat: 17.48, lng: 78.40 })).status, 400);
  r = await request('POST', '/api/customer/addresses', customer, { label: 'Home', address: 'KPHB Colony, Kukatpally', lat: 17.4850, lng: 78.4041 });
  assert.equal(r.status, 201, JSON.stringify(r.data));
  const home = r.data.address;
  r = await request('POST', '/api/customer/addresses', customer, { label: 'Office', address: 'Hitec City', lat: 17.4401, lng: 78.3489 });
  assert.equal(r.data.addresses.length, 2);
  assert.deepEqual((await request('GET', '/api/customer/addresses', other)).data.addresses, [], 'Addresses are private to their owner');
  assert.equal((await request('POST', '/api/customer/addresses/delete', other, { id: home.id })).status, 404, 'Another customer cannot delete it');
  r = await request('POST', '/api/customer/addresses/delete', customer, { id: home.id });
  assert.equal(r.status, 200);
  assert.deepEqual(r.data.addresses.map(a => a.label), ['Office']);

  // ---- Profile and settings are saved on the account.
  r = await request('GET', '/api/customer/profile', customer);
  assert.equal(r.data.profile.email, null, 'No made-up email');
  assert.deepEqual(r.data.profile.preferences, { language: 'en', notifySms: true, notifyWhatsapp: true });
  assert.equal((await request('POST', '/api/customer/profile', customer, { email: 'not-an-email' })).status, 400);
  assert.equal((await request('POST', '/api/customer/profile', customer, { preferences: { language: 'fr' } })).status, 400);
  assert.equal((await request('POST', '/api/customer/profile', customer, { name: 42 })).status, 400);
  r = await request('POST', '/api/customer/profile', customer, { name: 'Renamed Customer', email: 'renamed@example.com', preferences: { language: 'te', notifyWhatsapp: false } });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  r = await request('GET', '/api/customer/profile', customer);
  assert.equal(r.data.profile.name, 'Renamed Customer');
  assert.equal(r.data.profile.email, 'renamed@example.com');
  // The email gets the sign-in codes, so it can be changed but not removed.
  assert.equal((await request('POST', '/api/customer/profile', customer, { email: '' })).status, 400);
  r = await request('GET', '/api/customer/profile', customer);
  assert.equal(r.data.profile.email, 'renamed@example.com');
  assert.deepEqual(r.data.profile.preferences, { language: 'te', notifySms: true, notifyWhatsapp: false });

  // ---- Customers see their own tickets and support's replies, never someone else's.
  r = await request('POST', '/api/support/tickets/create', customer, { subject: 'Driver was late', category: 'Delivery', tripId: nowTrip.id });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  const ticketId = r.data.ticket.id;
  const reply = await request('POST', '/api/admin/support/update', admin, { ticketId, status: 'RESOLVED', reply: 'Sorry about that; noted with the driver.' });
  r = await request('GET', '/api/support/tickets', customer);
  assert.equal(r.status, 200);
  const mine = r.data.tickets.find(t => t.id === ticketId);
  assert.ok(mine, 'The customer sees their ticket');
  assert.equal(mine.subject, 'Driver was late');
  assert.equal(reply.status, 200, JSON.stringify(reply.data));
  assert.equal(mine.status, 'RESOLVED');
  assert.equal(mine.replies[0].reply, 'Sorry about that; noted with the driver.');
  r = await request('GET', '/api/support/tickets', other);
  assert.equal(r.data.tickets.some(t => t.id === ticketId), false, 'Tickets are private to their owner');
  assert.ok(user.id);
});
