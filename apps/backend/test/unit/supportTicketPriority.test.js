const test = require('node:test');
const assert = require('node:assert');
const db = require('../../src/db/database');

function make(extra) {
  return db.createSupportTicket({ customerId: 'usr_prio_test', customerName: 'Prio Test', customerPhone: '+910000000000', subject: 'Priority check', ...extra });
}

test('a general question is NORMAL priority', () => {
  assert.strictEqual(make({ category: 'Something else' }).priority, 'NORMAL');
});

test('a problem with an order, money or a driver is HIGH priority', () => {
  for (const category of ['Problem with an order', 'Payment or wallet', 'Parcel damaged or missing', 'Driver behaviour', 'Call back request', 'Account or sign-in']) {
    assert.strictEqual(make({ category }).priority, 'HIGH', category);
  }
});

test('anything tied to an order is HIGH, and an explicit priority is kept', () => {
  assert.strictEqual(make({ category: 'Something else', tripId: 'ORD-1' }).priority, 'HIGH');
  assert.strictEqual(make({ category: 'Driver behaviour', priority: 'LOW' }).priority, 'LOW');
});
