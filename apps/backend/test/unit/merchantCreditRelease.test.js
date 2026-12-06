process.env.NODE_ENV = 'test';
process.env.ENABLE_DEV_REDIS = 'false';
const test = require('node:test');
const assert = require('node:assert/strict');
const db = require('../../src/db/database');

const used = (id) => db.getMerchants().find((m) => m.id === id).creditUsed;

test('cancelling a Business order gives its fare back to the credit line, once', () => {
  const m = db.createMerchant({ businessName: 'Credit Release Test Co', phone: '9000000077', creditLimit: 10000 });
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
