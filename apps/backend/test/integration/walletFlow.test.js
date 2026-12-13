const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const dotenv = require(path.join(__dirname, '..', '..', 'node_modules', 'dotenv'));
const jwt = require(path.join(__dirname, '..', '..', 'node_modules', 'jsonwebtoken'));
const { Pool } = require(path.join(__dirname, '..', '..', 'node_modules', 'pg'));

const envFile = path.resolve(__dirname, '..', '..', '.env');
const parsed = fs.existsSync(envFile) ? dotenv.parse(fs.readFileSync(envFile)) : {};
const secret = process.env.VAAYU_TEST_JWT_SECRET || parsed.JWT_SECRET || '';
const { clearOpenOrders } = require('../helpers/clearOpenOrders');
const base = process.env.VAAYU_TEST_BASE || 'http://127.0.0.1:4000';
const databaseUrl = process.env.DATABASE_URL || parsed.DATABASE_URL || '';

const token = user => jwt.sign({ ...user, city: 'Hyderabad' }, secret, { algorithm: 'HS256', expiresIn: 600 });

async function request(method, url, auth, body) {
  const options = { method, headers: { Authorization: `Bearer ${auth}` } };
  if (body !== undefined) { options.headers['Content-Type'] = 'application/json'; options.body = JSON.stringify(body); }
  const res = await fetch(base + url, options);
  const text = await res.text();
  let data = null;
  try { data = JSON.parse(text); } catch (_) { data = { raw: text }; }
  return { status: res.status, data };
}

async function readTrip(tripId) {
  const pool = new Pool({ connectionString: databaseUrl, max: 1 });
  try {
    const { rows } = await pool.query("SELECT data FROM vaayu_records WHERE collection='trips' AND record_key=$1", [`id:${tripId}`]);
    return rows[0] && rows[0].data;
  } finally { await pool.end(); }
}

const paise = rupees => Math.round(Number(rupees) * 100);

