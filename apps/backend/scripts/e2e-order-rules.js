#!/usr/bin/env node
/* VAAYU order rules (cancellation fee, free windows, driver cancel reasons, no-show) against a running test server.
 * The server must run with VAAYU_FREE_CANCEL_AFTER_ACCEPT_SEC=2 so the free window can pass quickly.
 * Usage: VAAYU_TEST_BASE=http://127.0.0.1:4000 node scripts/e2e-order-rules.js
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
const key = (s) => `rules-${s}-${stamp}-${rnd()}`;
const admin = token({ id: 'adm_rules', name: 'Edge Admin', phone: '9999900002', role: 'ADMIN' });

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


const act = (drv, action, orderId, extra = {}) => call('POST', `/api/orders/${action}`, drv.t, { orderId, idempotencyKey: key(action), ...extra });
async function acceptedOrder(customer, drivers) {
  const order = await book(customer);
  const drv = await whoGetsOffer(order, drivers);
  const acc = await act(drv, 'accept', order);
  return { order, drv, ok: acc.status === 200 };
}

(async () => {
  const A = await makeDriver('A');
  const B = await makeDriver('B');
  await A.online(); await B.online();
  const customer = token({ id: `cust_rules_${stamp}`, name: 'Rules Customer', phone: '96' + rnd() + rnd().slice(0, 3), role: 'CUSTOMER' });

  console.log('\n-- rules are published for the apps');
  const pol = await call('GET', '/api/orders/policy', customer);
  check('policy lists customer and driver reasons', pol.status === 200 && pol.data.customerCancelReasons.length >= 4 && pol.data.driverCancelReasons.length >= 4, pol.data);

  console.log('\n-- free cancel before acceptance');
  let order = await book(customer);
  let q = await call('GET', `/api/orders/cancel-quote?orderId=${order}`, customer);
  check('quote: free while searching', q.data.free === true && q.data.feeRupees === 0, q.data);
  let c = await call('POST', '/api/orders/cancel', customer, { orderId: order, reasonCode: 'CHANGE_OF_PLANS', idempotencyKey: key('c1') });
  check('cancel succeeds, no fee', c.status === 200 && c.data.cancellation?.feeRupees === 0, c.data);

  console.log('\n-- paid cancel after the free window, fee lands on the next booking');
  let r = await acceptedOrder(customer, [A, B]);
  check('driver accepted', r.ok);
  await sleep(2500);
  q = await call('GET', `/api/orders/cancel-quote?orderId=${r.order}`, customer);
  check('quote: a fee is due now', q.data.free === false && q.data.feeRupees > 0 && q.data.feeRupees <= 100, q.data);
  const fee = q.data.feeRupees;
  const before = await r.drv.profile();
  c = await call('POST', '/api/orders/cancel', customer, { orderId: r.order, reasonCode: 'CHANGE_OF_PLANS', idempotencyKey: key('c2') });
  check('cancel succeeds with the quoted fee', c.status === 200 && c.data.cancellation?.feeRupees === fee, c.data);
  const after = await r.drv.profile();
  check('driver is back online', ['ONLINE', 'AVAILABLE'].includes(String(after.status).toUpperCase()), after.status);
  check('driver is paid 80% of the fee', Math.round(Number(after.pocketBalance || 0) - Number(before.pocketBalance || 0)) === Math.round(fee * 0.8), { before: before.pocketBalance, after: after.pocketBalance });
  order = await book(customer);
  let t = await trip(customer, order);
  check('next booking carries the fee as its own line', Number(t.fareBreakdown?.previousCancellationFee) === fee, t.fareBreakdown);
  await call('POST', '/api/orders/cancel', customer, { orderId: order, idempotencyKey: key('c3') });
  order = await book(customer);
  t = await trip(customer, order);
  check('the fee is charged only once', !t.fareBreakdown?.previousCancellationFee, t.fareBreakdown);
  await call('POST', '/api/orders/cancel', customer, { orderId: order, idempotencyKey: key('c4') });

  console.log('\n-- "driver asked me to cancel" is free');
  r = await acceptedOrder(customer, [A, B]);
  await sleep(2500);
  q = await call('GET', `/api/orders/cancel-quote?orderId=${r.order}&reasonCode=DRIVER_ASKED_TO_CANCEL`, customer);
  check('quote: free with that reason', q.data.free === true, q.data);
  c = await call('POST', '/api/orders/cancel', customer, { orderId: r.order, reasonCode: 'DRIVER_ASKED_TO_CANCEL', idempotencyKey: key('c5') });
  check('cancel is free', c.status === 200 && c.data.cancellation?.feeRupees === 0, c.data);

  console.log('\n-- driver breakdown: no penalty, order goes to the other driver');
  r = await acceptedOrder(customer, [A, B]);
  const otherDrv = r.drv === A ? B : A;
  const dc = await call('POST', '/api/orders/driver-cancel', r.drv.t, { orderId: r.order, reasonCode: 'VEHICLE_BREAKDOWN' });
  check('driver cancel accepted, no penalty', dc.status === 200 && dc.data.outcome?.driverPenaltyRupees === 0, dc.data);
  t = await trip(customer, r.order);
  check('order is searching or offered again, not cancelled', ['SEARCHING_DRIVER', 'DRIVER_ASSIGNED'].includes(t.status), t.status);
  const next = await whoGetsOffer(r.order, [A, B]);
  check('the other driver gets the offer', next === otherDrv, next && next.label);
  await call('POST', '/api/orders/cancel', customer, { orderId: r.order, idempotencyKey: key('c6') });

  console.log('\n-- driver cancels without a reason: penalty');
  r = await acceptedOrder(customer, [A, B]);
  const p0 = await r.drv.profile();
  const dc2 = await call('POST', '/api/orders/driver-cancel', r.drv.t, { orderId: r.order, reasonCode: 'OTHER' });
  check('penalty applied', dc2.status === 200 && dc2.data.outcome?.driverPenaltyRupees > 0, dc2.data);
  const p1 = await r.drv.profile();
  check('penalty taken from the driver', Number(p1.pocketBalance || 0) < Number(p0.pocketBalance || 0), { before: p0.pocketBalance, after: p1.pocketBalance });
  await call('POST', '/api/orders/cancel', customer, { orderId: r.order, idempotencyKey: key('c7') });

  console.log('\n-- sender no-show needs the driver at pickup for the full free wait');
  r = await acceptedOrder(customer, [A, B]);
  const ns = await call('POST', '/api/orders/driver-cancel', r.drv.t, { orderId: r.order, reasonCode: 'SENDER_NOT_AVAILABLE' });
  check('refused before arriving at pickup', ns.status === 400, ns.data);
  await call('POST', '/api/orders/cancel', customer, { orderId: r.order, idempotencyKey: key('c8') });

  console.log('\n-- after pickup the customer cannot cancel from the app');
  r = await acceptedOrder(customer, [A, B]);
  t = await trip(customer, r.order);
  for (const a of ['start-arriving', 'arrived-pickup']) await act(r.drv, a, r.order);
  const pu = await act(r.drv, 'confirm-pickup', r.order, { otp: t.pickupOtp });
  check('pickup confirmed, waiting recorded', pu.status === 200 && pu.data.waitingCharges?.pickup !== undefined, pu.data);
  q = await call('GET', `/api/orders/cancel-quote?orderId=${r.order}`, customer);
  check('quote says not allowed', q.data.allowed === false, q.data);
  c = await call('POST', '/api/orders/cancel', customer, { orderId: r.order, idempotencyKey: key('c9') });
  check('cancel refused', c.status === 400, c.data);

  console.log('\n-- vehicle limits at booking');
  let bookAs = customer;
  const bookWith = (extra) => call('POST', '/api/trips/create', bookAs, { pickupLat: PICKUP.lat, pickupLng: PICKUP.lng, dropLat: DROP.lat, dropLng: DROP.lng, pickupAddress: 'Hitec City', dropAddress: 'KPHB', vehicleId: VEHICLE, paymentMethod: 'CASH_ON_DELIVERY', idempotencyKey: key('lim'), ...extra });
  let lim = await bookWith({ vehicleId: 'v_2w', dropLat: 17.6140, dropLng: 78.0816, dropAddress: 'Sangareddy' });
  check('bike refused for a long trip', lim.status === 400 && lim.data.code === 'VEHICLE_DISTANCE_LIMIT' && /35 km/.test(lim.data.error), lim.data);
  lim = await bookWith({ vehicleId: 'v_14ft', dropLat: 17.6140, dropLng: 78.0816, dropAddress: 'Sangareddy' });
  check('14 ft truck accepted for the same trip', lim.status === 200, lim.data);
  if (lim.data.orderId || lim.data.trip) await call('POST', '/api/orders/cancel', customer, { orderId: lim.data.orderId || lim.data.trip.id, idempotencyKey: key('cl1') });
  lim = await bookWith({ vehicleId: 'v_rocket' });
  check('unknown vehicle refused', lim.status === 400 && lim.data.code === 'INVALID_VEHICLE', lim.data);
  lim = await bookWith({ vehicleId: 'v_2w', goodsWeightKg: 45 });
  check('45 kg refused on a bike (20 kg)', lim.status === 400 && lim.data.code === 'OVER_CAPACITY', lim.data);
  lim = await bookWith({ dropLat: PICKUP.lat, dropLng: PICKUP.lng });
  check('pickup equal to drop refused', lim.status === 400 && lim.data.code === 'PICKUP_EQUALS_DROP', lim.data);
  const est = await call('POST', '/api/trips/estimate', customer, { pickupLat: PICKUP.lat, pickupLng: PICKUP.lng, dropLat: 17.6140, dropLng: 78.0816 });
  const ests = est.data.estimates || [];
  if (ests.length) check('estimate marks the bike unavailable with a reason', ests.some((e) => e.vehicleId === 'v_2w' && e.serviceable === false && e.unavailableReason), ests.map((e) => [e.vehicleId, e.serviceable]));

  console.log('\n-- Hyderabad city boundary (Outer Ring Road)');
  // A second customer, so these bookings don't hit the 10-bookings-a-minute limit.
  const customer2 = token({ id: `cust_rules2_${stamp}`, name: 'Rules Customer 2', phone: '95' + rnd() + rnd().slice(0, 3), role: 'CUSTOMER' });
  bookAs = customer2;
  const SANGAREDDY = { dropLat: 17.6140, dropLng: 78.0816, dropAddress: 'Sangareddy' };
  const MEDAK = { dropLat: 18.0451, dropLng: 78.2608, dropAddress: 'Medak' };
  lim = await bookWith({ vehicleId: 'v_3w', ...SANGAREDDY });
  check('auto refused for a drop outside the city', lim.status === 400 && lim.data.code === 'VEHICLE_DISTANCE_LIMIT' && /only inside Hyderabad/.test(lim.data.error), lim.data);
  lim = await bookWith({ vehicleId: 'v_3w', dropLat: 17.3616, dropLng: 78.4747, dropAddress: 'Charminar' });
  check('auto accepted inside the city', lim.status === 200, lim.data);
  if (lim.data.trip) await call('POST', '/api/orders/cancel', customer2, { orderId: lim.data.trip.id, idempotencyKey: key('cl3') });
  let e1 = await call('POST', '/api/trips/estimate', customer, { pickupLat: PICKUP.lat, pickupLng: PICKUP.lng, ...SANGAREDDY, vehicleId: 'v_ace' });
  check('leaving the city under 75 km: no outstation charge', e1.data.leavesCity === true && (e1.data.distanceKm > 75 || (e1.data.isOutstation === false && e1.data.selectedEstimate.fareBreakdown.outstationCharge === 0)), { d: e1.data.distanceKm, o: e1.data.isOutstation });
  e1 = await call('POST', '/api/trips/estimate', customer, { pickupLat: PICKUP.lat, pickupLng: PICKUP.lng, ...MEDAK, vehicleId: 'v_ace', isOutstation: false });
  check('over 75 km out of the city: outstation charge applied even if the app says otherwise', e1.data.isOutstation === true && e1.data.selectedEstimate.fareBreakdown.outstationCharge > 0, { d: e1.data.distanceKm, o: e1.data.isOutstation });
  lim = await bookWith({ vehicleId: 'v_ace', ...MEDAK, isOutstation: false });
  check('outstation booking stored as outstation with the charge', lim.status === 200 && lim.data.trip.isOutstation === true && lim.data.trip.fareBreakdown.outstationCharge > 0, lim.data.trip && lim.data.trip.fareBreakdown);
  if (lim.data.trip) await call('POST', '/api/orders/cancel', customer2, { orderId: lim.data.trip.id, idempotencyKey: key('cl4') });
  lim = await bookWith({ vehicleId: 'v_2w', goodsWeightKg: 16, dropLat: 17.4600, dropLng: 78.3700 });
  check('16 kg refused on a bike (15 kg)', lim.status === 400 && lim.data.code === 'OVER_CAPACITY' && /15 kg/.test(lim.data.error), lim.data);
  const vs = await call('GET', '/api/vehicles', customer);
  check('vehicle list says bike carries 15 kg and autos are city-only', (vs.data.vehicles || []).some((v) => v.id === 'v_2w' && v.capacityKg === 15) && (vs.data.vehicles || []).some((v) => v.id === 'v_3w' && v.cityOnly === true), (vs.data.vehicles || []).map((v) => [v.id, v.capacityKg, v.cityOnly]));

  // Third customer for the bike-radius bookings.
  bookAs = token({ id: `cust_rules3_${stamp}`, name: 'Rules Customer 3', phone: '94' + rnd() + rnd().slice(0, 3), role: 'CUSTOMER' });
  console.log('\n-- a bike driver 7 km from the pickup is not offered the order (bike radius 5 km)');
  const bikeC = await call('POST', '/api/admin/drivers/create', admin, { name: 'Rules Bike', phone: '93' + rnd() + rnd().slice(0, 3), vehicleId: 'v_2w', vehicleNumber: 'TS10BK' + rnd().slice(0, 4), city: 'Hyderabad' });
  const bd = bikeC.data.driver;
  const bt = token({ id: bd.userId, name: bd.name, phone: bd.phone, role: 'DRIVER' });
  const bping = () => call('POST', '/api/telemetry/ping', bt, { driver_id: bd.userId, lat: 17.5100, lng: 78.3762, speed: 0, heading: 0, accuracy: 5, status: 'ONLINE', timestamp: Date.now() });
  await call('POST', '/api/driver/update', bt, { status: 'ONLINE' }); await bping();
  await A.online(false); await B.online(false);
  lim = await bookWith({ vehicleId: 'v_2w', dropLat: 17.4600, dropLng: 78.3700, dropAddress: 'Kondapur' });
  if (!(lim.data.orderId || lim.data.trip)) console.log('bike booking:', lim.status, JSON.stringify(lim.data).slice(0, 300));
  const bikeOrder = lim.data.orderId || (lim.data.trip && lim.data.trip.id);
  let bikeOffered = false;
  for (let i = 0; i < 8 && bikeOrder; i++) { await bping(); const o = await call('GET', '/api/driver/offers', bt); if ((o.data.offers || []).some((x) => (x.orderId || x.id) === bikeOrder)) { bikeOffered = true; break; } await sleep(1000); }
  check('far bike driver not offered', bikeOrder && !bikeOffered, { bikeOrder, bikeOffered });
  // A second bike driver 1 km from the pickup must get it (positive control for the radius).
  const nearC = await call('POST', '/api/admin/drivers/create', admin, { name: 'Rules Bike Near', phone: '93' + rnd() + rnd().slice(0, 3), vehicleId: 'v_2w', vehicleNumber: 'TS10BN' + rnd().slice(0, 4), city: 'Hyderabad' });
  const nd = nearC.data.driver;
  const nt = token({ id: nd.userId, name: nd.name, phone: nd.phone, role: 'DRIVER' });
  const nping = () => call('POST', '/api/telemetry/ping', nt, { driver_id: nd.userId, lat: 17.4560, lng: 78.3762, speed: 0, heading: 0, accuracy: 5, status: 'ONLINE', timestamp: Date.now() });
  await call('POST', '/api/driver/update', nt, { status: 'ONLINE' }); await nping();
  let near = false;
  for (let i = 0; i < 25 && bikeOrder; i++) { await nping(); await bping(); const o = await call('GET', '/api/driver/offers', nt); if ((o.data.offers || []).some((x) => (x.orderId || x.id) === bikeOrder)) { near = true; break; } await sleep(1000); }
  check('a bike driver 1 km away is offered it', near, { bikeOrder });
  await call('POST', '/api/driver/update', nt, { status: 'OFFLINE' });
  if (bikeOrder) await call('POST', '/api/orders/cancel', bookAs, { orderId: bikeOrder, idempotencyKey: key('cl2') });
  await call('POST', '/api/driver/update', bt, { status: 'OFFLINE' });

  console.log(failures ? `\n${failures} check(s) failed` : '\nAll order-rule checks passed');
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
