'use strict';
// The final bill, worked out when the driver completes the trip:
//   - real waiting: loading at pickup and unloading at drop (measured from the arrive/confirm times), and
//     waiting at each stop (from when the driver reached the stop to when it was marked done; 3 free minutes
//     per stop, then the vehicle's per-minute rate),
//   - the real route, but only when the stops changed after booking (a stop added or dropped),
//   - everything else as quoted: same vehicle, helper, surges, far pickup and clock time as the quote.
// The bill never goes below the quote, and never above 1.75x the quote (FARE_ESCALATION_CAP).
// Tolls are not in the fare either way.
const { computeVehicleFare } = require('./fareRules');
const policyStore = require('./pricingPolicyStore');
const { calcHaversine } = require('../driverLocationStore');

const STOP_ARRIVE_RADIUS_KM = 0.15; // default; the admin sets it in metres (Other rules)
const stopRadiusKm = () => (Number(policyStore.getOperations().stopArriveRadiusM) || 150) / 1000;
const round2 = (n) => Math.round(n * 100) / 100;

function activeStops(trip) {
  return (Array.isArray(trip && trip.intermediateStops) ? trip.intermediateStops : []).filter((s) => s && s.status !== 'CANCELLED' && s.status !== 'SKIPPED');
}

// Minutes the driver waited at each finished stop: first location point within 150 m of the stop (after he
// left the previous point) up to the moment the stop was marked done.
function stopWaitMinutes(trip, history = []) {
  const pts = (Array.isArray(history) ? history : [])
    .map((p) => ({ lat: Number(p.lat), lng: Number(p.lng), t: Date.parse(p.timestamp || p.ts || p.at || '') || Number(p.timestampMs || p.t) }))
    .filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lng) && Number.isFinite(p.t))
    .sort((a, b) => a.t - b.t);
  let after = Date.parse((trip.milestones || {}).PICKUP_CONFIRMED || (trip.milestones || {}).IN_TRANSIT || '') || 0;
  let total = 0;
  const perStop = [];
  for (const s of activeStops(trip)) {
    const done = Date.parse(s.doneAt || '');
    if (!Number.isFinite(done)) continue;
    const arrived = pts.find((p) => p.t >= after && p.t <= done && calcHaversine(p.lat, p.lng, Number(s.lat), Number(s.lng)) <= stopRadiusKm());
    const minutes = arrived ? Math.max(0, Math.floor((done - arrived.t) / 60000)) : 0;
    perStop.push({ stopId: s.id, minutes });
    total += minutes;
    after = done;
  }
  return { total, perStop };
}

// trip: the saved trip (fareBreakdown is the quote). deps: { history, calculateRoute }.
async function computeFinalBill(trip, deps = {}) {
  const quote = (trip && trip.fareBreakdown) || {};
  const quotedFare = Number(quote.quotedTotalFare ?? quote.totalFare);
  if (!trip || !Number.isFinite(quotedFare) || !(Number(quote.driverFare) > 0)) return { applied: false, reason: 'NO_VAAYU_QUOTE' };
  const stops = activeStops(trip);
  const stopsChanged = Number(quote.stopsCount || 0) !== stops.length;
  let route = { distanceKm: Number(trip.distanceKm) || 0, durationMin: Number(trip.durationMin) || 0 };
  if (stopsChanged && typeof deps.calculateRoute === 'function') {
    try {
      const r = await deps.calculateRoute(trip.pickupLat, trip.pickupLng, trip.dropLat, trip.dropLng, stops);
      if (r && Number(r.distanceKm) > 0) route = { distanceKm: Number(r.distanceKm), durationMin: Number(r.durationMin) || route.durationMin };
    } catch (_) { /* keep the booked route */ }
  }
  const wc = trip.waitingCharges || {};
  const loadingMinutes = Number(wc.pickup && wc.pickup.minutes || 0) + Number(wc.drop && wc.drop.minutes || 0);
  const stopWait = stopWaitMinutes(trip, deps.history);
  const surgeTypes = new Set((quote.appliedSurges || []).map((s) => s && s.type));
  const fare = computeVehicleFare({ id: trip.vehicleId }, route, {
    helperCount: Number(quote.helperFee) > 0 ? 1 : 0,
    waitingMinutes: Math.max(loadingMinutes, Number(trip.waitingTimeMinutes) || 0),
    stopsCount: stops.length,
    stopWaitMinutes: stopWait.total,
    nearestDriverKm: Number(quote.farPickupCharge) > 0 ? 99 : undefined,
    isPeakHourDemand: surgeTypes.has('PEAK_DEMAND'),
    isRaining: surgeTypes.has('RAIN'),
    isOutstation: Boolean(trip.isOutstation),
    roundTrip: Boolean(trip.roundTrip),
    surgeMultiplier: Number(quote.surgeMultiplier) || 1,
    pickupTimestamp: trip.createdAt || new Date().toISOString()
  });
  const cap = round2(quotedFare * (Number(policyStore.getEnginePolicy().fareEscalationCap) || 1.75));
  let total = fare.totalFare;
  let capped = false;
  const scaled = { driverFare: fare.driverFare, platformFee: fare.platformFee, platformFeeGst: fare.platformFeeGst, fareGst: fare.fareGst, roundingAdjustment: fare.roundingAdjustment };
  if (total <= quotedFare) {
    return { applied: false, reason: 'NOT_ABOVE_QUOTE', quotedFare, recomputedFare: total, stopWait, loadingMinutes, stopsChanged };
  }
  if (total > cap) {
    // Keep the shares in the same proportion and bring the whole bill down to the cap.
    const k = cap / total;
    for (const key of ['driverFare', 'platformFee', 'platformFeeGst', 'fareGst']) scaled[key] = round2(scaled[key] * k);
    scaled.roundingAdjustment = round2(cap - scaled.driverFare - scaled.platformFee - scaled.platformFeeGst - scaled.fareGst);
    total = cap;
    capped = true;
  }
  const extra = round2(total - quotedFare);
  const breakdown = {
    ...quote,
    quotedTotalFare: quotedFare,
    quotedDriverFare: quote.quotedDriverFare ?? quote.driverFare,
    distanceFare: fare.distanceFare,
    timeFare: fare.timeFare,
    extraDistanceKm: fare.extraDistanceKm,
    waitingFee: fare.waitingFee,
    stopsCount: fare.stopsCount,
    surgeAdjustment: fare.surgeAdjustment,
    ...scaled,
    totalFare: total,
    tollFee: 0,
    tollsExcluded: true,
    finalBill: {
      at: new Date().toISOString(),
      quotedFare, finalFare: total, extra, capped, cap,
      loadingMinutes, stopWaitMinutes: stopWait.total, perStop: stopWait.perStop,
      stopsChanged, distanceKm: route.distanceKm, durationMin: route.durationMin
    }
  };
  return { applied: true, quotedFare, finalFare: total, extra, capped, breakdown, extraDriverFare: round2(scaled.driverFare - Number(quote.driverFare)) };
}

module.exports = { computeFinalBill, stopWaitMinutes, STOP_ARRIVE_RADIUS_KM };
