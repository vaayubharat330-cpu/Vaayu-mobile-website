#!/usr/bin/env node
/* Hardening checks against a running server: things a real user (or a flaky network) does that
 * the happy path never does. Double taps, two actions at once, the wrong person acting, cancelling
 * while a parcel is on its way back, staff closing a return, support tickets, odd goods text.
 * Usage: VAAYU_RETURN_MIN_WAIT_SEC=5 VAAYU_TEST_BASE=http://127.0.0.1:4000 node scripts/e2e-hardening.js
 * (the server must run with the same VAAYU_RETURN_MIN_WAIT_SEC). Test database only.
 */
const fs = require('fs');
const path = require('path');
const jwt = require('jsonwebtoken');
const dotenv = require('dotenv');

const base = process.env.VAAYU_TEST_BASE || 'http://127.0.0.1:4000';
const env = dotenv.parse(fs.readFileSync(path.join(__dirname, '..', '.env')));
const payment = (process.argv.find((a) => a.startsWith('--payment=')) || '--payment=CASH_ON_DELIVERY').split('=')[1];
const token = (u) => jwt.sign({ city: 'Hyderabad', ...u }, env.JWT_SECRET, { algorithm: 'HS256', expiresIn: 1800 });
const stamp = Date.now();
const rnd = () => String(Math.floor(10000 + Math.random() * 89999));
const PICKUP = { lat: 17.4474, lng: 78.3762, address: 'Hitec City, Hyderabad' };
const DROP = { lat: 17.4935, lng: 78.3996, address: 'KPHB Colony, Kukatpally, Hyderabad' };

