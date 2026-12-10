'use strict';
// The fare rules in one place. Every number that decides what a customer pays for one vehicle
// lives in DEFAULT_FARE_RULES, and computeVehicleFare() applies them. When the final rules are
// agreed, change the rule set (or pass another one) and nothing else in the server has to change.
//
// Amounts are rupees, as in the vehicle catalogue (baseFare, perKmRate, perMinRate, helperCharge).
// The platform commission and GST on that commission are a separate policy: see basicFareSplit.js.

// Vehicle classes that share an allowance / extra-drop tier.
const SMALL_VEHICLES = new Set(['v_2w', 'v_mini_3w']);
const MEDIUM_VEHICLES = new Set(['v_3w', 'v_ace']);

function tierAmount(vehicleId, small, medium, large) {
  if (SMALL_VEHICLES.has(vehicleId)) return small;
  if (MEDIUM_VEHICLES.has(vehicleId)) return medium;
  return large;
}

const DEFAULT_FARE_RULES = Object.freeze({
  // Outstation: the driver's daily allowance, plus this share of the distance fare for the empty return run.
  outstation: Object.freeze({ allowance: Object.freeze({ small: 250, medium: 400, large: 600 }), returnShareOfDistanceFare: 0.3 }),
  // Helper: one helper = the vehicle's helper charge; two or more = this multiple of it.
  helper: Object.freeze({ twoOrMoreMultiplier: 1.85 }),
  // Each extra drop (or intermediate stop) after the first.
  extraDrop: Object.freeze({ perDrop: Object.freeze({ small: 30, medium: 60, large: 120 }) }),
  // Waiting at pickup or drop: the first minutes are free, then a rate per minute.
  waiting: Object.freeze({ freeMinutes: 5, ratePerMinute: 3 })
});

function round1(n) { return Math.round(n * 10) / 10; }

// Fare for one vehicle on one route. Pure: same inputs, same result.
//   vehicle: { id, baseFare, includedKm, perKmRate, perMinRate, helperCharge }
//   route: { distanceKm, durationMin }
//   options: { helperCount, extraDrops, waitingMinutes, isOutstation, surgeMultiplier, tollFee, roundTrip }
//   roundTrip: the route already comes back to the pickup, so the customer pays for the return leg and
//   there is no empty return to charge for.
function computeVehicleFare(vehicle, route, options = {}, rules = DEFAULT_FARE_RULES) {
  const {
    helperCount = 0, extraDrops = 0, waitingMinutes = 0,
    isOutstation = false, surgeMultiplier = 1, tollFee = 0, roundTrip = false
  } = options;

  const baseFare = vehicle.baseFare;
  const includedKm = vehicle.includedKm;
  const extraDistance = Math.max(0, route.distanceKm - includedKm);
  const distanceFare = extraDistance * vehicle.perKmRate;
  const timeFare = route.durationMin * vehicle.perMinRate;

  const driverAllowance = isOutstation
    ? tierAmount(vehicle.id, rules.outstation.allowance.small, rules.outstation.allowance.medium, rules.outstation.allowance.large)
    : 0;
  const returnTripCharge = isOutstation && !roundTrip ? Math.round(distanceFare * rules.outstation.returnShareOfDistanceFare) : 0;
  const outstationCharge = driverAllowance + returnTripCharge;

  let helperFee = 0;
  if (helperCount === 1) helperFee = vehicle.helperCharge;
  if (helperCount >= 2) helperFee = Math.round(vehicle.helperCharge * rules.helper.twoOrMoreMultiplier);

  const extraDropFeePerUnit = tierAmount(vehicle.id, rules.extraDrop.perDrop.small, rules.extraDrop.perDrop.medium, rules.extraDrop.perDrop.large);
  const extraDropsFee = extraDrops * extraDropFeePerUnit;

  const billableWaitingMins = Math.max(0, waitingMinutes - rules.waiting.freeMinutes);
  const waitingFee = billableWaitingMins * rules.waiting.ratePerMinute;

  const subtotal = baseFare + distanceFare + timeFare + helperFee + extraDropsFee + waitingFee + outstationCharge;
  const surgeFare = Math.round(subtotal * surgeMultiplier);
  const totalFare = surgeFare + tollFee;

  return {
    baseFare,
    includedKm,
    extraDistanceKm: round1(extraDistance),
    distanceFare: Math.round(distanceFare),
    timeFare: Math.round(timeFare),
    driverAllowance,
    returnTripCharge,
    outstationCharge,
    helperFee,
    extraDropsFee,
    waitingFee,
    tollFee,
    surgeAdjustment: surgeFare - Math.round(subtotal),
    totalFare
  };
}

module.exports = { DEFAULT_FARE_RULES, computeVehicleFare };
