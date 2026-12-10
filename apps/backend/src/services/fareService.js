const db = require('../db/database');
const { calculateRoute } = require('./routingService');
const { fareCache } = require('./lruCacheService');
const { zoneService } = require('./zoneService');
const { checkTripDistance, effectiveCapacityKg } = require('./vehicleLimits');
const { computeVehicleFare } = require('./pricing/fareRules');
const { classifyTrip, CITY_ONLY_VEHICLES, OUTSTATION_MIN_KM } = require('./cityGeofence');
const { haversineKm } = require('./orderPolicy');

// A round trip goes out through at least one stop and ends back where it started (within 300 m).
const ROUND_TRIP_MAX_RETURN_KM = 0.3;
function isRoundTrip(requested, pickupLat, pickupLng, dropLat, dropLng, stops) {
  if (!requested || !Array.isArray(stops) || stops.length === 0) return false;
  return haversineKm(Number(pickupLat), Number(pickupLng), Number(dropLat), Number(dropLng)) <= ROUND_TRIP_MAX_RETURN_KM;
}

async function calculateFareEstimates(pickupLat, pickupLng, dropLat, dropLng, helperCount = 0, extraDropsCount = 0, isOutstation = false, intermediateStops = [], waitingTimeMinutes = 0, pickupZone = undefined, roundTripRequested = false) {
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
  const cacheKey = `fare_${pickupLat}_${pickupLng}_${dropLat}_${dropLng}_${helperCount}_${extraDropsCount}_${waitingTimeMinutes}_${surgeMultiplier}_${zone?.id || 'no-zone'}_${stopsKey}_${roundTrip ? 'rt' : 'ow'}_h${new Date().getUTCHours()}`; // night surge goes by the hour
  const cached = fareCache.get(cacheKey);
  if (cached) {
    return cached;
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

  const estimates = vehicles.map(v => {
    const tollFee = zone?.tollFee || 0;
    // All the fare arithmetic lives in pricing/fareRules.js (one rule set, easy to replace).
    const fare = computeVehicleFare(v, route, {
      helperCount, extraDrops: effectiveExtraDrops, waitingMinutes: cleanWaitingTime,
      isOutstation, surgeMultiplier, tollFee, roundTrip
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
        extraDropsFee: fare.extraDropsFee,
        waitingFee: fare.waitingFee,
        surgeMultiplier,
        globalSurgeMultiplier,
        zoneSurgeMultiplier: zone ? zone.surgeMultiplier : 1,
        pricingZoneId: zone?.id || null,
        tollFee: fare.tollFee,
        surgeAdjustment: fare.surgeAdjustment,
        appliedSurges: fare.appliedSurges,
        // Who gets what: the driver keeps the driver fare; the platform fee and GST are added on top.
        driverFare: fare.driverFare,
        platformFee: fare.platformFee,
        platformFeeGst: fare.platformFeeGst,
        fareGst: fare.fareGst,
        fareGstTreatment: fare.fareGstTreatment,
        roundingAdjustment: fare.roundingAdjustment,
        totalFare
      },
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
    estimates
  };

  fareCache.set(cacheKey, result);
  return result;
}

module.exports = {
  calculateFareEstimates
};
