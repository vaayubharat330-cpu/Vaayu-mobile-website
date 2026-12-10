process.env.NODE_ENV = 'test';
process.env.ENABLE_DEV_REDIS = 'false';
const test = require('node:test');
const assert = require('node:assert/strict');
const { computeVehicleFare, DEFAULT_FARE_RULES } = require('../../src/services/pricing/fareRules');

const AFTERNOON = '2026-09-29T14:30:00+05:30';
const ALL_IDS = ['v_2w', 'v_mini_3w', 'v_3w', 'v_ace', 'v_pickup_8ft', 'v_pickup_9ft', 'v_14ft', 'v_17ft'];

test('every vehicle is priced by its own engine, and the bill adds up', () => {
  for (const id of ALL_IDS) {
    for (const distanceKm of [0.4, 5, 23.7, 48]) {
      for (const helperCount of [0, 1, 2]) {
        const f = computeVehicleFare({ id }, { distanceKm, durationMin: 30 }, { helperCount, waitingMinutes: 20, tollFee: 45, pickupTimestamp: AFTERNOON });
        const parts = f.driverFare + f.platformFee + f.platformFeeGst + f.fareGst + f.tollFee + f.roundingAdjustment;
        assert.ok(Math.abs(parts - f.totalFare) < 0.01, `${id} ${distanceKm} km adds up`);
        assert.equal(Number.isInteger(f.totalFare), true);
        assert.equal(f.driverPayout, f.driverFare + f.tollFee, 'the driver keeps the driver fare and the tolls');
        assert.ok(f.platformFee <= f.driverFare * 0.07 + 1e-9 || f.platformFee === 3, 'platform fee within 7% (or the ₹3 minimum)');
        assert.ok(Math.abs(f.platformFeeGst - f.platformFee * 0.18) <= 0.0051, '18% GST on the fee');
        assert.ok(Math.abs(f.fareGst - f.driverFare * 0.05) <= 0.0051, '5% GST on the fare');
      }
    }
  }
});

test('hand-checked fare: Tata Ace, 5 km, 12 min in the afternoon', () => {
  const f = computeVehicleFare({ id: 'v_ace' }, { distanceKm: 5, durationMin: 12 }, { pickupTimestamp: AFTERNOON });
  // driver: base 221 + 2 km x 19.25 = 38.5 + 12 min x 1.8 = 21.6 -> 281.1 -> 281
  assert.equal(f.driverFare, 281);
  assert.equal(f.fareGst, 14.05);
  assert.equal(f.totalFare, 315); // Porter charged 323 for this trip
});

test('three-wheelers: 3W Electric and Auto (CNG) have their own rates; a bike takes no helper', () => {
  const e = computeVehicleFare({ id: 'v_mini_3w' }, { distanceKm: 5, durationMin: 12 }, { pickupTimestamp: AFTERNOON });
  const c = computeVehicleFare({ id: 'v_3w' }, { distanceKm: 5, durationMin: 12 }, { pickupTimestamp: AFTERNOON });
  assert.equal(e.baseFare, 97);
  assert.equal(c.baseFare, 137);
  assert.equal(computeVehicleFare({ id: 'v_2w' }, { distanceKm: 5, durationMin: 12 }, { helperCount: 2, pickupTimestamp: AFTERNOON }).helperFee, 0);
});

test('night surge goes by India time and all of it is the driver\'s', () => {
  const day = computeVehicleFare({ id: 'v_ace' }, { distanceKm: 10, durationMin: 30 }, { pickupTimestamp: '2026-09-29T09:00:00Z' });
  const night = computeVehicleFare({ id: 'v_ace' }, { distanceKm: 10, durationMin: 30 }, { pickupTimestamp: '2026-09-29T17:00:00Z' });
  assert.ok(night.driverFare > day.driverFare);
  assert.equal(night.surgeAdjustment > 0, true);
  const zone = computeVehicleFare({ id: 'v_ace' }, { distanceKm: 10, durationMin: 30 }, { pickupTimestamp: '2026-09-29T17:00:00Z', surgeMultiplier: 1.9 });
  assert.ok(zone.appliedSurges.some((s) => s.type === 'ZONE_DEMAND'));
  assert.ok(zone.driverFare <= Math.round((day.driverFare) * 2) + 1, 'all surges together stop at 2x');
});

