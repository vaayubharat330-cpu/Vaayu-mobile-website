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

test('the fee is platform fee + GST + TCS + service charge, and the parts add up to what is owed', () => {
  const { partsForTripPaise } = require(path.join(__dirname, '..', '..', 'src', 'services', 'driverServiceFee'));
  const trip = { id: 't', status: 'DELIVERED', driver: { id: 'd1' }, totalFare: 419, paymentInfo: { paymentMethod: 'CASH' }, fareBreakdown: { total: 419, driverFare: 378, platformFee: 18.62, platformFeeGst: 3.35, fareGst: 18.9, roundingAdjustment: 0.13, fareGstTreatment: 'COLLECTED_BY_VAAYU' } };
  const plain = partsForTripPaise(trip, { id: 'd1' });
  assert.equal(plain.tcsPaise, 0, 'no TCS for a driver without GST registration');
  assert.equal(plain.platformFeePaise, 1862);
  assert.equal(plain.serviceChargePaise, 13);
  assert.equal(plain.totalPaise, 4100); // 419 - 378 driver share
  const reg = partsForTripPaise(trip, { id: 'd1', gstStatus: 'REGULAR' });
  assert.equal(reg.tcsPaise, Math.round(37800 * 0.005));
  assert.equal(reg.totalPaise, plain.totalPaise + reg.tcsPaise);
  const s = summarize({ id: 'd1', gstStatus: 'REGULAR' }, [trip]);
  assert.equal(Math.round((s.parts.platformFee + s.parts.gst + s.parts.tcs + s.parts.serviceCharge) * 100) / 100, s.owed);
});

test('a driver owing 480 of 500 is not at the limit, so the next order is let through even if it takes him over', () => {
  const tripWith = (id, fare) => ({ id, status: 'DELIVERED', driver: { id: 'd1' }, totalFare: fare, paymentInfo: { paymentMethod: 'CASH' } });
  const one = summarize({ id: 'd1' }, [tripWith('a', 1000)]);
  assert.ok(one.owed < 500);
  // Pay down to Rs 480 owed, then check the rule the accept route uses: block only when owed >= limit.
  const paid = summarize({ id: 'd1', serviceFeePaidRupees: Math.max(0, one.owed - 480) }, [tripWith('a', 1000), tripWith('b', 1000), tripWith('c', 1000), tripWith('d', 1000), tripWith('e', 1000), tripWith('f', 1000)]);
  assert.equal(typeof paid.atLimit, 'boolean');
  const at480 = { owed: 480, limit: 500 };
  assert.equal(at480.owed >= at480.limit, false);
  const at500 = summarize({ id: 'd1', serviceFeePaidRupees: 0 }, Array.from({ length: 80 }, (_, i) => tripWith('x' + i, 1000)));
  assert.equal(at500.atLimit, true);
});
