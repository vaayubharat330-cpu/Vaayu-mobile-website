'use strict';
// Peak (clock or demand), rain, far pickup, stop waiting, tolls left out, and the 5-minute price lock.
const test = require('node:test');
const assert = require('node:assert/strict');
const { computeVehicleFare } = require('../../src/services/pricing/fareRules');
const { getLiveConditions, isRainingAt } = require('../../src/services/pricing/liveConditions');

const AFTERNOON = '2026-09-29T14:30:00+05:30';
const MORNING_PEAK = '2026-09-29T09:15:00+05:30';
const route = { distanceKm: 10, durationMin: 30 };
const fare = (id, o = {}) => computeVehicleFare({ id }, route, { pickupTimestamp: AFTERNOON, ...o });

test('peak hours by the clock, or more open orders than free drivers, add the peak surge', () => {
  const plain = fare('v_ace');
  const clock = fare('v_ace', { pickupTimestamp: MORNING_PEAK });
  const demand = fare('v_ace', { isPeakHourDemand: true });
  assert.equal(plain.appliedSurges.length, 0);
  assert.equal(clock.appliedSurges[0].type, 'PEAK_HOURS');
  assert.equal(demand.appliedSurges[0].type, 'PEAK_DEMAND');
  assert.ok(demand.driverFare > plain.driverFare);
});

test('rain adds its own surge and stays under the 2x cap with the others', () => {
  const rain = fare('v_3w', { isRaining: true });
  assert.ok(rain.appliedSurges.some((s) => s.type === 'RAIN'));
  const all = fare('v_3w', { isRaining: true, isPeakHourDemand: true, pickupTimestamp: '2026-09-29T23:30:00+05:30', surgeMultiplier: 3 });
  const base = fare('v_3w');
  assert.ok(all.driverFare <= base.driverFare * 2 + 1, 'all surges together stay within 2x');
});

test('far pickup: +10% for Tata Ace and bigger when the nearest driver is over 3 km away', () => {
  assert.ok(fare('v_ace', { nearestDriverKm: 5 }).farPickupCharge > 0);
  assert.equal(fare('v_ace', { nearestDriverKm: 2 }).farPickupCharge, 0);
  assert.equal(fare('v_3w', { nearestDriverKm: 8 }).farPickupCharge, 0, 'not for 3-wheelers');
  assert.equal(fare('v_2w', { nearestDriverKm: 8 }).farPickupCharge, 0, 'not for bikes');
});

test('stops: 3 free minutes each, then the per-minute rate; tolls are left out of the fare', () => {
  const noWait = fare('v_ace', { stopsCount: 2, stopWaitMinutes: 6 });
  const waited = fare('v_ace', { stopsCount: 2, stopWaitMinutes: 10 });
  assert.equal(waited.waitingFee - noWait.waitingFee, 16, '4 minutes over at Rs 4/min');
  assert.equal(waited.extraDropsFee, 0);
  const tolled = fare('v_ace', { tollFee: 90 });
  assert.equal(tolled.tollFee, 0);
  assert.equal(tolled.tollsExcluded, true);
});

test('live conditions: nearest driver per vehicle and demand near the pickup', async () => {
  const drivers = [{ vehicleId: 'v_ace', distanceKm: 4.2 }, { vehicleId: 'v_ace', distanceKm: 6 }, { vehicleId: 'v_3w', distanceKm: 1 }];
  const busy = await getLiveConditions(17.4, 78.5, { drivers, openOrders: 3, isRaining: false });
  assert.equal(busy.nearestDriverKmByVehicle.v_ace, 4.2);
  assert.equal(busy.freeDrivers, 2);
  assert.equal(busy.isPeakHourDemand, true);
  const calm = await getLiveConditions(17.4, 78.5, { drivers, openOrders: 1, isRaining: false });
  assert.equal(calm.isPeakHourDemand, false);
});

test('rain check reads Open-Meteo and treats any failure as no rain', async () => {
  const prev = process.env.NODE_ENV; process.env.NODE_ENV = 'development';
  try {
    const wet = async () => ({ ok: true, json: async () => ({ current: { precipitation: 1.2, rain: 1.2 } }) });
    const broken = async () => { throw new Error('offline'); };
    assert.equal(await isRainingAt(10.11, 70.11, wet), true);
    assert.equal(await isRainingAt(11.11, 71.11, broken), false);
  } finally { process.env.NODE_ENV = prev; }
});

test('prices are locked for 5 minutes per customer and route', async () => {
  const fareServicePath = require.resolve('../../src/services/fareService');
  const stubs = {
    [require.resolve('../../src/db/database')]: { getSystemSettings: () => ({}), getVehicles: () => [{ id: 'v_ace', name: 'Ace', capacityKg: 750 }], getTrips: () => [] },
    [require.resolve('../../src/services/routingService')]: { calculateRoute: async () => ({ distanceKm: 12, durationMin: 35, routePoints: [] }) },
  };
  const saved = {};
  for (const [k, v] of Object.entries(stubs)) { saved[k] = require.cache[k]; require.cache[k] = { id: k, filename: k, loaded: true, exports: v }; }
  delete require.cache[fareServicePath];
  const realNow = Date.now;
  try {
    const { calculateFareEstimates, clearQuoteLocks } = require(fareServicePath);
    clearQuoteLocks();
    const calm = { nearestDriverKmByVehicle: { v_ace: 1 }, isPeakHourDemand: false, isRaining: false };
    const stormy = { nearestDriverKmByVehicle: { v_ace: 1 }, isPeakHourDemand: true, isRaining: true };
    const ask = (live) => calculateFareEstimates(17.44, 78.39, 17.39, 78.48, 0, 0, false, [], 0, null, false, { customerKey: 'u1', live });
    const first = await ask(calm);
    const again = await ask(stormy);
    assert.equal(again.estimates[0].totalFare, first.estimates[0].totalFare, 'same price inside 5 minutes');
    assert.ok(first.priceLockedUntil);
    const other = await calculateFareEstimates(17.44, 78.39, 17.39, 78.48, 0, 0, false, [], 0, null, false, { customerKey: 'u2', live: stormy });
    assert.ok(other.estimates[0].totalFare > first.estimates[0].totalFare, 'another customer gets the current price');
    Date.now = () => realNow() + 5 * 60 * 1000 + 1000;
    const later = await ask(stormy);
    assert.ok(later.estimates[0].totalFare > first.estimates[0].totalFare, 'after 5 minutes the price is worked out again');
  } finally {
    Date.now = realNow;
    for (const [k, v] of Object.entries(saved)) { if (v) require.cache[k] = v; else delete require.cache[k]; }
    delete require.cache[fareServicePath];
  }
});
