#!/usr/bin/env node
/* End-to-end order flow against a running server, using the same calls as the mobile apps.
 * customer books -> driver offered -> accept -> arriving -> at pickup -> pickup code -> in transit
 * -> at drop -> delivery code -> delivered; then checks customer, driver and admin views.
 * Usage: VAAYU_TEST_BASE=http://127.0.0.1:4000 node scripts/e2e-order-flow.js [--payment WALLET|CASH_ON_DELIVERY]
 * Exit code 0 = every step passed. Creates throwaway users/drivers; safe on a test database only.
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

(async () => {
  const admin = token({ id: 'adm_e2e', name: 'E2E Admin', phone: '9999900001', role: 'ADMIN' });

  // Driver: created by admin (the same record an approved application produces), online, sharing location.
  const created = await call('POST', '/api/admin/drivers/create', admin, { name: 'E2E Driver', phone: '93' + rnd() + '123'.slice(0, 3), vehicleId: 'v_ace', vehicleNumber: 'TS09EA' + rnd().slice(0, 4), city: 'Hyderabad' });
  if (!check('admin creates driver', created.status < 300 && created.data.driver, created.data)) process.exit(1);
  const drv = created.data.driver;
  const driver = token({ id: drv.userId, name: drv.name, phone: drv.phone, role: 'DRIVER' });
  check('driver goes online', (await call('POST', '/api/driver/update', driver, { status: 'ONLINE' })).status < 300);
  let here = { lat: 17.4440, lng: 78.3770 };
  const ping = (status = 'ONLINE', tripId) => call('POST', '/api/telemetry/ping', driver, { driver_id: drv.userId, lat: here.lat, lng: here.lng, speed: 0, heading: 0, accuracy: 5, status, ...(tripId ? { tripId } : {}), timestamp: Date.now(), bypassSpeedFilter: true });
  const p0 = await ping();
  check('driver location accepted', p0.status < 300, p0.data);

  // Customer
  const custPhone = '98' + rnd() + rnd().slice(0, 3);
  const customer = token({ id: `cust_e2e_${stamp}`, name: 'E2E Customer', phone: custPhone, role: 'CUSTOMER' });
  if (payment === 'WALLET') {
    const top = await call('POST', '/api/customer/wallet/top-up', customer, { amount: 2000, idempotencyKey: key('topup') });
    check('customer wallet top-up', top.status < 300, top.data);
  }
  const est = await call('POST', '/api/trips/estimate', customer, { pickupLat: PICKUP.lat, pickupLng: PICKUP.lng, dropLat: DROP.lat, dropLng: DROP.lng, vehicleId: 'v_ace' });
  check('price estimate for the Ace', est.status < 300 && (est.data.estimates || []).some((e) => e.vehicleId === 'v_ace' && Number(e.totalFare || e.fare || e.estimatedFare) > 0), est.data);

  // Prohibited goods: an unticked declaration and a banned item in the description are refused.
  const tripBase = { pickupLat: PICKUP.lat, pickupLng: PICKUP.lng, dropLat: DROP.lat, dropLng: DROP.lng, pickupAddress: PICKUP.address, dropAddress: DROP.address, vehicleId: 'v_ace', paymentMethod: payment };
  const noTick = await call('POST', '/api/trips/create', customer, { ...tripBase, idempotencyKey: key('notick'), prohibitedItemsDeclared: false });
  check('booking without the no-prohibited-items tick is refused', noTick.status === 400 && noTick.data.code === 'PROHIBITED_DECLARATION_REQUIRED', noTick.data);
  const banned = await call('POST', '/api/trips/create', customer, { ...tripBase, idempotencyKey: key('banned'), prohibitedItemsDeclared: true, goodsCategory: 'Household items', goodsNotes: '2 LPG cylinders' });
  check('booking that names a gas cylinder is refused', banned.status === 400 && banned.data.code === 'PROHIBITED_GOODS', banned.data);
  const booking = await call('POST', '/api/trips/create', customer, { prohibitedItemsDeclared: true, pickupLat: PICKUP.lat, pickupLng: PICKUP.lng, dropLat: DROP.lat, dropLng: DROP.lng, pickupAddress: PICKUP.address, dropAddress: DROP.address, vehicleId: 'v_ace', paymentMethod: payment, idempotencyKey: key('book') });
  if (!check('customer books', booking.status < 300, booking.data)) process.exit(1);
  const orderId = booking.data.orderId || (booking.data.trip && (booking.data.trip.id || booking.data.trip.orderId));
  console.log('      order', orderId, 'payment', payment);

  // Offer reaches the driver (immediately, or through the 10-second retry).
  let offer = null;
  for (let i = 0; i < 15 && !offer; i++) {
    const offers = await call('GET', '/api/driver/offers', driver);
    offer = (offers.data.offers || []).find((o) => (o.orderId || o.id) === orderId);
    if (!offer) { await ping(); await sleep(1000); }
  }
  check('driver receives the offer', Boolean(offer));
  if (offer) check('offer says the customer declared no prohibited items', offer.goodsDeclared === true, offer);
  if (offer) check('offer shows fare and addresses', Number(offer.estimatedFare || offer.fare || offer.driverEarning || 0) > 0 && (offer.pickupAddress || offer.pickup), offer);

  // Customer view before acceptance carries both codes.
  let view = await call('GET', `/api/trips/${orderId}`, customer);
  const pickupOtp = view.data.trip && view.data.trip.pickupOtp;
  const deliveryOtp = view.data.trip && view.data.trip.deliveryOtp;
  check('customer sees pickup and delivery codes', /^\d{4,6}$/.test(String(pickupOtp)) && /^\d{4,6}$/.test(String(deliveryOtp)), view.data.trip);

  const step = async (action, extra = {}) => {
    const r = await call('POST', `/api/orders/${action}`, driver, { orderId, idempotencyKey: key(action), ...extra });
    return r;
  };
  const expectStep = async (label, action, extra, wantStatus) => {
    const r = await step(action, extra);
    const status = r.data && (r.data.trip || r.data.order || {}).status;
    check(label, r.status < 300 && r.data.success !== false && (!wantStatus || status === wantStatus), { http: r.status, status, body: r.data });
    return r;
  };

  await expectStep('driver accepts', 'accept', {}, 'DRIVER_ACCEPTED');
  view = await call('GET', `/api/trips/${orderId}`, customer);
  check('customer sees the driver after acceptance', view.data.trip && (view.data.trip.driverName || (view.data.trip.driver && view.data.trip.driver.name)), view.data.trip);
  const profileOnTrip = await call('GET', '/api/driver/profile', driver);
  check('driver shows as on a trip after accepting', String((profileOnTrip.data.profile || profileOnTrip.data).status) === 'ON_TRIP', (profileOnTrip.data.profile || profileOnTrip.data).status);

  await expectStep('driver starts towards pickup', 'start-arriving', {}, 'DRIVER_ARRIVING');
  here = { lat: PICKUP.lat + 0.0002, lng: PICKUP.lng + 0.0002 };
  await ping('ON_TRIP', orderId);
  await expectStep('driver arrives at pickup', 'arrived-pickup', { metadata: { lat: here.lat, lng: here.lng } }, 'DRIVER_AT_PICKUP');
  const wrong = await step('confirm-pickup', { otp: pickupOtp === '0000' ? '1111' : '0000' });
  check('wrong pickup code is refused', wrong.status >= 400, wrong.data);
  await expectStep('right pickup code after a wrong one is accepted', 'confirm-pickup', { otp: String(pickupOtp) }, 'PICKUP_CONFIRMED');
  await expectStep('driver starts the trip', 'start-transit', {}, 'IN_TRANSIT');
  here = { lat: DROP.lat + 0.0002, lng: DROP.lng + 0.0002 };
  await ping('ON_TRIP', orderId);
  await expectStep('driver arrives at drop', 'arrived-dropoff', { metadata: { lat: here.lat, lng: here.lng } }, 'DRIVER_AT_DROPOFF');
  await expectStep('delivery code completes the order', 'complete', { otp: String(deliveryOtp) }, 'DELIVERED');

  // Afterwards: every side sees the same finished order.
  view = await call('GET', `/api/trips/${orderId}`, customer);
  check('customer sees Delivered', view.data.trip && view.data.trip.status === 'DELIVERED', view.data.trip && view.data.trip.status);
  const hist = await call('GET', '/api/trips/history?status=COMPLETED', customer);
  check('order is in customer history (Delivered)', JSON.stringify(hist.data).includes(orderId), hist.data);
  const prof = await call('GET', '/api/driver/profile', driver);
  const p = prof.data.profile || prof.data.driver || prof.data;
  check('driver is free again after delivery', ['ONLINE', 'AVAILABLE'].includes(String(p.status)), p.status);
  check('driver trip count went up', Number(p.today_trips || p.todayTrips || p.totalTrips || p.total_trips || 0) >= 1, p);
  check('driver earnings went up', Number(p.today_earnings || p.todayEarnings || p.totalEarnings || p.total_earnings || 0) > 0, p);
  const wallet = await call('GET', '/api/driver/wallet', driver);
  check('driver wallet reflects the trip', wallet.status < 300, wallet.data);
  console.log('      driver wallet', JSON.stringify(wallet.data).slice(0, 300));
  if (payment === 'WALLET') {
    const cw = await call('GET', '/api/customer/wallet', customer);
    const w = cw.data.wallet || cw.data;
    const bal = Number(w.balance ?? w.available ?? w.balanceRupees);
    const fare = Number(view.data.trip.totalFare || view.data.trip.fare);
    check('customer wallet charged exactly the fare', Math.abs((2000 - bal) - fare) < 0.01, { balance: bal, fare, wallet: w });
  }
  // A wallet customer tips the driver: all of it reaches his earnings, once, and he sees it.
  if (payment === 'WALLET') {
    const dBefore = Number((await call('GET', '/api/driver/wallet', driver)).data.wallet.withdrawable);
    const cBefore = Number((await call('GET', '/api/customer/wallet', customer)).data.wallet.balance);
    const tip = await call('POST', '/api/customer/trips/tip', customer, { trip_id: orderId, amount: 30 });
    check('tip accepted', tip.status === 200 && tip.data.success === true, tip.data);
    const dAfter = Number((await call('GET', '/api/driver/wallet', driver)).data.wallet.withdrawable);
    const cAfter = Number((await call('GET', '/api/customer/wallet', customer)).data.wallet.balance);
    check('driver earnings rose by the whole tip', Math.abs(dAfter - dBefore - 30) < 0.01, { dBefore, dAfter });
    check('customer wallet fell by the tip', Math.abs(cBefore - cAfter - 30) < 0.01, { cBefore, cAfter });
    const again = await call('POST', '/api/customer/trips/tip', customer, { trip_id: orderId, amount: 30 });
    check('same tip again changes nothing', again.status === 200 && again.data.idempotentReplay === true && Math.abs(Number((await call('GET', '/api/driver/wallet', driver)).data.wallet.withdrawable) - dAfter) < 0.01, again.data);
    check('a different second tip is refused', (await call('POST', '/api/customer/trips/tip', customer, { trip_id: orderId, amount: 50 })).status === 409);
    const earn = await call('GET', '/api/driver/earnings?days=7', driver);
    const row = (earn.data.earnings.trips || []).find(t => t.tripId === orderId);
    check('driver Trips shows the tip', row && row.tip === 30 && earn.data.earnings.today.tips === 30, row);
    const histAfter = await call('GET', '/api/trips/history?status=COMPLETED', customer);
    const mine = (histAfter.data.trips || []).find(t => t.id === orderId);
    check('customer history carries the tip', mine && mine.tip && mine.tip.amountPaise === 3000, mine && mine.tip);
  }
  // The customer rates the driver: once per trip, and the driver's score moves.
  {
    const rate = await call('POST', '/api/customer/trips/rating', customer, { trip_id: orderId, rating: 5, tags: ['Polite', 'On time'], comment: 'Smooth delivery' });
    check('rating accepted', rate.status === 200 && rate.data.success === true && rate.data.rating === 5, rate.data);
    const again = await call('POST', '/api/customer/trips/rating', customer, { trip_id: orderId, rating: 5 });
    check('same rating again is a retry', again.status === 200 && again.data.alreadyRated === true, again.data);
    check('a different second rating is refused', (await call('POST', '/api/customer/trips/rating', customer, { trip_id: orderId, rating: 2 })).status === 409);
    check('a bad rating is refused', (await call('POST', '/api/customer/trips/rating', customer, { trip_id: orderId, rating: 9 })).status === 400);
    const histRated = await call('GET', '/api/trips/history?status=COMPLETED', customer);
    const rated = (histRated.data.trips || []).find(t => t.id === orderId);
    check('customer history carries the rating', rated && rated.customerRating && rated.customerRating.rating === 5, rated && rated.customerRating);
  }
  const adminTrip = await call('GET', `/api/admin/trips/${orderId}`, admin);
  const adminAll = adminTrip.status < 300 ? adminTrip : await call('GET', '/api/admin/trips?status=DELIVERED', admin);
  check('admin sees the delivered order', JSON.stringify(adminAll.data).includes(orderId), { http: adminAll.status, body: adminAll.data });
  const audit = await call('GET', `/api/orders/audit?orderId=${orderId}`, admin);
  check('order history (audit) recorded', audit.status < 300, audit.data);

  console.log(failures ? `\n${failures} step(s) failed` : '\nAll steps passed');
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
