'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const P = require('../../src/services/orderPolicy');

const NOW = Date.parse('2026-12-05T10:00:00Z');
const ago = (min) => new Date(NOW - min * 60000).toISOString();
const trip = (status, extra = {}) => ({ status, totalFare: 400, vehicleId: 'v_ace', milestones: {}, ...extra });

test('cancellation fee is 10% of the fare, at least Rs 20 and at most Rs 100', () => {
  assert.equal(P.cancellationFee({ totalFare: 400 }), 40);
  assert.equal(P.cancellationFee({ totalFare: 90 }), 20);
  assert.equal(P.cancellationFee({ totalFare: 5000 }), 100);
  assert.equal(P.cancellationFee({ totalFare: 15 }), 15, 'never more than the fare');
  assert.equal(P.cancellationFee({ totalFare: 0 }), 0);
});

test('free before a driver accepts and for 3 minutes after', () => {
  for (const s of ['CREATED', 'SEARCHING_DRIVER', 'DRIVER_ASSIGNED']) assert.equal(P.customerCancellationQuote(trip(s), { now: NOW }).feeRupees, 0);
  const justAccepted = trip('DRIVER_ACCEPTED', { milestones: { DRIVER_ACCEPTED: ago(2) } });
  assert.equal(P.customerCancellationQuote(justAccepted, { now: NOW }).free, true);
  const later = trip('DRIVER_ARRIVING', { milestones: { DRIVER_ACCEPTED: ago(6) } });
  const q = P.customerCancellationQuote(later, { now: NOW });
  assert.equal(q.free, false);
  assert.equal(q.feeRupees, 25, "Ace base with no distance driven");
});

test('free when the driver is late, and when the driver asked the customer to cancel', () => {
  const late = trip('DRIVER_ARRIVING', { promisedPickupEtaMin: 8, milestones: { DRIVER_ACCEPTED: ago(20) } });
  assert.equal(P.customerCancellationQuote(late, { now: NOW }).free, true);
  const onTime = trip('DRIVER_ARRIVING', { promisedPickupEtaMin: 8, milestones: { DRIVER_ACCEPTED: ago(10) } });
  assert.equal(P.customerCancellationQuote(onTime, { now: NOW, reasonCode: 'DRIVER_LATE' }).free, false, 'claiming late is not enough');
  assert.equal(P.customerCancellationQuote(onTime, { now: NOW, reasonCode: 'DRIVER_ASKED_TO_CANCEL' }).free, true);
});

test('cancelling while the driver waits at pickup adds waiting beyond the free time', () => {
  const waiting = trip('DRIVER_AT_PICKUP', { milestones: { DRIVER_ACCEPTED: ago(40), DRIVER_AT_PICKUP: ago(30) } });
  const q = P.customerCancellationQuote(waiting, { now: NOW });
  assert.equal(q.waitingRupees, 25, '30 min at pickup, 20 free, Rs 2.5/min');
  assert.equal(q.feeRupees, 50, "Ace base 25 + waiting 25");
});

test('no cancelling from the app once the parcel is picked up', () => {
  for (const s of ['PICKUP_CONFIRMED', 'IN_TRANSIT', 'DRIVER_AT_DROPOFF', 'DELIVERED']) assert.equal(P.customerCancellationQuote(trip(s), { now: NOW }).allowed, false);
});

test('waiting charge: free time per vehicle, per-minute after, capped', () => {
  assert.equal(P.waitingCharge('v_2w', NOW - 4 * 60000, NOW).rupees, 0);
  assert.equal(P.waitingCharge('v_2w', NOW - 15 * 60000, NOW).rupees, 15);
  assert.equal(P.waitingCharge('v_2w', NOW - 300 * 60000, NOW).rupees, 60, 'capped');
  assert.equal(P.waitingCharge('v_unknown', NOW - 30 * 60000, NOW).chargeableMinutes, 10);
});

test('driver cancel: valid reason has no penalty and re-dispatches; no reason costs the driver', () => {
  const t = trip('DRIVER_ARRIVING', { milestones: { DRIVER_ACCEPTED: ago(5) } });
  const breakdown = P.driverCancellationOutcome(t, 'VEHICLE_BREAKDOWN', { now: NOW });
  assert.deepEqual([breakdown.allowed, breakdown.driverPenaltyRupees, breakdown.customerFeeRupees, breakdown.redispatch], [true, 0, 0, true]);
  const noReason = P.driverCancellationOutcome(t, 'OTHER', { now: NOW });
  assert.equal(noReason.driverPenaltyRupees, 40);
  assert.equal(noReason.redispatch, true);
});

