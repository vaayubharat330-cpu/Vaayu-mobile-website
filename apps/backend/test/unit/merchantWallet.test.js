process.env.NODE_ENV = 'test';
process.env.ENABLE_DEV_REDIS = 'false';
const test = require('node:test');
const assert = require('node:assert/strict');
const db = require('../../src/db/database');

const bal = (id) => db.getMerchants().find((m) => m.id === id).walletBalance;
const fresh = (name, phone, money) => {
  const m = db.createMerchant({ businessName: name, phone });
  db.getMerchants().find((x) => x.id === m.id).registrationFee = null;
  if (money) db.creditMerchantWallet(m.id, money, { type: 'TOP_UP', referenceId: `t-${phone}` });
  return m;
};

test('a new business starts with an empty wallet and no credit line', () => {
  const m = db.createMerchant({ businessName: 'Wallet Start Co', phone: '9000000070' });
  assert.equal(m.walletBalance, 0);
  assert.equal(m.creditLimit, undefined);
  assert.equal(m.creditUsed, undefined);
});

test('a booking is refused when the wallet cannot pay for it, and nothing is booked', () => {
  const m = fresh('Wallet Short Co', '9000000071', 300);
  const run = db.createBatchBookings(m.id, [{ pickupAddress: 'A street', dropAddress: 'B street', fare: 400 }]);
  assert.equal(run.success, false);
  assert.equal(run.code, 'INSUFFICIENT_WALLET');
  assert.equal(bal(m.id), 300);
});

test('a booking is paid from the wallet; a cancelled order puts its fare back, once', () => {
  const m = fresh('Wallet Pay Co', '9000000072', 2000);
  const run = db.createBatchBookings(m.id, [
    { pickupAddress: 'A street', dropAddress: 'B street', fare: 400 },
    { pickupAddress: 'C street', dropAddress: 'D street', fare: 250 }
  ]);
  assert.equal(run.success, true);
  assert.equal(run.trips[0].paymentMode, 'BUSINESS_WALLET');
  assert.equal(bal(m.id), 1350);
  const [first, second] = run.trips;
  assert.deepEqual(db.releaseMerchantCredit(first.id), { released: true, amount: 400 });
  assert.equal(bal(m.id), 1750);
  assert.deepEqual(db.releaseMerchantCredit(first.id), { released: false, amount: 0 });
  assert.equal(bal(m.id), 1750);
  assert.equal(db.releaseMerchantCredit(second.id).released, true);
  assert.equal(bal(m.id), 2000);
  const w = db.getMerchantWallet(m.id);
  assert.equal(w.balance, 2000);
  assert.deepEqual(w.transactions.map((t) => t.type).sort(), ['ORDER_PAYMENT', 'ORDER_PAYMENT', 'ORDER_REFUND', 'ORDER_REFUND', 'TOP_UP']);
});

test('adding money twice with the same reference counts once', () => {
  const m = fresh('Wallet Replay Co', '9000000073', 0);
  assert.equal(db.creditMerchantWallet(m.id, 500, { type: 'TOP_UP', referenceId: 'same' }).balance, 500);
  const again = db.creditMerchantWallet(m.id, 500, { type: 'TOP_UP', referenceId: 'same' });
  assert.equal(again.replay, true);
  assert.equal(bal(m.id), 500);
  assert.equal(db.creditMerchantWallet(m.id, 0, {}).success, false);
});

test('unknown orders are left alone', () => {
  assert.deepEqual(db.releaseMerchantCredit('no_such_order'), { released: false, amount: 0 });
});

test('a new business pays the Rs 250 registration fee once, on its first booking', () => {
  const m = db.createMerchant({ businessName: 'Reg Fee Test Co', phone: '9000000078' });
  db.creditMerchantWallet(m.id, 5000, { type: 'TOP_UP', referenceId: 'reg-fee' });
  assert.equal(m.registrationFee.rupees, 250);
  assert.equal(m.registrationFee.status, 'DUE');
  const run = db.createBatchBookings(m.id, [
    { pickupAddress: 'A', dropAddress: 'B', fare: 400, fareBreakdown: { driverFare: 360, platformFee: 10 } },
    { pickupAddress: 'C', dropAddress: 'D', fare: 300 }
  ]);
  assert.equal(run.success, true);
  assert.equal(run.trips[0].totalFare, 650);
  assert.equal(run.trips[0].fareBreakdown.businessRegistrationFee, 250);
  assert.equal(run.trips[1].totalFare, 300);
  const again = db.createBatchBookings(m.id, [{ pickupAddress: 'E', dropAddress: 'F', fare: 200 }]);
  assert.equal(again.trips[0].totalFare, 200, 'charged only once');
  const { splitTripPaise } = require('../../src/services/pricing/basicFareSplit');
  const split = splitTripPaise(run.trips[0]);
  assert.equal(split.driverNetPaise, 36000, 'the fee never goes to the driver');
  db.releaseMerchantCredit(run.trips[0].id);
  assert.equal(db.getMerchants().find((x) => x.id === m.id).registrationFee.status, 'DUE');
});