let failures = 0;
function check(label, ok, detail) {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${!ok && detail !== undefined ? `  -> ${typeof detail === 'string' ? detail : JSON.stringify(detail).slice(0, 400)}` : ''}`);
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
const key = (s) => `e2e-${s}-${stamp}-${rnd()}`;


const money = (n) => Math.round(Number(n) * 100) / 100;

async function makeDriver(admin, name) {
  const created = await call('POST', '/api/admin/drivers/create', admin, { name, phone: '93' + rnd() + rnd().slice(0, 3), vehicleId: 'v_ace', vehicleNumber: 'TS09EA' + rnd().slice(0, 4), city: 'Hyderabad' });
  if (!created.data.driver) throw new Error('driver create failed ' + JSON.stringify(created.data));
  const d = created.data.driver;
  const tok = token({ id: d.userId, name: d.name, phone: d.phone, role: 'DRIVER' });
  const me = { d, tok, here: { lat: 17.4440, lng: 78.3770 } };
  me.ping = (status = 'ONLINE', tripId) => call('POST', '/api/telemetry/ping', tok, { driver_id: d.userId, lat: me.here.lat, lng: me.here.lng, speed: 0, heading: 0, accuracy: 5, status, ...(tripId ? { tripId } : {}), timestamp: Date.now(), bypassSpeedFilter: true });
  me.online = async () => { await call('POST', '/api/driver/update', tok, { status: 'ONLINE' }); await me.ping(); };
  me.offline = () => call('POST', '/api/driver/update', tok, { status: 'OFFLINE' });
  me.profile = async () => { const r = await call('GET', '/api/driver/profile', tok); return r.data.profile || r.data.driver || r.data; };
  me.step = (orderId, action, extra = {}) => call('POST', `/api/orders/${action}`, tok, { orderId, idempotencyKey: key(action), ...extra });
  return me;
}

// Books with the given payment and drives the order to the drop point with driver `drv`.
async function toDrop(customer, drv, payment, label) {
  const b = await call('POST', '/api/trips/create', customer, { pickupLat: PICKUP.lat, pickupLng: PICKUP.lng, dropLat: DROP.lat, dropLng: DROP.lng, pickupAddress: PICKUP.address, dropAddress: DROP.address, vehicleId: 'v_ace', paymentMethod: payment, prohibitedItemsDeclared: true, goodsCategory: 'Electronics', idempotencyKey: key('book') });
  if (!check(`${label}: booked`, b.status < 300, b.data)) return null;
  const orderId = b.data.orderId || (b.data.trip && b.data.trip.id);
  let offer = null;
  for (let i = 0; i < 15 && !offer; i++) {
    offer = ((await call('GET', '/api/driver/offers', drv.tok)).data.offers || []).find((o) => (o.orderId || o.id) === orderId);
    if (!offer) { await drv.ping(); await sleep(1000); }
  }
  if (!check(`${label}: driver got the offer`, Boolean(offer))) return null;
  const t = (await call('GET', `/api/trips/${orderId}`, customer)).data.trip;
  const go = async (action, extra) => { const r = await drv.step(orderId, action, extra); if (r.status >= 300 || r.data.success === false) throw new Error(`${action} failed: ${JSON.stringify(r.data).slice(0, 300)}`); return r; };
  await go('accept');
  await go('start-arriving');
  drv.here = { lat: PICKUP.lat + 0.0002, lng: PICKUP.lng + 0.0002 }; await drv.ping('ON_TRIP', orderId);
  await go('arrived-pickup', { metadata: drv.here });
  await go('confirm-pickup', { otp: String(t.pickupOtp) });
  await go('start-transit');
  drv.here = { lat: DROP.lat + 0.0002, lng: DROP.lng + 0.0002 }; await drv.ping('ON_TRIP', orderId);
  await go('arrived-dropoff', { metadata: drv.here });
  return { orderId, pickupOtp: String(t.pickupOtp), deliveryOtp: String(t.deliveryOtp), fare: Number(t.totalFare) };
}

const statusOf = (r) => r.data && (r.data.trip || r.data.order || {}).status;
const okRes = (r) => r.status < 300 && r.data && r.data.success !== false;
const waitSec = Number(process.env.VAAYU_RETURN_MIN_WAIT_SEC || 300);

(async () => {
  if (waitSec > 15) { console.log('Set VAAYU_RETURN_MIN_WAIT_SEC=5 on the server and here.'); process.exit(2); }
  const admin = token({ id: 'adm_e2e', name: 'E2E Admin', phone: '9999900001', role: 'ADMIN' });
  const A = await makeDriver(admin, 'Hardening Driver A');
  await A.online();
  const custPhone = '98' + rnd() + rnd().slice(0, 3);
  const customer = token({ id: `cust_hard_${stamp}`, name: 'Hardening Customer', phone: custPhone, role: 'CUSTOMER' });
  const other = token({ id: `cust_hard2_${stamp}`, name: 'Other Customer', phone: '97' + rnd() + rnd().slice(0, 3), role: 'CUSTOMER' });
  await call('POST', '/api/customer/wallet/top-up', customer, { amount: 3000, idempotencyKey: key('topup') });
  const wallet = async () => money((await call('GET', '/api/customer/wallet', customer)).data.wallet.balance);

  // ---------- 1. Wallet order returned to sender, with every way to get it wrong ----------
  console.log('\n-- 1. wallet return: double taps, wrong people, cancel attempts');
  const w0 = await wallet();
  const o1 = await toDrop(customer, A, 'WALLET', 'wallet order');
  if (!o1) process.exit(1);
  const wAtDrop = await wallet();
  check('wallet holds the fare once while the order runs', Math.abs((w0 - wAtDrop) - o1.fare) < 1, { w0, wAtDrop, fare: o1.fare });

  const bad = await A.step(o1.orderId, 'return-to-sender', { reasonCode: 'BECAUSE_I_SAID_SO' });
  check('unknown return reason is refused', bad.status === 400, bad.data);
  await sleep((waitSec + 1) * 1000);
  const B = await makeDriver(admin, 'Hardening Driver B');
  await B.online();
  const byB = await B.step(o1.orderId, 'return-to-sender', { reasonCode: 'RECEIVER_NOT_AVAILABLE' });
  check('another driver cannot start the return', byB.status >= 400, byB.data);
  const byCust = await call('POST', '/api/orders/return-to-sender', customer, { orderId: o1.orderId, reasonCode: 'RECEIVER_NOT_AVAILABLE', idempotencyKey: key('rc') });
  check('the customer cannot start the return', byCust.status >= 400, byCust.data);

  const triple = await Promise.all([1, 2, 3].map(() => A.step(o1.orderId, 'return-to-sender', { reasonCode: 'RECEIVER_NOT_AVAILABLE' })));
  const tripleOk = triple.filter(okRes).length;
  check('three taps at once start the return once (no 500s)', tripleOk >= 1 && triple.every((r) => r.status < 500), triple.map((r) => [r.status, statusOf(r) || (r.data.error && (r.data.error.code || r.data.error))]));
  let v = (await call('GET', `/api/trips/${o1.orderId}`, customer)).data.trip;
  const plan1 = v.returnToSender;
  check('order is Returning to sender with one plan', v.status === 'RETURNING_TO_SENDER' && plan1 && plan1.returnCharge > 0, v.status);
  const again = await A.step(o1.orderId, 'return-to-sender', { reasonCode: 'WRONG_ADDRESS' });
  v = (await call('GET', `/api/trips/${o1.orderId}`, customer)).data.trip;
  check('a second return request does not change the plan', (again.status >= 400 || again.data.duplicate === true) && v.returnToSender.startedAt === plan1.startedAt && v.returnToSender.reasonCode === plan1.reasonCode, { http: again.status, plan: v.returnToSender });

  const cc = await call('POST', '/api/orders/cancel', customer, { orderId: o1.orderId, reason: 'Changed my mind', idempotencyKey: key('cc') });
  check('customer cannot cancel while the parcel is coming back', cc.status >= 400 || cc.data.success === false, cc.data);
  const ov = await call('POST', '/api/admin/trips/cancel-override', admin, { orderId: o1.orderId, reason: 'Support cancel' });
  check('admin cancel is refused while the parcel is coming back (use Mark returned)', ov.status >= 400 || ov.data.success === false, ov.data);
  check('wallet unchanged by the refused cancels', Math.abs((await wallet()) - wAtDrop) < 0.01, { now: await wallet(), wAtDrop });
  const deliver = await A.step(o1.orderId, 'complete', { otp: o1.deliveryOtp });
  check('delivery code cannot complete an order that is being returned', deliver.status >= 400, deliver.data);
  const other1 = await call('GET', `/api/trips/${o1.orderId}`, other);
  check('another customer cannot see this order', other1.status >= 400 || !(other1.data.trip && other1.data.trip.pickupOtp), other1.status);

  // SOS while the parcel is coming back.
  const sos1 = await call('POST', '/api/safety/customer-sos', customer, { trip_id: o1.orderId });
  check('customer SOS on their active order reaches the team', okRes(sos1) && sos1.data.alert && sos1.data.alert.raisedBy === 'CUSTOMER' && sos1.data.alert.driverName, sos1.data);
  const sos2 = await call('POST', '/api/safety/customer-sos', customer, { trip_id: o1.orderId });
  check('a second SOS tap does not open a second alert', okRes(sos2) && sos2.data.alreadyOpen === true && sos2.data.alert.id === sos1.data.alert.id, sos2.data);
  const sosOther = await call('POST', '/api/safety/customer-sos', other, { trip_id: o1.orderId });
  check('SOS on someone else\'s order is refused', sosOther.status === 404, sosOther.data);
  const sosDrvNoGps = await call('POST', '/api/safety/sos-trigger', A.tok, { trip_id: o1.orderId });
  check('driver SOS goes through without a GPS fix', okRes(sosDrvNoGps), sosDrvNoGps.data);
  const sosBadGps = await call('POST', '/api/safety/sos-trigger', A.tok, { trip_id: o1.orderId, lat: 999, lng: 78.3 });
  check('driver SOS with an impossible location is refused', sosBadGps.status === 400, sosBadGps.data);
  const alerts = await call('GET', '/api/safety/alerts', admin);
  check('admin sees the customer SOS', (alerts.data.alerts || []).some((a) => a.id === sos1.data.alert.id), alerts.status);
  for (const a of (alerts.data.alerts || []).filter((x) => x.tripId === o1.orderId && x.status !== 'RESOLVED')) await call('POST', '/api/safety/alerts/resolve', admin, { id: a.id, note: 'Test' });

  A.here = { lat: PICKUP.lat + 0.0002, lng: PICKUP.lng + 0.0002 }; await A.ping('ON_TRIP', o1.orderId);
  B.here = { ...A.here }; await B.ping();
  const bClose = await B.step(o1.orderId, 'returned', { otp: o1.pickupOtp });
  check('another driver with the right code cannot close the return', bClose.status >= 400, bClose.data);
  const cClose = await call('POST', '/api/orders/returned', customer, { orderId: o1.orderId, otp: o1.pickupOtp, idempotencyKey: key('cr') });
  check('the customer cannot close the return', cClose.status >= 400, cClose.data);
  const closes = await Promise.all([1, 2, 3].map(() => A.step(o1.orderId, 'returned', { otp: o1.pickupOtp })));
  check('three closes at once close it once (no 500s)', closes.filter(okRes).length >= 1 && closes.every((r) => r.status < 500), closes.map((r) => [r.status, statusOf(r)]));
  v = (await call('GET', `/api/trips/${o1.orderId}`, customer)).data.trip;
  check('order ends as returned', v.status === 'FAILED' && v.returnToSender && v.returnToSender.returnedAt, v.status);
  const after = await A.step(o1.orderId, 'returned', { otp: o1.pickupOtp });
  const after2 = await A.step(o1.orderId, 'return-to-sender', { reasonCode: 'RECEIVER_NOT_AVAILABLE' });
  check('a repeat close is answered as a repeat, and the order cannot be returned again', (after.status >= 400 || after.data.duplicate === true) && after2.status >= 400, [after.status, after.data.duplicate, after2.status]);
  const sosEnded = await call('POST', '/api/safety/customer-sos', customer, { trip_id: o1.orderId });
  check('SOS on an ended order is refused with a pointer to 112', sosEnded.status === 409 && /112/.test(JSON.stringify(sosEnded.data)), sosEnded.data);
  const wEnd = await wallet();
  check('wallet: fare charged exactly once, no refund, no second charge', Math.abs((w0 - wEnd) - o1.fare) < 1, { w0, wEnd, fare: o1.fare });
  check('driver A is free again', ['ONLINE', 'AVAILABLE'].includes(String((await A.profile()).status)), (await A.profile()).status);
  const earn = await call('GET', '/api/driver/earnings', A.tok);
  const earnText = JSON.stringify(earn.data);
  check('driver earnings list the return pay once', (earnText.match(/RETURN_TRIP/g) || []).length <= 1, earnText.slice(0, 300));

  // The return charge is owed once, even after the triple close.
  const nb = await call('POST', '/api/trips/create', customer, { pickupLat: PICKUP.lat, pickupLng: PICKUP.lng, dropLat: DROP.lat, dropLng: DROP.lng, pickupAddress: PICKUP.address, dropAddress: DROP.address, vehicleId: 'v_ace', paymentMethod: 'WALLET', prohibitedItemsDeclared: true, idempotencyKey: key('nb') });
  const nbTrip = nb.data.trip || nb.data;
  const owed = Number((nbTrip.fareBreakdown || {}).previousCancellationFee || 0);
  check('next booking carries the return charge exactly once', owed === plan1.returnCharge, { owed, charge: plan1.returnCharge });
  const nbId = nb.data.orderId || nbTrip.id;
  if (nbId) await call('POST', '/api/orders/cancel', admin, { orderId: nbId, reason: 'Test cleanup', idempotencyKey: key('clnb') });
  await B.offline();

  // ---------- 2. Return before the drop, and staff closing a return ----------
  console.log('\n-- 2. staff closes a cash return from the admin portal');
  const o2 = await toDrop(customer, A, 'CASH_ON_DELIVERY', 'cash order');
  if (o2) {
    const late = await A.step(o1.orderId, 'returned', { otp: o1.pickupOtp });
    check('a late repeat of the old close does not free the driver from his new order', String((await A.profile()).status) === 'ON_TRIP', { late: late.status, status: (await A.profile()).status });
    await sleep((waitSec + 1) * 1000);
    const r2 = await A.step(o2.orderId, 'return-to-sender', { reasonCode: 'RECEIVER_REFUSED' });
    check('cash return starts', statusOf(r2) === 'RETURNING_TO_SENDER', r2.data);
    const st = await call('POST', '/api/admin/trips/update-status', admin, { tripId: o2.orderId, status: 'FAILED', reason: 'Sender confirmed by phone that the parcel is back' });
    check('admin can mark the parcel returned', okRes(st), st.data);
    v = (await call('GET', `/api/trips/${o2.orderId}`, customer)).data.trip;
    check('customer sees it returned', v.status === 'FAILED' && v.returnToSender && v.returnToSender.returnedAt, { status: v.status, rts: v.returnToSender });
    const drvView = (await call('GET', `/api/trips/${o2.orderId}`, A.tok)).data.trip || {};
    check('driver is paid for the return when staff close it', Number(st.data.driverEarnings) > 0 && Number(drvView.driverEarnings) > 0, { fromClose: st.data.driverEarnings, driverSees: drvView.driverEarnings, settled: st.data.paymentSettlement });
    check('driver A is free after the staff close', ['ONLINE', 'AVAILABLE'].includes(String((await A.profile()).status)), (await A.profile()).status);
  }

  // ---------- 3. Return asked for before reaching the drop ----------
  console.log('\n-- 3. return asked for at the wrong time');
  const o3b = await call('POST', '/api/trips/create', customer, { pickupLat: PICKUP.lat, pickupLng: PICKUP.lng, dropLat: DROP.lat, dropLng: DROP.lng, pickupAddress: PICKUP.address, dropAddress: DROP.address, vehicleId: 'v_ace', paymentMethod: 'CASH_ON_DELIVERY', prohibitedItemsDeclared: true, idempotencyKey: key('o3') });
  const o3 = o3b.data.orderId || (o3b.data.trip && o3b.data.trip.id);
  for (let i = 0; i < 15; i++) { const has = ((await call('GET', '/api/driver/offers', A.tok)).data.offers || []).some((o) => (o.orderId || o.id) === o3); if (has) break; await A.ping(); await sleep(1000); }
  await A.step(o3, 'accept');
  const early = await A.step(o3, 'return-to-sender', { reasonCode: 'RECEIVER_NOT_AVAILABLE' });
  check('return cannot start before the parcel is picked up', early.status >= 400, early.data);
  await call('POST', '/api/orders/cancel', customer, { orderId: o3, reason: 'Test cleanup', idempotencyKey: key('cl3') });

  // ---------- 4. Support tickets ----------
  console.log('\n-- 4. support tickets');
  const anon = await fetch(base + '/api/support/tickets');
  check('tickets need sign-in', anon.status === 401 || anon.status === 403, anon.status);
  const short = await call('POST', '/api/support/tickets/create', customer, { category: 'Payment or wallet', subject: 'a' });
  check('a one-letter subject is refused', short.status === 400, short.data);
  const long = await call('POST', '/api/support/tickets/create', customer, { category: 'Payment or wallet', subject: 'Charged twice', description: 'x'.repeat(1001) });
  check('details over 1000 characters are refused', long.status === 400, long.data);
  const weird = await call('POST', '/api/support/tickets/create', customer, { category: 'Payment or wallet', subject: 'Charged twice <script>alert(1)</script>', description: 'Order ₹262 — రెండు సార్లు కట్ అయింది', status: 'RESOLVED', customerId: 'someone_else' });
  check('ticket saves Telugu and ₹ text', okRes(weird) && weird.data.ticket.description.includes('రెండు'), weird.data);
  check('a customer cannot set the status or owner of their ticket', weird.data.ticket && weird.data.ticket.status === 'OPEN' && weird.data.ticket.customerId === `cust_hard_${stamp}`, weird.data.ticket);
  const mine = await call('GET', '/api/support/tickets', customer);
  const theirs = await call('GET', '/api/support/tickets', other);
  check('the customer sees their ticket', (mine.data.tickets || []).some((t) => t.id === weird.data.ticket.id), mine.data);
  check('another customer does not see it', !(theirs.data.tickets || []).some((t) => t.id === weird.data.ticket.id), theirs.data);
  const cb1 = await call('POST', '/api/support/callback-request', customer, { reason: 'Need help' });
  const cb2 = await call('POST', '/api/support/callback-request', customer, { reason: 'Need help again' });
  check('asking for a call back twice keeps one open request', okRes(cb1) && cb2.data.alreadyRequested === true && cb2.data.ticket.id === cb1.data.ticket.id, [cb1.data, cb2.data]);
  const asAdmin = await call('GET', '/api/support/tickets', admin);
  check('staff tokens do not read the customer ticket list', asAdmin.status === 401 || asAdmin.status === 403, asAdmin.status);

  // ---------- 5. Goods text at booking ----------
  console.log('\n-- 5. goods text at booking');
  const tryBook = (notes) => call('POST', '/api/trips/create', customer, { pickupLat: PICKUP.lat, pickupLng: PICKUP.lng, dropLat: DROP.lat, dropLng: DROP.lng, pickupAddress: PICKUP.address, dropAddress: DROP.address, vehicleId: 'v_ace', paymentMethod: 'CASH_ON_DELIVERY', prohibitedItemsDeclared: true, goodsCategory: 'Household items', goodsNotes: notes, idempotencyKey: key('g') });
  for (const n of ['2 gas cylinders', 'Fireworks', 'L.P.G refill']) {
    const r = await tryBook(n);
    check(`refused: "${n}"`, r.status === 400 && r.data.code === 'PROHIBITED_GOODS', r.data);
  }
  const okb = await tryBook('wine glasses and a cash register');
  check('allowed: "wine glasses and a cash register"', okb.status < 300, okb.data);
  const okId = okb.data.orderId || (okb.data.trip && okb.data.trip.id);
  if (okId) await call('POST', '/api/orders/cancel', customer, { orderId: okId, reason: 'Test cleanup', idempotencyKey: key('clg') });
  const strDecl = await call('POST', '/api/trips/create', customer, { pickupLat: PICKUP.lat, pickupLng: PICKUP.lng, dropLat: DROP.lat, dropLng: DROP.lng, vehicleId: 'v_ace', paymentMethod: 'CASH_ON_DELIVERY', prohibitedItemsDeclared: 'no', idempotencyKey: key('sd') });
  check('a declaration that is not true/false is not taken as a yes', strDecl.status === 400 || !((strDecl.data.trip || {}).goodsDeclaration || {}).declared, strDecl.data);
  const sdId = strDecl.data.orderId || (strDecl.data.trip && strDecl.data.trip.id);
  if (sdId) await call('POST', '/api/orders/cancel', customer, { orderId: sdId, reason: 'Test cleanup', idempotencyKey: key('clsd') });

  await A.offline();
  console.log(failures ? `\n${failures} check(s) failed` : '\nAll checks passed');
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
