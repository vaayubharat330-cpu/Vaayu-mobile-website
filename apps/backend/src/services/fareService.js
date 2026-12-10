const db = require('../db/database');
const { calculateRoute } = require('./routingService');
const { fareCache } = require('./lruCacheService');
const { zoneService } = require('./zoneService');
const { checkTripDistance, effectiveCapacityKg } = require('./vehicleLimits');
const { computeVehicleFare } = require('./pricing/fareRules');
const { classifyTrip, CITY_ONLY_VEHICLES, OUTSTATION_MIN_KM } = require('./cityGeofence');
const { haversineKm } = require('./orderPolicy');
const { getLiveConditions } = require('./pricing/liveConditions');
const policyStore = require('./pricing/pricingPolicyStore');
const { optionalAddOnsFor } = require('./pricing/fareRules');

// Price lock: once a customer has been shown prices for a route, the same prices come back for 5 minutes,
// even if they go back or reopen the app; only after that are they worked out again. Keyed by the customer
// (or by the route alone when nobody is signed in) and everything that changes the price.
// How long a price is held, and whether it is held at all, come from the admin's pricing policy.
const lockMinutes = () => Number(policyStore.getEnginePolicy().quoteValidMinutes) || 5;
const lockMs = () => lockMinutes() * 60 * 1000;
const lockOn = () => policyStore.getOperations().priceLockEnabled !== false;
const QUOTE_LOCK_MS = 5 * 60 * 1000; // default, for tests
const quoteLocks = new Map();
function readLock(key, now = Date.now()) {
  const hit = quoteLocks.get(key);
  if (!hit) return null;
  if (now >= hit.expiresAt) { quoteLocks.delete(key); return null; }
  return hit.result;
}
function writeLock(key, result, now = Date.now()) {
  if (quoteLocks.size > 20000) { for (const [k, v] of quoteLocks) if (now >= v.expiresAt) quoteLocks.delete(k); }
  quoteLocks.set(key, { result, expiresAt: now + lockMs() });
}
function clearQuoteLocks() { quoteLocks.clear(); }

// A round trip goes out through at least one stop and ends back where it started (within 300 m).
const ROUND_TRIP_MAX_RETURN_KM = 0.3;
function isRoundTrip(requested, pickupLat, pickupLng, dropLat, dropLng, stops) {
  if (!requested || !Array.isArray(stops) || stops.length === 0) return false;
  return haversineKm(Number(pickupLat), Number(pickupLng), Number(dropLat), Number(dropLng)) <= ROUND_TRIP_MAX_RETURN_KM;
}

