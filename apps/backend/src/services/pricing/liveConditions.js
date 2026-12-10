'use strict';
// What is happening around a pickup right now, for the fare:
//   nearestDriverKm   how far the nearest free driver of each vehicle is (far pickup: +10% for Tata Ace and bigger)
//   isPeakHourDemand  more open orders than free drivers near the pickup (peak surge, also on 8-11 AM and 5-9 PM)
//   isRaining         rain at the pickup now, from Open-Meteo (rain surge)
// Every lookup fails safe: if it cannot answer, the fare is priced as if there were no surge and no far pickup.
const db = require('../../db/database');
const { DELIVERY_STATES } = require('../deliveryStates');
const { calcHaversine } = require('../driverLocationStore');

// Thresholds come from the admin's pricing policy (Other rules); these are the defaults.
const AREA_KM = 5;               // demand is counted within 5 km of the pickup
const RAIN_MM_PER_HOUR = 0.5;    // light rain or more
function ops() {
  try { return require('./pricingPolicyStore').getOperations(); } catch (_) { return {}; }
}
const areaKm = () => Number(ops().demandAreaKm) || AREA_KM;
const RAIN_CACHE_MS = 10 * 60 * 1000;
const RAIN_TIMEOUT_MS = 2500;
const OPEN_STATES = new Set([DELIVERY_STATES.CREATED, DELIVERY_STATES.SEARCHING_DRIVER]);

const rainCache = new Map(); // "17.4,78.5" -> { raining, at }

function weatherEnabled() {
  if (process.env.VAAYU_WEATHER === 'off') return false;
  return process.env.NODE_ENV !== 'test';
}

async function isRainingAt(lat, lng, fetchImpl = globalThis.fetch) {
  if (!weatherEnabled() || typeof fetchImpl !== 'function') return false;
  const key = `${Number(lat).toFixed(1)},${Number(lng).toFixed(1)}`;
  const hit = rainCache.get(key);
  if (hit && Date.now() - hit.at < RAIN_CACHE_MS) return hit.raining;
  let raining = false;
  try {
    const url = `https://api.open-meteo.com/v1/forecast?latitude=${Number(lat).toFixed(3)}&longitude=${Number(lng).toFixed(3)}&current=precipitation,rain`;
    const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
    const timer = ctrl ? setTimeout(() => ctrl.abort(), RAIN_TIMEOUT_MS) : null;
    try {
      const res = await fetchImpl(url, ctrl ? { signal: ctrl.signal } : undefined);
      if (res && res.ok) {
        const body = await res.json();
        const c = (body && body.current) || {};
        raining = Math.max(Number(c.rain) || 0, Number(c.precipitation) || 0) >= (Number(ops().rainMmPerHour) || RAIN_MM_PER_HOUR);
      }
    } finally { if (timer) clearTimeout(timer); }
  } catch (_) { raining = false; }
  rainCache.set(key, { raining, at: Date.now() });
  return raining;
}

async function freeDriversNear(lat, lng, radiusKm) {
  try {
    const { driverLocationService } = require('../driverLocationService');
    const list = await driverLocationService.findNearbyDrivers(lat, lng, radiusKm, null);
    return Array.isArray(list) ? list : [];
  } catch (_) { return []; }
}

function openOrdersNear(lat, lng, now = Date.now()) {
  let trips = [];
  try { trips = db.getTrips ? db.getTrips() : []; } catch (_) { trips = []; }
  if (!Array.isArray(trips)) return 0;
  return trips.filter((t) => t && OPEN_STATES.has(t.status) && !t.scheduledFor
    && (!t.createdAt || now - Date.parse(t.createdAt) <= (Number(ops().openOrderMaxAgeMin) || 30) * 60 * 1000)
    && Number.isFinite(Number(t.pickupLat)) && Number.isFinite(Number(t.pickupLng))
    && calcHaversine(Number(lat), Number(lng), Number(t.pickupLat), Number(t.pickupLng)) <= areaKm()).length;
}

// One call per quote. Returns { nearestDriverKmByVehicle, isPeakHourDemand, isRaining, openOrders, freeDrivers }.
async function getLiveConditions(lat, lng, deps = {}) {
  const drivers = deps.drivers || await freeDriversNear(lat, lng, Number(ops().nearestDriverSearchKm) || 20);
  const nearestDriverKmByVehicle = {};
  for (const d of drivers) {
    if (!d || !d.vehicleId || !Number.isFinite(Number(d.distanceKm))) continue;
    const km = Number(d.distanceKm);
    if (nearestDriverKmByVehicle[d.vehicleId] === undefined || km < nearestDriverKmByVehicle[d.vehicleId]) nearestDriverKmByVehicle[d.vehicleId] = km;
  }
  const freeDrivers = drivers.filter((d) => Number(d.distanceKm) <= areaKm()).length;
  const openOrders = deps.openOrders !== undefined ? deps.openOrders : openOrdersNear(lat, lng);
  const isRaining = deps.isRaining !== undefined ? deps.isRaining : await isRainingAt(lat, lng, deps.fetch);
  return { nearestDriverKmByVehicle, isPeakHourDemand: openOrders > 0 && openOrders > freeDrivers, isRaining, openOrders, freeDrivers };
}

module.exports = { getLiveConditions, isRainingAt, openOrdersNear, AREA_KM, RAIN_MM_PER_HOUR, _rainCache: rainCache };
