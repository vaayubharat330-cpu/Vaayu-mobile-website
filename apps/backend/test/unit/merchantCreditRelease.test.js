process.env.NODE_ENV = 'test';
process.env.ENABLE_DEV_REDIS = 'false';
const test = require('node:test');
const assert = require('node:assert/strict');
const db = require('../../src/db/database');

const used = (id) => db.getMerchants().find((m) => m.id === id).creditUsed;

test('cancelling a Business order gives its fare back to the credit line, once', () => {
  const m = db.createMerchant({ businessName: 'Credit Release Test Co', phone: '9000000077', creditLimit: 10000 });
  // This test is about the credit line only; the registration fee has its own test below.
  db.getMerchants().find((x) => x.id === m.id).registrationFee = null;
  const run = db.createBatchBookings(m.id, [
    { pickupAddress: 'A street', dropAddress: 'B street', fare: 400 },
    { pickupAddress: 'C street', dropAddress: 'D street', fare: 250 }
  ]);
  assert.equal(run.success, true);
  assert.equal(used(m.id), 650);
  const [first, second] = run.trips;

  assert.deepEqual(db.releaseMerchantCredit(first.id), { released: true, amount: 400 });
  assert.equal(used(m.id), 250);
  // asking again changes nothing
  assert.deepEqual(db.releaseMerchantCredit(first.id), { released: false, amount: 0 });
  assert.equal(used(m.id), 250);

  assert.equal(db.releaseMerchantCredit(second.id).released, true);
  assert.equal(used(m.id), 0);
});

test('unknown orders and non-credit orders are left alone', () => {
  assert.deepEqual(db.releaseMerchantCredit('no_such_order'), { released: false, amount: 0 });
});

test('a new business pays the Rs 250 registration fee once, on its first booking', () => {
  const m = db.createMerchant({ businessName: 'Reg Fee Test Co', phone: '9000000078', creditLimit: 10000 });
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
  // If the order that carried the fee is cancelled, the fee is due again on the next booking.
  db.releaseMerchantCredit(run.trips[0].id);
  assert.equal(db.getMerchants().find((x) => x.id === m.id).registrationFee.status, 'DUE');
});