// The in-app wallet stands in for a real payment provider. Every step must move money in the
// ledger exactly as a real provider would: top-up, hold at booking, settle on delivery, refund
// on cancel, driver payout held -> approved (simulated transfer) or rejected (returned).
test('Wallet: top-up, pay, settle to driver, payout, refund, goodwill credit', async () => {
  assert.ok(secret.length >= 32, 'JWT secret must be at least 32 chars');
  assert.ok(databaseUrl, 'DATABASE_URL is required');
  const suffix = String(Math.floor(10000 + Math.random() * 90000));
  const admin = token({ id: 'adm_wallet', name: 'Wallet Admin', phone: '9999955555', role: 'ADMIN' });
  // A real customer, signed up through the normal OTP flow (OTP console in development).
  const phone = '98444' + suffix;
  const sent = await fetch(base + '/api/auth/send-otp', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ phone, isSignUp: true, name: 'Wallet Customer' }) }).then(x => x.json());
  assert.equal(sent.success, true, JSON.stringify(sent));
  const console_ = await request('GET', '/api/admin/otp/requests', admin);
  const code = console_.data.requests.find(q => q.id === sent.challengeId).code;
  const verified = await fetch(base + '/api/auth/verify-otp', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ phone, otp: code, isSignUp: true, name: 'Wallet Customer' }) }).then(x => x.json());
  assert.ok(verified.token && verified.user, JSON.stringify(verified));
  const customerId = verified.user.id;
  const customer = verified.token;

  // ---- Customer wallet starts empty; top-up validation.
  let w = await request('GET', '/api/customer/wallet', customer);
  assert.equal(w.status, 200, JSON.stringify(w.data));
  assert.equal(w.data.wallet.balance, 0);
  assert.equal(w.data.wallet.gateway, 'SIMULATED');
  assert.equal((await request('POST', '/api/customer/wallet/top-up', customer, { amount: 5, idempotencyKey: `tu-small-${suffix}` })).status, 400, 'Below ₹10 must be refused');
  assert.equal((await request('POST', '/api/customer/wallet/top-up', customer, { amount: 20000, idempotencyKey: `tu-big-${suffix}` })).status, 400, 'Above ₹10,000 must be refused');
  assert.equal((await request('POST', '/api/customer/wallet/top-up', customer, { amount: 100 })).status, 400, 'An idempotency key is required');
  assert.equal((await request('POST', '/api/customer/wallet/top-up', customer, { amount: 10.555, idempotencyKey: `tu-frac-${suffix}` })).status, 400, 'More than 2 decimals must be refused');

  let r = await request('POST', '/api/customer/wallet/top-up', customer, { amount: 10, idempotencyKey: `tu-1-${suffix}` });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal(r.data.balance, 10);
  r = await request('POST', '/api/customer/wallet/top-up', customer, { amount: 10, idempotencyKey: `tu-1-${suffix}` });
  assert.equal(r.status, 200);
  assert.equal(r.data.balance, 10, 'Replaying a top-up must not credit twice');

  // ---- Driver ready at pickup.
  const created = await request('POST', '/api/admin/drivers/create', admin, {
    name: 'Wallet Driver', phone: '91333' + suffix, vehicleId: 'v_3w', vehicleNumber: 'TS09WL' + suffix.slice(0, 4), city: 'Hyderabad'
  });
  assert.equal(created.status, 201, JSON.stringify(created.data));
  const driver = created.data.driver;
  assert.equal((await request('POST', '/api/admin/drivers/update-kyc', admin, { driverId: driver.id, kycStatus: 'APPROVED' })).status, 200);
  const driverToken = token({ id: driver.userId, name: driver.name, phone: driver.phone, role: 'DRIVER' });
  // Own pickup point for this run, so this test's driver is the nearest one (other test drivers stay online elsewhere).
  const pickup = { lat: Number((17.36 + Math.random() * 0.05).toFixed(5)), lng: Number((78.44 + Math.random() * 0.05).toFixed(5)) };
  const drop = { lat: 17.4400, lng: 78.3489 };
  await clearOpenOrders();
  assert.equal((await request('POST', '/api/driver/update', driverToken, { driver_id: driver.id, status: 'ONLINE', ...pickup })).status, 200);
  assert.equal((await request('POST', '/api/driver/location/update', driverToken, { driverId: driver.id, ...pickup, speed: 0, bearing: 0 })).status, 200);

  // ---- Not enough balance: clear refusal; the same booking key works after topping up.
  const bookingBody = {
    pickupLat: pickup.lat, pickupLng: pickup.lng, dropLat: drop.lat, dropLng: drop.lng,
    pickupAddress: 'Abids, Hyderabad', dropAddress: 'Hitec City, Hyderabad', vehicleId: 'v_3w',
    paymentMethod: 'WALLET', idempotencyKey: `wallet-book-${suffix}`
  };
  let booking = await request('POST', '/api/trips/create', customer, bookingBody);
  assert.equal(booking.status, 402, JSON.stringify(booking.data));
  assert.equal(booking.data.error.code, 'INSUFFICIENT_WALLET_BALANCE');
  assert.equal(booking.data.error.walletBalance, 10);
  assert.equal((await request('POST', '/api/customer/wallet/top-up', customer, { amount: 2000, idempotencyKey: `tu-2-${suffix}` })).status, 200);
  booking = await request('POST', '/api/trips/create', customer, bookingBody);
  assert.equal(booking.status, 200, `Retry with the same key after top-up must succeed: ${JSON.stringify(booking.data)}`);
  const tripId = booking.data.trip.id;
  const fare = Number(booking.data.trip.totalFare);
  w = await request('GET', '/api/customer/wallet', customer);
  assert.equal(paise(w.data.wallet.balance), paise(2010) - paise(fare), 'Fare must be held from the wallet at booking');
  assert.ok(w.data.wallet.transactions.some(t => t.amountPaise === -paise(fare)), 'Statement must show the fare hold');
  const profile = await request('GET', '/api/customer/profile', customer);
  assert.equal(paise(profile.data.profile.walletBalance), paise(w.data.wallet.balance), 'Profile balance must come from the ledger');

  // ---- Deliver; the driver's earnings are fare minus 10% commission minus 18% GST on it.
  const step = (action, extra = {}) => request('POST', `/api/orders/${action}`, driverToken, { orderId: tripId, idempotencyKey: `wallet-${action}-${tripId}`, ...extra });
  const stored = await readTrip(tripId);
  for (const a of ['accept', 'start-arriving', 'arrived-pickup']) assert.equal((await step(a)).status, 200, a);
  assert.equal((await step('confirm-pickup', { otp: String(stored.pickupOtp) })).status, 200);
  assert.equal((await step('start-transit')).status, 200);
  assert.equal((await request('POST', '/api/driver/location/update', driverToken, { driverId: driver.id, ...drop, speed: 0, bearing: 0, bypassSpeedFilter: true })).status, 200);
  assert.equal((await step('arrived-dropoff')).status, 200);
  const done = await step('complete', { otp: String(stored.deliveryOtp) });
  assert.equal(done.status, 200, JSON.stringify(done.data));
  assert.equal(done.data.paymentSettlement && done.data.paymentSettlement.success, true, 'Wallet trip must settle on delivery');

  const farePaise = paise(fare);
  // The split follows the trip's own fee breakdown (per-vehicle pricing), the same rule the server settles by.
  const { splitTripPaise } = require('../../src/services/pricing/basicFareSplit');
  const expectedSplit = splitTripPaise(booking.data.trip, farePaise);
  const commission = expectedSplit.commissionPaise;
  const gst = expectedSplit.gstPaise;
  const net = expectedSplit.driverNetPaise;
  let dw = await request('GET', '/api/driver/wallet', driverToken);
  assert.equal(dw.status, 200, JSON.stringify(dw.data));
  assert.equal(dw.data.wallet.withdrawablePaise, net, 'Driver earnings must be fare - commission - GST');
  const driverProfile = await request('GET', `/api/driver/profile?id=${driver.id}`, driverToken);
  const todayEarnings = Number((driverProfile.data.driver || driverProfile.data).todayEarnings);
  assert.equal(paise(todayEarnings), net, 'Recorded earnings must match the ledger (no commission-free figure)');

  // ---- Earnings by day for the driver app: the wallet trip shows what the ledger credited, not the fare.
  const earn = await request('GET', '/api/driver/earnings?days=7', driverToken);
  assert.equal(earn.status, 200, JSON.stringify(earn.data));
  const e = earn.data.earnings;
  assert.equal(e.days.length, 7);
  assert.equal(e.today.trips, 1);
  assert.equal(paise(e.today.walletEarnings), net, 'Today shows the credited amount after commission and GST');
  assert.equal(e.today.cashCollected, 0);
  const row = e.trips.find(t => t.tripId === tripId);
  assert.ok(row, 'The delivered trip is listed');
  assert.equal(row.paymentMethod, 'WALLET');
  assert.equal(paise(row.earned), net);
  assert.equal(paise(row.fare), farePaise);
  assert.equal((await request('GET', '/api/driver/earnings', customer)).status, 403, 'Customers cannot read driver earnings');

  // ---- Payouts: over-balance refused; rejected payout returns money; approved payout pays out.
  const tooMuch = await request('POST', '/api/driver/wallet/withdraw', driverToken, { amount: net / 100 + 1, upiId: 'wallet.driver@okbank', idempotencyKey: `po-over-${suffix}` });
  assert.equal(tooMuch.status, 402, JSON.stringify(tooMuch.data));
  assert.equal((await request('POST', '/api/driver/wallet/withdraw', driverToken, { amount: 100, upiId: 'not-a-upi', idempotencyKey: `po-bad-${suffix}` })).status, 400);

  const first = await request('POST', '/api/driver/wallet/withdraw', driverToken, { amount: 100, upiId: 'wallet.driver@okbank', idempotencyKey: `po-1-${suffix}` });
  assert.equal(first.status, 201, JSON.stringify(first.data));
  dw = await request('GET', '/api/driver/wallet', driverToken);
  assert.equal(dw.data.wallet.withdrawablePaise, net - 10000, 'A payout request must hold the money at once');
  const rejected = await request('POST', '/api/admin/payouts/approve', admin, { payoutId: first.data.payout.id, action: 'REJECT', notes: 'Test reject' });
  assert.equal(rejected.status, 200, JSON.stringify(rejected.data));
  assert.equal(rejected.data.payout.status, 'REJECTED');
  dw = await request('GET', '/api/driver/wallet', driverToken);
  assert.equal(dw.data.wallet.withdrawablePaise, net, 'A rejected payout must return the money');
  assert.equal((await request('POST', '/api/admin/payouts/approve', admin, { payoutId: first.data.payout.id, action: 'APPROVE' })).status, 409, 'A reviewed payout cannot be reviewed again');

  const second = await request('POST', '/api/driver/wallet/withdraw', driverToken, { amount: 100, upiId: 'wallet.driver@okbank', idempotencyKey: `po-2-${suffix}` });
  assert.equal(second.status, 201);
  const replay = await request('POST', '/api/driver/wallet/withdraw', driverToken, { amount: 100, upiId: 'wallet.driver@okbank', idempotencyKey: `po-2-${suffix}` });
  assert.equal(replay.data.idempotentReplay, true, 'Retrying a payout request must not hold money twice');
  const approved = await request('POST', '/api/admin/payouts/approve', admin, { payoutId: second.data.payout.id, action: 'APPROVE' });
  assert.equal(approved.status, 200, JSON.stringify(approved.data));
  assert.equal(approved.data.payout.status, 'PAID');
  assert.match(approved.data.payout.transactionId, /^SIMTXN_/);
  // The legacy payout list is scoped to the caller: a driver sees only their own payouts.
  const ownList = await request('GET', '/api/payouts', driverToken);
  assert.equal(ownList.status, 200);
  assert.ok(Array.isArray(ownList.data) && ownList.data.length > 0, 'driver must see own payouts');
  assert.ok(ownList.data.every(p => p.driverId === driver.id), 'driver must never see another driver\'s payouts');
  dw = await request('GET', '/api/driver/wallet', driverToken);
  assert.equal(dw.data.wallet.withdrawablePaise, net - 10000);

  // ---- Cancel before pickup refunds the wallet in full.
  const beforeSecond = paise((await request('GET', '/api/customer/wallet', customer)).data.wallet.balance);
  const b2 = await request('POST', '/api/trips/create', customer, { ...bookingBody, idempotencyKey: `wallet-book-2-${suffix}` });
  assert.equal(b2.status, 200, JSON.stringify(b2.data));
  const fare2 = paise(b2.data.trip.totalFare);
  assert.equal(paise((await request('GET', '/api/customer/wallet', customer)).data.wallet.balance), beforeSecond - fare2);
  const cancel = await request('POST', '/api/orders/cancel', customer, { orderId: b2.data.trip.id, reason: 'Changed plans', idempotencyKey: `wallet-cancel-${suffix}` });
  assert.equal(cancel.status, 200, JSON.stringify(cancel.data));
  assert.equal(paise((await request('GET', '/api/customer/wallet', customer)).data.wallet.balance), beforeSecond, 'Cancelling must refund the held fare');

  // ---- Support goodwill credit goes through the ledger.
  const credit = await request('POST', '/api/admin/customers/wallet-credit', admin, { customerId, amount: 50, reason: 'Late delivery goodwill', idempotencyKey: `gw-${suffix}` });
  assert.equal(credit.status, 200, JSON.stringify(credit.data));
  assert.equal(paise(credit.data.balance), beforeSecond + 5000);
  assert.equal((await request('POST', '/api/admin/customers/wallet-credit', admin, { customerId, amount: 50, reason: 'Late delivery goodwill', idempotencyKey: `gw-${suffix}` })).data.balance, credit.data.balance, 'Replaying a credit must not credit twice');
  const ws = await request('GET', '/api/customer/wallet', customer);
  assert.ok(ws.data.wallet.transactions.some(t => t.type === 'GOODWILL_CREDIT' && t.amountPaise === 5000), 'Statement must show the goodwill credit');

  // ---- The ledger still balances.
  const recon = await request('GET', '/api/admin/financial/reconciliation', admin);
  assert.equal(recon.status, 200, JSON.stringify(recon.data));
  const rec = recon.data.reconciliation || recon.data;
  const balanced = rec.isBalanced ?? rec.balanced ?? rec.ok ?? rec.healthy;
  assert.equal(balanced, true, `Ledger must balance: ${JSON.stringify(rec).slice(0, 400)}`);
});