test('sender no-show only after the full free wait at pickup, and the customer pays', () => {
  const early = trip('DRIVER_AT_PICKUP', { milestones: { DRIVER_AT_PICKUP: ago(5) } });
  assert.equal(P.driverCancellationOutcome(early, 'SENDER_NOT_AVAILABLE', { now: NOW }).allowed, false);
  const enRoute = trip('DRIVER_ARRIVING');
  assert.equal(P.driverCancellationOutcome(enRoute, 'SENDER_NOT_AVAILABLE', { now: NOW }).allowed, false);
  const waited = trip('DRIVER_AT_PICKUP', { milestones: { DRIVER_AT_PICKUP: ago(21) } });
  const o = P.driverCancellationOutcome(waited, 'SENDER_NOT_AVAILABLE', { now: NOW });
  assert.deepEqual([o.allowed, o.driverPenaltyRupees, o.customerFeeRupees, o.redispatch], [true, 0, 25, false]);
});

test('surge stays within 2x of the base fare', () => {
  assert.equal(P.clampSurge(3), 2);
  assert.equal(P.clampSurge(1.4), 1.4);
  assert.equal(P.clampSurge(0.5), 1);
  assert.equal(P.clampSurge('x'), 1);
});

test('cancel quote explains an order that is already cancelled or delivered', () => {
  const { customerCancellationQuote } = require('../../src/services/orderPolicy');
  assert.equal(customerCancellationQuote({ status: 'CANCELLED' }).why, 'This order is already cancelled.');
  assert.equal(customerCancellationQuote({ status: 'COMPLETED' }).why, 'This order has already been delivered.');
  assert.match(customerCancellationQuote({ status: 'IN_TRANSIT' }).why, /already with the driver/);
});

test('customer cancellation fee: vehicle base plus a rate per km already driven, up to the vehicle maximum', () => {
  assert.equal(P.customerCancellationFee({ totalFare: 262, vehicleId: 'v_ace' }, 0), 25);
  assert.equal(P.customerCancellationFee({ totalFare: 262, vehicleId: 'v_ace' }, 2.4), 49);
  assert.equal(P.customerCancellationFee({ totalFare: 262, vehicleId: 'v_ace' }, 30), 100, 'Ace maximum');
  assert.equal(P.customerCancellationFee({ totalFare: 120, vehicleId: 'v_2w' }, 3), 25);
  assert.equal(P.customerCancellationFee({ totalFare: 1236, vehicleId: 'v_17ft' }, 5), 150);
  assert.equal(P.customerCancellationFee({ totalFare: 20, vehicleId: 'v_17ft' }, 5), 20, 'never more than the fare');
});

test('cancel quote after the free window uses the distance driven and explains it', () => {
  const t = trip('DRIVER_ARRIVING', { totalFare: 262, milestones: { DRIVER_ACCEPTED: ago(10) }, promisedPickupEtaMin: 30 });
  const q = P.customerCancellationQuote(t, { reasonCode: 'CHANGE_OF_PLANS', now: NOW, approachKm: 1.5 });
  assert.equal(q.feeRupees, 40);
  assert.equal(q.approachKm, 1.5);
  assert.match(q.why, /1\.5 km/);
});

test('driver not responding or asking for more money: the customer pays nothing', () => {
  const t = trip('DRIVER_ARRIVING', { totalFare: 262, milestones: { DRIVER_ACCEPTED: ago(10) }, promisedPickupEtaMin: 30 });
  for (const code of ['DRIVER_NOT_RESPONDING', 'DRIVER_ASKED_MORE_MONEY']) {
    const q = P.customerCancellationQuote(t, { reasonCode: code, now: NOW, approachKm: 4 });
    assert.equal(q.free, true, code);
    assert.equal(q.feeRupees, 0, code);
    assert.ok(P.CUSTOMER_CANCEL_REASONS.find((r) => r.code === code).review, code);
  }
});

test('a cancelled order gives back the earlier cancellation fee it was carrying', () => {
  const dues = [{ id: 'a', collectedOnOrderId: 'ORD1' }, { id: 'b', collectedOnOrderId: 'ORD2' }, { id: 'c', collectedOnOrderId: null }];
  assert.equal(P.reopenDuesCollectedOn(dues, 'ORD1'), 1);
  assert.equal(dues[0].collectedOnOrderId, null);
  assert.equal(dues[1].collectedOnOrderId, 'ORD2', 'fees on other orders stay collected');
  assert.equal(P.reopenDuesCollectedOn(undefined, 'ORD1'), 0);
});
