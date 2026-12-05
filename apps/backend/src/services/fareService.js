const db = require('../db/database');
const { calculateRoute } = require('./routingService');
const { fareCache } = require('./lruCacheService');
const { zoneService } = require('./zoneService');
const { checkTripDistance, effectiveCapacityKg } = require('./vehicleLimits');
const { classifyTrip, CITY_ONLY_VEHICLES, OUTSTATION_MIN_KM } = require('./cityGeofence');

async function calculateFareEstimates(pickupLat, pickupLng, dropLat, dropLng, helperCount = 0, extraDropsCount = 0, isOutstation = false, intermediateStops = [], waitingTimeMinutes = 0, pickupZone = undefined) {
  const settings = db.getSystemSettings ? db.getSystemSettings() : {};
  const zone = pickupZone === undefined ? zoneService.findPickupZone(Number(pickupLat), Number(pickupLng)) : pickupZone;
  // Dynamic pricing stays within 2x of the base fare (Motor Vehicle Aggregator Guidelines 2025).
  const { clampSurge } = require('./orderPolicy');
  const globalSurgeMultiplier = clampSurge(settings.surgeMultiplier);
  const surgeMultiplier = clampSurge(globalSurgeMultiplier * (zone ? Math.max(1, zone.surgeMultiplier) : 1));
  const cacheKey = `fare_${pickupLat}_${pickupLng}_${dropLat}_${dropLng}_${helperCount}_${extraDropsCount}_${waitingTimeMinutes}_${surgeMultiplier}_${zone?.id || 'no-zone'}`;
  const cached = fareCache.get(cacheKey);
  if (cached) {
    return cached;
  }

  const route = await calculateRoute(pickupLat, pickupLng, dropLat, dropLng, intermediateStops);
  const vehicles = db.getVehicles();
  // Outstation is decided here from the city boundary and the route, never taken from the app.
  const cityTrip = classifyTrip(pickupLat, pickupLng, dropLat, dropLng, route.distanceKm, intermediateStops);
  isOutstation = cityTrip.outstationCharged;

  const effectiveExtraDrops = Math.max(extraDropsCount, intermediateStops.length);
  const cleanWaitingTime = Math.max(0, parseInt(waitingTimeMinutes || 0, 10));

  const estimates = vehicles.map(v => {
    const baseFare = v.baseFare;
    const includedKm = v.includedKm;
    const perKmRate = v.perKmRate;
    const extraDistance = Math.max(0, route.distanceKm - includedKm);
    const distanceFare = extraDistance * perKmRate;
    const timeFare = route.durationMin * v.perMinRate;
    // Outstation (leaves the city and longer than 75 km): the city fare plus a charge for the
    // driver's allowance and the empty return run (30% of the distance fare).
    const driverAllowance = isOutstation ? ((v.id === 'v_2w' || v.id === 'v_mini_3w') ? 250 : ((v.id === 'v_3w' || v.id === 'v_ace') ? 400 : 600)) : 0;
    const returnTripCharge = isOutstation ? Math.round(distanceFare * 0.3) : 0;
    const outstationCharge = driverAllowance + returnTripCharge;
    
    // Helper calculation: 1 helper = standard fee; 2 helpers = 1.85x fee
    let helperFee = 0;
    if (helperCount === 1) helperFee = v.helperCharge;
    if (helperCount >= 2) helperFee = Math.round(v.helperCharge * 1.85);

    // Extra Drops Fee
    const extraDropFeePerUnit = (v.id === 'v_2w' || v.id === 'v_mini_3w') ? 30 : ((v.id === 'v_3w' || v.id === 'v_ace') ? 60 : 120);
    const extraDropsFee = effectiveExtraDrops * extraDropFeePerUnit;

    // Waiting Time Fee (First 5 mins FREE, then ₹3/min for extra waiting time)
    const freeWaitingMins = 5;
    const billableWaitingMins = Math.max(0, cleanWaitingTime - freeWaitingMins);
    const waitingRatePerMin = 3;
    const waitingFee = billableWaitingMins * waitingRatePerMin;

    const subtotal = baseFare + distanceFare + timeFare + helperFee + extraDropsFee + waitingFee + outstationCharge;
    const surgeFare = Math.round(subtotal * surgeMultiplier);
    const tollFee = zone?.tollFee || 0;
    const totalFare = surgeFare + tollFee;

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
        baseFare,
        includedKm,
        extraDistanceKm: Math.round(extraDistance * 10) / 10,
        distanceFare: Math.round(distanceFare),
        timeFare: Math.round(timeFare),
        driverAllowance,
        returnTripCharge,
        outstationCharge,
        helperFee,
        extraDropsFee,
        waitingFee,
        surgeMultiplier,
        globalSurgeMultiplier,
        zoneSurgeMultiplier: zone ? zone.surgeMultiplier : 1,
        pricingZoneId: zone?.id || null,
        tollFee,
        surgeAdjustment: surgeFare - Math.round(subtotal),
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
