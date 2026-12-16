// Service fee a driver owes after cash orders: Vaayu's share only, piles up, capped at Rs 500.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { summarize, SERVICE_FEE_LIMIT_RUPEES } = require(path.join(__dirname, '..', '..', 'src', 'services', 'driverServiceFee'));

const cash = (id, fare, driverFare) => ({ id, status: 'DELIVERED', driver: { id: 'd1' }, totalFare: fare, paymentInfo: { paymentMethod: 'CASH' }, fareBreakdown: { total: fare, driverFare, platformFee: 0 } });

test('the limit is Rs 500', () => assert.equal(SERVICE_FEE_LIMIT_RUPEES, 500));

test('a Rs 1000 cash order owes only the commission and GST, not the driver share', () => {
  const s = summarize({ id: 'd1' }, [{ id: 't1', status: 'DELIVERED', driver: { id: 'd1' }, totalFare: 1000, paymentInfo: { paymentMethod: 'CASH' } }]);
  assert.ok(s.owed > 0 && s.owed < 500, `owed ${s.owed}`);
  assert.equal(s.canOwe, 500 - s.owed);
  assert.equal(s.atLimit, false);
});

test('fees pile up over many cash orders and stop at the limit', () => {
  const trips = Array.from({ length: 40 }, (_, i) => ({ id: 't' + i, status: 'DELIVERED', driver: { id: 'd1' }, totalFare: 1000, paymentInfo: { paymentMethod: 'CASH' } }));
  const s = summarize({ id: 'd1' }, trips);
  assert.ok(s.owed >= 500);
  assert.equal(s.canOwe, 0);
  assert.equal(s.atLimit, true);
});

test('wallet orders, other drivers and unfinished orders owe nothing; payments reduce what is owed', () => {
  const wallet = { id: 'w', status: 'DELIVERED', driver: { id: 'd1' }, totalFare: 1000, paymentInfo: { paymentMethod: 'WALLET' } };
  const other = { id: 'o', status: 'DELIVERED', driver: { id: 'd2' }, totalFare: 1000, paymentInfo: { paymentMethod: 'CASH' } };
  const open = { id: 'p', status: 'IN_TRANSIT', driver: { id: 'd1' }, totalFare: 1000, paymentInfo: { paymentMethod: 'CASH' } };
  assert.equal(summarize({ id: 'd1' }, [wallet, other, open]).owed, 0);
  const one = [{ id: 't1', status: 'DELIVERED', driver: { id: 'd1' }, totalFare: 1000, paymentInfo: { paymentMethod: 'CASH' } }];
  const owed = summarize({ id: 'd1' }, one).owed;
  assert.equal(summarize({ id: 'd1', serviceFeePaidRupees: owed }, one).owed, 0);
});
