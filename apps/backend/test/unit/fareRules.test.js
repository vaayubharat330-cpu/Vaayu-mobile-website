process.env.NODE_ENV = 'test';
process.env.ENABLE_DEV_REDIS = 'false';
const test = require('node:test');
const assert = require('node:assert/strict');
const { computeVehicleFare, DEFAULT_FARE_RULES } = require('../../src/services/pricing/fareRules');

// The arithmetic exactly as fareService.js had it inline before it moved to fareRules.js.
function referenceFare(v, route, { helperCount, extraDrops, waitingMinutes, isOutstation, surgeMultiplier, tollFee }) {
  const extraDistance = Math.max(0, route.distanceKm - v.includedKm);
  const distanceFare = extraDistance * v.perKmRate;
  const timeFare = route.durationMin * v.perMinRate;
  const driverAllowance = isOutstation ? ((v.id === 'v_2w' || v.id === 'v_mini_3w') ? 250 : ((v.id === 'v_3w' || v.id === 'v_ace') ? 400 : 600)) : 0;
  const returnTripCharge = isOutstation ? Math.round(distanceFare * 0.3) : 0;
  const outstationCharge = driverAllowance + returnTripCharge;
  let helperFee = 0;
  if (helperCount === 1) helperFee = v.helperCharge;
  if (helperCount >= 2) helperFee = Math.round(v.helperCharge * 1.85);
  const extraDropFeePerUnit = (v.id === 'v_2w' || v.id === 'v_mini_3w') ? 30 : ((v.id === 'v_3w' || v.id === 'v_ace') ? 60 : 120);
  const extraDropsFee = extraDrops * extraDropFeePerUnit;
  const waitingFee = Math.max(0, waitingMinutes - 5) * 3;
  const subtotal = v.baseFare + distanceFare + timeFare + helperFee + extraDropsFee + waitingFee + outstationCharge;
  const surgeFare = Math.round(subtotal * surgeMultiplier);
  return {
    baseFare: v.baseFare, includedKm: v.includedKm,
    extraDistanceKm: Math.round(extraDistance * 10) / 10,
    distanceFare: Math.round(distanceFare), timeFare: Math.round(timeFare),
    driverAllowance, returnTripCharge, outstationCharge, helperFee, extraDropsFee, waitingFee,
    tollFee, surgeAdjustment: surgeFare - Math.round(subtotal), totalFare: surgeFare + tollFee
  };
}

const VEHICLES = [
  { id: 'v_2w', baseFare: 30, includedKm: 2, perKmRate: 8, perMinRate: 0.5, helperCharge: 0 },
  { id: 'v_mini_3w', baseFare: 60, includedKm: 3, perKmRate: 11, perMinRate: 0.7, helperCharge: 120 },
  { id: 'v_3w', baseFare: 90, includedKm: 3, perKmRate: 14, perMinRate: 0.9, helperCharge: 150 },
  { id: 'v_ace', baseFare: 120, includedKm: 3, perKmRate: 17.5, perMinRate: 1.1, helperCharge: 200 },
  { id: 'v_pickup_8ft', baseFare: 180, includedKm: 4, perKmRate: 21, perMinRate: 1.3, helperCharge: 250 },
  { id: 'v_14ft', baseFare: 420, includedKm: 5, perKmRate: 33, perMinRate: 2, helperCharge: 400 }
];

test('the extracted fare rules give exactly the numbers the inline code gave', () => {
  let checked = 0;
  for (const v of VEHICLES) {
    for (const distanceKm of [0.4, 2, 3.7, 12.3, 48.9, 120]) {
      for (const durationMin of [3, 25, 140]) {
        for (const helperCount of [0, 1, 2, 3]) {
          for (const extraDrops of [0, 1, 4]) {
            for (const waitingMinutes of [0, 5, 6, 40]) {
              for (const isOutstation of [false, true]) {
                for (const surgeMultiplier of [1, 1.35, 2]) {
                  for (const tollFee of [0, 45]) {
                    const o = { helperCount, extraDrops, waitingMinutes, isOutstation, surgeMultiplier, tollFee };
                    const route = { distanceKm, durationMin };
                    assert.deepEqual(computeVehicleFare(v, route, o), referenceFare(v, route, o));
                    checked++;
                  }
                }
              }
            }
          }
        }
      }
    }
  }
  assert.ok(checked > 10000);
});

test('hand-checked fare: Tata Ace, 10 km, 30 min, one helper, 1 extra drop, 9 min wait, no surge', () => {
  const ace = VEHICLES.find((v) => v.id === 'v_ace');
  const f = computeVehicleFare(ace, { distanceKm: 10, durationMin: 30 }, { helperCount: 1, extraDrops: 1, waitingMinutes: 9 });
  // base 120 + distance (10-3)*17.5 = 122.5 + time 30*1.1 = 33 + helper 200 + extra drop 60 + waiting (9-5)*3 = 12 = 547.5
  assert.equal(f.distanceFare, 123);
  assert.equal(f.timeFare, 33);
  assert.equal(f.extraDropsFee, 60);
  assert.equal(f.waitingFee, 12);
  assert.equal(f.totalFare, 548);
});

test('a different rule set changes the fare without touching the code', () => {
  const ace = VEHICLES.find((v) => v.id === 'v_ace');
  const route = { distanceKm: 10, durationMin: 30 };
  const o = { extraDrops: 2, waitingMinutes: 15 };
  const base = computeVehicleFare(ace, route, o);
  const rules = { ...DEFAULT_FARE_RULES, waiting: { freeMinutes: 10, ratePerMinute: 5 }, extraDrop: { perDrop: { small: 40, medium: 80, large: 150 } } };
  const changed = computeVehicleFare(ace, route, o, rules);
  assert.equal(base.waitingFee, 30);
  assert.equal(changed.waitingFee, 25);
  assert.equal(changed.extraDropsFee, 160);
});

test('the default rule set cannot be changed by accident', () => {
  assert.throws(() => { 'use strict'; DEFAULT_FARE_RULES.waiting.ratePerMinute = 99; }, TypeError);
});
