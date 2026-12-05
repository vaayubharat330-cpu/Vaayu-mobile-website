#!/usr/bin/env node
/* Edge cases of the order flow against a running test server, with two drivers.
 * Usage: VAAYU_TEST_BASE=http://127.0.0.1:4000 node scripts/e2e-order-edge-cases.js
 */
const fs = require('fs');
const path = require('path');
const jwt = require('jsonwebtoken');
const dotenv = require('dotenv');

const base = process.env.VAAYU_TEST_BASE || 'http://127.0.0.1:4000';
const env = dotenv.parse(fs.readFileSync(path.join(__dirname, '..', '.env')));
const token = (u) => jwt.sign({ city: 'Hyderabad', ...u }, env.JWT_SECRET, { algorithm: 'HS256', expiresIn: 1800 });
const rnd = () => String(Math.floor(10000 + Math.random() * 89999));
const stamp = Date.now();
const PICKUP = { lat: 17.4474, lng: 78.3762 };
const DROP = { lat: 17.4935, lng: 78.3996 };
const VEHICLE = 'v_pickup_9ft';

let failures = 0;
function check(label, ok, detail) {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${!ok && detail !== undefined ? `  -> ${JSON.stringify(detail).slice(0, 400)}` : ''}`);
  if (!ok) failures += 1;
  return ok;
}
async function call(method, url, auth, body) {
  const opts = { method, headers: { Authorization: `Bearer ${auth}` } };
  if (body) { opts.headers['Content-Type'] = 'application/json'; opts.body = JSON.stringify(body); }
  const res = await fetch(base + url, opts);
  const text = await res.text();
  let data; try { data = JSON.parse(text); } catch { data = text; }
  return { status: res.status, data };
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const key = (s) => `edge-${s}-${stamp}-${rnd()}`;
const admin = token({ id: 'adm_edge', name: 'Edge Admin', phone: '9999900002', role: 'ADMIN' });

async function makeDriver(label) {
  const c = await call('POST', '/api/admin/drivers/create', admin, { name: `Edge ${label}`, phone: '94' + rnd() + rnd().slice(0, 3), vehicleId: VEHICLE, vehicleNumber: 'TS10EB' + rnd().slice(0, 4), city: 'Hyderabad' });
  const d = c.data.driver;
  const t = token({ id: d.userId, name: d.name, phone: d.phone, role: 'DRIVER' });
  const drv = { label, d, t, lat: 17.4450, lng: 78.3765 };
  drv.ping = () => call('POST', '/api/telemetry/ping', t, { driver_id: d.userId, lat: drv.lat, lng: drv.lng, speed: 0, heading: 0, accuracy: 5, status: 'ONLINE', timestamp: Date.now() });
  drv.online = async (on = true) => { await call('POST', '/api/driver/update', t, { status: on ? 'ONLINE' : 'OFFLINE' }); if (on) await drv.ping(); };
  drv.offers = async () => ((await call('GET', '/api/driver/offers', t)).data.offers || []);
  drv.profile = async () => { const r = await call('GET', '/api/driver/profile', t); return r.data.profile || r.data; };
  return drv;
}
async function book(customer, payment = 'CASH_ON_DELIVERY') {
  const r = await call('POST', '/api/trips/create', customer, { pickupLat: PICKUP.lat, pickupLng: PICKUP.lng, dropLat: DROP.lat, dropLng: DROP.lng, pickupAddress: 'Hitec City', dropAddress: 'KPHB', vehicleId: VEHICLE, paymentMethod: payment, idempotencyKey: key('book') });
  return r.data.orderId || (r.data.trip && r.data.trip.id);
}
/** Waits until one of the drivers holds an offer for the order; keeps their location fresh meanwhile. */
async function whoGetsOffer(orderId, drivers, seconds = 25) {
  for (let i = 0; i < seconds; i++) {
    for (const drv of drivers) {
      if ((await drv.offers()).some((o) => (o.orderId || o.id) === orderId)) return drv;
    }
    for (const drv of drivers) await drv.ping();
    await sleep(1000);
  }
  return null;
}
const trip = async (auth, id) => (await call('GET', `/api/trips/${id}`, auth)).data.trip || {};

(async () => {
  const A = await makeDriver('A');
  const B = await makeDriver('B');
  await A.online(); await B.online();
  const customer = token({ id: `cust_edge_${stamp}`, name: 'Edge Customer', phone: '97' + rnd() + rnd().slice(0, 3), role: 'CUSTOMER' });
  await call('POST', '/api/customer/wallet/top-up', customer, { amount: 5000, idempotencyKey: key('topup') });

  // 1. Decline -> the other driver gets it.
  console.log('\n-- decline passes the order on');
  let order = await book(customer);
  let first = await whoGetsOffer(order, [A, B]);
  check('one driver gets the offer', Boolean(first));
  const other = first === A ? B : A;
  const dec = await call('POST', '/api/dispatch/decline', first.t, { orderId: order, driverId: first.d.id, reason: 'Too far' });
  check('decline accepted by server', dec.status < 300, dec.data);
  check('declined offer is gone for that driver', !(await first.offers()).some((o) => (o.orderId || o.id) === order));
  const second = await whoGetsOffer(order, [other], 20);
  check('the other driver gets the offer next', second === other);
  const acc = await call('POST', '/api/orders/accept', other.t, { orderId: order, idempotencyKey: key('acc') });
  check('other driver accepts', acc.status < 300, acc.data);

  // 2. Customer cancels after acceptance -> driver free again.
  console.log('\n-- customer cancels after the driver accepted');
  const cc = await call('POST', '/api/orders/cancel', customer, { orderId: order, reason: 'Plans changed', idempotencyKey: key('cc') });
  check('customer can cancel after acceptance', cc.status < 300 && cc.data.success !== false, cc.data);
  check('order shows Cancelled to the customer', (await trip(customer, order)).status === 'CANCELLED');
  check('driver is back ONLINE after the customer cancelled', (await other.profile()).status === 'ONLINE', (await other.profile()).status);
  check('driver no longer has the order as an offer', !(await other.offers()).some((o) => (o.orderId || o.id) === order));

  // 3. Wallet order cancelled before a driver accepts -> full refund.
  console.log('\n-- wallet refund on cancel');
  const w0 = (await call('GET', '/api/customer/wallet', customer)).data.wallet;
  const wOrder = await book(customer, 'WALLET');
  const w1 = (await call('GET', '/api/customer/wallet', customer)).data.wallet;
  const fare = Number((await trip(customer, wOrder)).totalFare);
  check('wallet charged the fare at booking', Math.abs((Number(w0.balance) - Number(w1.balance)) - fare) < 0.01, { before: w0.balance, after: w1.balance, fare });
  await call('POST', '/api/orders/cancel', customer, { orderId: wOrder, reason: 'Booked by mistake', idempotencyKey: key('wc') });
  const w2 = (await call('GET', '/api/customer/wallet', customer)).data.wallet;
  check('wallet refunded in full after cancelling before pickup', Math.abs(Number(w2.balance) - Number(w0.balance)) < 0.01, { before: w0.balance, afterCancel: w2.balance });
  for (const drv of [A, B]) {
    const held = (await drv.offers()).filter((o) => (o.orderId || o.id) === wOrder);
    if (held.length) await call('POST', '/api/dispatch/decline', drv.t, { orderId: wOrder, driverId: drv.d.id });
  }

  // 4. Offer ignored -> times out (45 s) and goes to the other driver.
  console.log('\n-- an ignored offer times out and moves on (about 55 s)');
  await sleep(1500);
  order = await book(customer);
  first = await whoGetsOffer(order, [A, B]);
  check('a driver gets the offer', Boolean(first));
  const nextDriver = first === A ? B : A;
  const moved = await whoGetsOffer(order, [nextDriver], 70);
  check('after the timeout the other driver gets it', moved === nextDriver);
  check('the first driver no longer sees it', !(await first.offers()).some((o) => (o.orderId || o.id) === order));

  // 4b. Only one driver nearby and they miss the offer -> it comes back to them after the cooldown.
  console.log('\n-- the only nearby driver misses the offer, then gets it again (about 60-100 s)');
  for (const drv of [A, B]) {
    if ((await drv.offers()).some((o) => (o.orderId || o.id) === order)) await call('POST', '/api/dispatch/decline', drv.t, { orderId: order, driverId: drv.d.id });
  }
  await call('POST', '/api/orders/cancel', customer, { orderId: order, reason: 'Test cleanup', idempotencyKey: key('cl4') });
  await B.online(false);
  const solo = await book(customer);
  check('the only driver gets the offer', (await whoGetsOffer(solo, [A], 25)) === A);
  let gone = false;
  for (let i = 0; i < 65 && !gone; i++) { gone = !(await A.offers()).some((o) => (o.orderId || o.id) === solo); if (!gone) { await A.ping(); await sleep(1000); } }
  check('the offer runs out after 45 s', gone);
  check('it comes back to the same driver after the cooldown', (await whoGetsOffer(solo, [A], 90)) === A);
  await call('POST', '/api/orders/cancel', customer, { orderId: solo, reason: 'Test cleanup', idempotencyKey: key('cl5') });
  await B.online(true);
  order = await book(customer);
  await whoGetsOffer(order, [A, B], 25);

  // 5. Admin assigns a driver by hand, then cancels with a reason.
  console.log('\n-- admin assigns and cancels');
  for (const drv of [A, B]) {
    if ((await drv.offers()).some((o) => (o.orderId || o.id) === order)) await call('POST', '/api/dispatch/decline', drv.t, { orderId: order, driverId: drv.d.id });
  }
  const as = await call('POST', '/api/admin/dispatch/assign', admin, { orderId: order, driverId: A.d.id, reason: 'Customer asked for this driver' });
  check('admin can assign a driver', as.status < 300 && as.data.success !== false, as.data);
  const aStatus = (await trip(customer, order)).status;
  check('assigned order moves to the driver', ['DRIVER_ASSIGNED', 'DRIVER_ACCEPTED'].includes(aStatus), aStatus);
  const offersA = await A.offers();
  if (aStatus === 'DRIVER_ASSIGNED') check('assigned driver sees it as an offer to accept', offersA.some((o) => (o.orderId || o.id) === order), offersA);
  const ac = await call('POST', '/api/orders/accept', A.t, { orderId: order, idempotencyKey: key('acc2') });
  if (aStatus === 'DRIVER_ASSIGNED') check('assigned driver accepts', ac.status < 300, ac.data);
  const ov = await call('POST', '/api/admin/trips/cancel-override', admin, { orderId: order, reason: 'Customer called support to cancel' });
  check('admin can cancel an order in progress', ov.status < 300 && ov.data.success !== false, ov.data);
  const t5 = await trip(customer, order);
  check('customer sees Cancelled with the reason', t5.status === 'CANCELLED' && /support/i.test(String(t5.cancelReason || t5.cancellationReason || '')), { status: t5.status, reason: t5.cancelReason });
  check('driver A is free again after the admin cancel', (await A.profile()).status === 'ONLINE', (await A.profile()).status);

  // 6. Admin views.
  console.log('\n-- admin views');
  const live = await call('GET', '/api/admin/trips/active', admin);
  check('admin active-orders list loads', live.status < 300, live.data);
  const fleet = await call('GET', '/api/admin/fleet/live', admin);
  check('admin live fleet shows both drivers', fleet.status < 300 && [A, B].every((d) => JSON.stringify(fleet.data).includes(d.d.id)), { http: fleet.status, body: JSON.stringify(fleet.data).slice(0, 300) });

  console.log(failures ? `\n${failures} check(s) failed` : '\nAll edge cases passed');
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
