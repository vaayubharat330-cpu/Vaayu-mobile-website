'use strict';
// Final bill at trip end: real waiting, stop waiting, changed stops, never below the quote, capped at 1.75x.
const test = require('node:test');
const assert = require('node:assert/strict');
const { computeVehicleFare } = require('../../src/services/pricing/fareRules');
const { computeFinalBill, stopWaitMinutes } = require('../../src/services/pricing/finalBill');

const CREATED = '2026-09-29T14:30:00+05:30';
function bookedTrip(extra = {}) {
  const q = computeVehicleFare({ id: 'v_ace' }, { distanceKm: 12, durationMin: 35 }, { pickupTimestamp: CREATED, stopsCount: (extra.intermediateStops || []).length });
  return {
    id: 'T1', vehicleId: 'v_ace', createdAt: CREATED, distanceKm: 12, durationMin: 35,
    pickupLat: 17.44, pickupLng: 78.39, dropLat: 17.39, dropLng: 78.48,
    fareBreakdown: { ...q, surgeMultiplier: 1 }, totalFare: q.totalFare, ...extra
  };
}

test('no extra waiting and the same stops: the quote stands', async () => {
  const bill = await computeFinalBill(bookedTrip({ waitingCharges: { pickup: { minutes: 10 }, drop: { minutes: 12 } } }));
  assert.equal(bill.applied, false);
});

test('long loading adds the waiting charge, and the shares still add up', async () => {
  const trip = bookedTrip({ waitingCharges: { pickup: { minutes: 30 }, drop: { minutes: 20 } } });
  const bill = await computeFinalBill(trip);
  assert.equal(bill.applied, true);
  assert.equal(bill.breakdown.waitingFee, 60, '50 min against 30 free, at Rs 3/min');
  assert.ok(bill.extra > 60, 'the waiting is on the driver fare, plus its GST');
  const b = bill.breakdown;
  assert.ok(Math.abs(b.driverFare + b.platformFee + b.platformFeeGst + b.fareGst + b.roundingAdjustment - b.totalFare) < 0.02);
  assert.equal(b.quotedTotalFare, trip.totalFare);
});

test('waiting at a stop is measured from the driver\'s arrival there; 3 minutes are free', () => {
  const trip = { milestones: { PICKUP_CONFIRMED: '2026-09-29T09:00:00Z' }, intermediateStops: [{ id: 's1', lat: 17.40, lng: 78.45, status: 'DONE', doneAt: '2026-09-29T09:30:00Z' }] };
  const history = [
    { lat: 17.43, lng: 78.40, timestampMs: Date.parse('2026-09-29T09:10:00Z') },
    { lat: 17.4001, lng: 78.4501, timestampMs: Date.parse('2026-09-29T09:20:00Z') },
  ];
  assert.equal(stopWaitMinutes(trip, history).total, 10);
});

test('an added stop re-prices the route', async () => {
  const trip = bookedTrip({ intermediateStops: [{ id: 's1', lat: 17.41, lng: 78.44, status: 'DONE' }] });
  trip.fareBreakdown.stopsCount = 0;
  const bill = await computeFinalBill(trip, { calculateRoute: async () => ({ distanceKm: 18, durationMin: 50 }) });
  assert.equal(bill.applied, true);
  assert.equal(bill.breakdown.finalBill.stopsChanged, true);
  assert.equal(bill.breakdown.finalBill.distanceKm, 18);
});

test('the final bill is capped at 1.75x the quote', async () => {
  const trip = bookedTrip();
  trip.fareBreakdown.stopsCount = 0;
  trip.intermediateStops = [{ id: 's1', lat: 17.41, lng: 78.44 }];
  const bill = await computeFinalBill(trip, { calculateRoute: async () => ({ distanceKm: 80, durationMin: 200 }) });
  assert.equal(bill.capped, true);
  assert.equal(bill.finalFare, Math.round(trip.totalFare * 1.75 * 100) / 100);
});