test('the policy shown to admins cannot be changed by accident', () => {
  assert.throws(() => { 'use strict'; DEFAULT_FARE_RULES.tax.fareGstRate = 0.5; }, TypeError);
});

test('a round trip is not charged for an empty return; the allowance still applies', () => {
  const ace = { id: 'v_ace' };
  const route = { distanceKm: 300, durationMin: 360 };
  const oneWay = computeVehicleFare(ace, route, { isOutstation: true, pickupTimestamp: AFTERNOON });
  const round = computeVehicleFare(ace, route, { isOutstation: true, roundTrip: true, pickupTimestamp: AFTERNOON });
  assert.ok(oneWay.returnTripCharge > 0);
  assert.equal(round.returnTripCharge, 0);
  assert.equal(round.driverAllowance, oneWay.driverAllowance);
  assert.ok(Math.abs((oneWay.driverFare - round.driverFare) - oneWay.returnTripCharge) <= 1, 'the driver fare differs by the empty return');
});

test('a round trip request counts only when the route comes back to the pickup through a stop', async () => {
  const fareServicePath = require.resolve('../../src/services/fareService');
  // calculateFareEstimates needs the database and routing; here only the round-trip check is exercised,
  // through the price difference with a stubbed route and one vehicle.
  const stubs = {
    [require.resolve('../../src/db/database')]: { getSystemSettings: () => ({}), getVehicles: () => [{ id: 'v_ace', name: 'Ace', baseFare: 200, includedKm: 2, perKmRate: 18, perMinRate: 1, helperCharge: 150, capacityKg: 750 }] },
    [require.resolve('../../src/services/routingService')]: { calculateRoute: async () => ({ distanceKm: 300, durationMin: 360, routePoints: [] }) },
  };
  const saved = {};
  for (const [k, v] of Object.entries(stubs)) { saved[k] = require.cache[k]; require.cache[k] = { id: k, filename: k, loaded: true, exports: v }; }
  delete require.cache[fareServicePath];
  try {
    const { calculateFareEstimates } = require(fareServicePath);
    const hyd = [17.385, 78.4867], vij = { lat: 16.5062, lng: 80.648 };
    const back = await calculateFareEstimates(hyd[0], hyd[1], hyd[0] + 0.001, hyd[1], 0, 0, false, [vij], 0, null, true);
    const notBack = await calculateFareEstimates(hyd[0], hyd[1], 16.5, 80.6, 0, 0, false, [vij], 0, null, true);
    const noStop = await calculateFareEstimates(hyd[0], hyd[1], hyd[0] + 0.001, hyd[1] + 0.0001, 0, 0, false, [], 0, null, true);
    assert.equal(back.roundTrip, true);
    assert.equal(back.estimates[0].fareBreakdown.returnTripCharge, 0);
    assert.equal(notBack.roundTrip, false, 'a drop far from the pickup is not a round trip');
    assert.equal(noStop.roundTrip, false, 'a round trip needs a stop to go out to');
  } finally {
    for (const [k, v] of Object.entries(saved)) { if (v) require.cache[k] = v; else delete require.cache[k]; }
    delete require.cache[fareServicePath];
  }
});

test('one helper at most: asking for more is priced as one', () => {
  const o = { pickupTimestamp: AFTERNOON };
  const one = computeVehicleFare({ id: 'v_ace' }, { distanceKm: 8, durationMin: 25 }, { ...o, helperCount: 1 });
  const two = computeVehicleFare({ id: 'v_ace' }, { distanceKm: 8, durationMin: 25 }, { ...o, helperCount: 2 });
  assert.equal(one.helperFee, 130);
  assert.deepEqual(two, one);
});