// opts: { customerKey } (user id for the price lock; '' when nobody is signed in), { live } (test override
// for the live conditions), { noLock } (admin preview and final bills are never locked).
async function calculateFareEstimates(pickupLat, pickupLng, dropLat, dropLng, helperCount = 0, extraDropsCount = 0, isOutstation = false, intermediateStops = [], waitingTimeMinutes = 0, pickupZone = undefined, roundTripRequested = false, opts = {}) {
  opts = opts || {};
  const addOnIds = Array.isArray(opts.addOnIds) ? [...new Set(opts.addOnIds.map(String))].sort() : [];
  const noLock = Boolean(opts.noLock) || !lockOn();
  // The app may ask for a round trip; it counts only when the route really comes back to the pickup.
  const roundTrip = isRoundTrip(roundTripRequested, pickupLat, pickupLng, dropLat, dropLng, intermediateStops);
  const settings = db.getSystemSettings ? db.getSystemSettings() : {};
  const zone = pickupZone === undefined ? zoneService.findPickupZone(Number(pickupLat), Number(pickupLng)) : pickupZone;
  // Dynamic pricing stays within 2x of the base fare (Motor Vehicle Aggregator Guidelines 2025).
  const { clampSurge } = require('./orderPolicy');
  const globalSurgeMultiplier = clampSurge(settings.surgeMultiplier);
  const surgeMultiplier = clampSurge(globalSurgeMultiplier * (zone ? Math.max(1, zone.surgeMultiplier) : 1));
  // Stops change the route, so they are part of the key (two quotes with the same ends but other stops differ).
  const stopsKey = (intermediateStops || []).map((s) => `${s && s.lat},${s && s.lng}`).join(';');
  const cacheKey = `fare_${pickupLat}_${pickupLng}_${dropLat}_${dropLng}_${helperCount}_${extraDropsCount}_${waitingTimeMinutes}_${surgeMultiplier}_${zone?.id || 'no-zone'}_${stopsKey}_${roundTrip ? 'rt' : 'ow'}_t${Math.floor(Date.now() / 1800000)}_a${addOnIds.join('+')}`; // night and peak surges go by the clock (IST hours start on UTC half hours)
  const lockKey = `lock_${opts.customerKey || 'guest'}_${pickupLat}_${pickupLng}_${dropLat}_${dropLng}_${helperCount}_${waitingTimeMinutes}_${stopsKey}_${roundTrip ? 'rt' : 'ow'}_${addOnIds.join('+')}`;
  if (!noLock) {
    const locked = readLock(lockKey);
    if (locked) return locked;
  }
  // What is happening near the pickup now: free drivers, open orders, rain.
  const live = opts.live || await getLiveConditions(Number(pickupLat), Number(pickupLng));
  const liveKey = `${live.isPeakHourDemand ? 'D' : ''}${live.isRaining ? 'R' : ''}_${JSON.stringify(live.nearestDriverKmByVehicle || {})}`;
  const cached = fareCache.get(`${cacheKey}_${liveKey}`);
  if (cached) {
    const fresh = { ...cached, priceLockedUntil: new Date(Date.now() + lockMs()).toISOString() };
    if (!noLock) writeLock(lockKey, fresh);
    return fresh;
  }

  const route = await calculateRoute(pickupLat, pickupLng, dropLat, dropLng, intermediateStops);
  const vehicles = db.getVehicles();
  // Outstation is decided here from the city boundary and the route, never taken from the app.
  const cityTrip = classifyTrip(pickupLat, pickupLng, dropLat, dropLng, route.distanceKm, intermediateStops);
  isOutstation = cityTrip.outstationCharged;

  // Extra stops (pickup or drop) cost nothing themselves: the route through them is what is priced.
  // Stops have no price of their own: the fare is the whole route (pickup, stops in order, final drop) plus waiting time
  // and helpers. A separate "extra drops" count from a client is ignored.
  const effectiveExtraDrops = 0;
  const cleanWaitingTime = Math.max(0, parseInt(waitingTimeMinutes || 0, 10));

  const stopsCount = Array.isArray(intermediateStops) ? intermediateStops.length : 0;
  void effectiveExtraDrops;
  const estimates = vehicles.map(v => {
    // All the fare arithmetic lives in pricing/fareRules.js (one rule set, easy to replace).
    // Tolls are not included in the fare; the bill says so.
    const fare = computeVehicleFare(v, route, {
      helperCount, waitingMinutes: cleanWaitingTime, stopsCount,
      nearestDriverKm: (live.nearestDriverKmByVehicle || {})[v.id],
      isPeakHourDemand: live.isPeakHourDemand === true, isRaining: live.isRaining === true,
      isOutstation, surgeMultiplier, roundTrip, addOnIds
    });
    const totalFare = fare.totalFare;

    let distanceCheck = checkTripDistance(v.id, route.distanceKm, { isOutstation, vehicleName: v.name });
    if (CITY_ONLY_VEHICLES.has(v.id) && cityTrip.leavesCity) {
      distanceCheck = { allowed: false, maxKm: distanceCheck.maxKm, reason: `${v.name} runs only inside Hyderabad (within the Outer Ring Road). Choose a Tata Ace or a bigger vehicle for this trip.` };
    }
    // The vehicle's real load limit (a bike carries up to 15 kg, whatever older data says).
    const capacityKg = effectiveCapacityKg(v);
    return {
      vehicleId: v.id,
      vehicleName: v.name,
      // Whether this vehicle type may do this route at all (see vehicleLimits).
      serviceable: distanceCheck.allowed,
      maxTripKm: distanceCheck.maxKm,
      unavailableReason: distanceCheck.reason,
      code: v.code,
      capacityKg,
      dimensions: v.dimensions,
      description: v.description,
      icon: v.icon,
      distanceKm: route.distanceKm,
      durationMin: route.durationMin,
      isOutstation,
      waitingTimeMinutes: cleanWaitingTime,
      fareBreakdown: {
        baseFare: fare.baseFare,
        includedKm: fare.includedKm,
        extraDistanceKm: fare.extraDistanceKm,
        distanceFare: fare.distanceFare,
        timeFare: fare.timeFare,
        driverAllowance: fare.driverAllowance,
        returnTripCharge: fare.returnTripCharge,
        outstationCharge: fare.outstationCharge,
        helperFee: fare.helperFee,
        extraDropsFee: 0,
        stopsCount: fare.stopsCount,
        waitingFee: fare.waitingFee,
        farPickupCharge: fare.farPickupCharge,
        surgeMultiplier,
        globalSurgeMultiplier,
        zoneSurgeMultiplier: zone ? zone.surgeMultiplier : 1,
        pricingZoneId: zone?.id || null,
        tollFee: 0,
        tollsExcluded: true,
        surgeAdjustment: fare.surgeAdjustment,
        appliedSurges: fare.appliedSurges,
        // Who gets what: the driver keeps the driver fare; the platform fee and GST are added on top.
        driverFare: fare.driverFare,
        platformFee: fare.platformFee,
        platformFeeGst: fare.platformFeeGst,
        fareGst: fare.fareGst,
        fareGstTreatment: fare.fareGstTreatment,
        roundingAdjustment: fare.roundingAdjustment,
        addOns: fare.addOns,
        addOnsTotal: fare.addOnsTotal,
        addOnsDriverShare: fare.addOnsDriverShare,
        addOnsPlatformShare: fare.addOnsPlatformShare,
        addOnsGst: fare.addOnsGst,
        totalFare
      },
      // Paid features the customer can tick for this vehicle (admin panel: Paid features).
      availableAddOns: optionalAddOnsFor(v, { isOutstation }),
      totalFare,
      etaMinutes: Math.round(route.distanceKm * (isOutstation ? 1.5 : 2.5)) + 5
    };
  });

  const result = {
    distanceKm: route.distanceKm,
    durationMin: route.durationMin,
    routePoints: route.routePoints,
    routeProvider: route.provider,
    routeQuality: route.routeQuality || (route.isDegraded ? 'ESTIMATED' : 'ROAD_NETWORK'),
    isDegraded: Boolean(route.isDegraded),
    isOutstation,
    roundTrip,
    leavesCity: cityTrip.leavesCity,
    pickupInCity: cityTrip.pickupInCity,
    dropInCity: cityTrip.dropInCity,
    outstationMinKm: OUTSTATION_MIN_KM,
    pricingZone: zone,
    tollsExcluded: true,
    liveConditions: { isPeakHourDemand: live.isPeakHourDemand === true, isRaining: live.isRaining === true },
    priceLockedForMinutes: lockOn() ? lockMinutes() : 0,
    priceLockedUntil: lockOn() ? new Date(Date.now() + lockMs()).toISOString() : null,
    estimates
  };

  fareCache.set(`${cacheKey}_${liveKey}`, result);
  if (!noLock) writeLock(lockKey, result);
  return result;
}

module.exports = {
  calculateFareEstimates,
  clearQuoteLocks,
  QUOTE_LOCK_MS
};
