'use strict';
// The fare for one vehicle on one route. All the pricing lives in ./vaayu (built from the TypeScript
// engines in apps/backend/pricing): one rate card per vehicle, a cost-based platform fee, and GST.
//
//   driver fare      base + distance slabs + time + waiting + helpers (+ outstation for 7ft and bigger)
//                    + surges. The driver keeps all of it.
//   platform fee     this order's own costs (maps, tracking, OTPs, servers, support, payment gateway) and a
//                    small margin, capped per vehicle; 18% GST on it.
//   GST on the fare  5%, paid by the customer.
//   totalFare        what the customer pays.
//
// The server checks trip length, outstation and helper limits itself (vehicleLimits, cityGeofence), so the
// engine is called with enforceLimits: false and never refuses a route here.
const vaayu = require('./vaayu');

// The app's vehicle ids and the engines' codes.
const ENGINE_BY_VEHICLE_ID = Object.freeze({
  v_2w: 'V_2W',
  v_mini_3w: 'V_3W_ELECTRIC',
  v_3w: 'V_AUTO_CNG',
  v_ace: 'V_TATA_ACE',
  v_pickup_8ft: 'V_PICKUP_8FT',
  v_pickup_9ft: 'V_PICKUP_9FT',
  v_14ft: 'V_14FT',
  v_17ft: 'V_17FT'
});

function engineFor(vehicle) {
  const code = ENGINE_BY_VEHICLE_ID[vehicle && vehicle.id] || (vehicle && vehicle.code === 'V_MINI_3W' ? 'V_3W_ELECTRIC' : vehicle && vehicle.code === 'V_3W' ? 'V_AUTO_CNG' : vehicle && vehicle.code);
  const engine = vaayu.ENGINES[code];
  if (!engine) throw new Error(`No pricing engine for vehicle ${vehicle && vehicle.id}`);
  return engine;
}

// What the admin screen shows as the pricing policy.
const DEFAULT_FARE_RULES = Object.freeze({
  model: 'Driver fare (driver keeps 100%) + platform fee from order cost (capped) + 18% GST on the fee + 5% GST on the fare',
  platformCostModel: vaayu.PLATFORM_COST_MODEL,
  tax: vaayu.TAX,
  surges: vaayu.SURGES
});

function round1(n) { return Math.round(n * 10) / 10; }
function round2(n) { return Math.round(n * 100) / 100; }

// Fare for one vehicle on one route. Pure for a given pickup time.
//   vehicle: { id, code }
//   route: { distanceKm, durationMin }
//   options: { helperCount, waitingMinutes, stopWaitMinutes, stopsCount, nearestDriverKm, isPeakHourDemand,
//              isRaining, isOutstation, surgeMultiplier, roundTrip, pickupTimestamp, collectionMode,
//              driverGstStatus, customerType }
// Tolls are not in the fare: the bill says "Tolls not included" and the customer pays them on the way.
function computeVehicleFare(vehicle, route, options = {}) {
  const {
    helperCount = 0, waitingMinutes = 0, stopWaitMinutes = 0, stopsCount = 0,
    nearestDriverKm, isPeakHourDemand = false, isRaining = false,
    isOutstation = false, surgeMultiplier = 1, roundTrip = false,
    pickupTimestamp = new Date().toISOString(),
    collectionMode = 'VAAYU_COLLECTS', driverGstStatus = 'UNREGISTERED', customerType = 'INDIVIDUAL'
  } = options;
  const engine = engineFor(vehicle);
  const r = engine.calculate({
    actualDistanceKm: Math.max(0, Number(route.distanceKm) || 0),
    durationWithTrafficMin: Math.max(0, Number(route.durationMin) || 0),
    pickupTimestamp,
    cargoWeightKg: 0,
    helperCount: Math.min(1, Math.max(0, Number(helperCount) || 0)), // one helper at most
    stopsCount: Math.max(0, Math.floor(Number(stopsCount) || 0)),
    loadingUnloadingWaitMinutes: Math.max(0, Number(waitingMinutes) || 0),
    transitWaypointsWaitMinutes: Math.max(0, Number(stopWaitMinutes) || 0),
    nearestDriverKm: Number.isFinite(Number(nearestDriverKm)) && nearestDriverKm !== null ? Number(nearestDriverKm) : undefined,
    isPeakHourDemand: isPeakHourDemand === true,
    isRaining: isRaining === true,
    isOutstation,
    isRoundTrip: roundTrip,
    tollsAmount: 0,
    extraSurgeMultiplier: Math.max(1, Number(surgeMultiplier) || 1),
    collectionMode, driverGstStatus, customerType,
    enforceLimits: false
  });
  const d = r.driverFare;
  const card = engine.rateCard;
  return {
    // The parts of the driver fare (rupees)
    baseFare: d.baseFare,
    includedKm: card.includedKm,
    extraDistanceKm: round1(Math.max(0, r.metrics.billableDistanceKm - card.includedKm)),
    distanceFare: Math.round(d.distanceFare.total),
    timeFare: Math.round(d.timeFare),
    driverAllowance: d.outstation.driverAllowance,
    returnTripCharge: Math.round(d.outstation.emptyReturnCharge),
    outstationCharge: Math.round(d.outstation.driverAllowance + d.outstation.emptyReturnCharge),
    helperFee: d.labour.helperFee,
    extraDropsFee: 0, // stops have no fee of their own; the detour is in the distance
    waitingFee: Math.round(d.waitingFare),
    farPickupCharge: Math.round(d.farPickupCharge || 0),
    stopsCount: r.metrics.stopsCount,
    tollFee: 0,
    tollsExcluded: true,
    surgeAdjustment: Math.round(d.surge.amount),
    appliedSurges: d.surge.applied,
    // Who gets what
    driverFare: d.total,
    platformFee: r.platformFee.fee,
    platformFeeGst: r.taxes.platformFeeGst,
    fareGst: r.taxes.fareGst,
    fareGstTreatment: r.taxes.fareGstTreatment,
    roundingAdjustment: r.roundingAdjustment,
    driverPayout: r.settlement.driverPayout,
    totalFare: r.customerTotal,
    quoteValidUntil: r.quoteValidUntil
  };
}

module.exports = { DEFAULT_FARE_RULES, ENGINE_BY_VEHICLE_ID, computeVehicleFare, round2 };
