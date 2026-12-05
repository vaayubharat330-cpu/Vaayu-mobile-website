// Arrival-time adjustment for routers that do not know about traffic.
//
// Google Directions (with departure_time=now) returns a traffic-aware duration, and we use it as is.
// OSRM and the offline estimate return free-flow times, which in Indian cities are far too optimistic at
// rush hour. Until a traffic-aware provider is configured, those times are stretched by a time-of-day
// factor so the customer sees a believable "arriving in N min". The fare never uses this number:
// it stays on the provider's own durationMin.
//
// Factors can be tuned without a release: VAAYU_TRAFFIC_FACTORS="peak=1.6,day=1.3,night=1.05",
// or switched off with VAAYU_TRAFFIC_ADJUST=off.

const DEFAULT_FACTORS = Object.freeze({ peak: 1.5, day: 1.25, night: 1.05 });
const CITY_UTC_OFFSET_MIN = 330; // India Standard Time; all VAAYU cities are in India.

function parseFactors(raw) {
  const factors = { ...DEFAULT_FACTORS };
  if (!raw) return factors;
  for (const part of String(raw).split(',')) {
    const [key, value] = part.split('=').map((s) => s && s.trim());
    const n = Number(value);
    if (key in factors && Number.isFinite(n) && n >= 1 && n <= 4) factors[key] = n;
  }
  return factors;
}

/** Which traffic band a moment falls in, in the city's local time. */
function trafficBand(date = new Date()) {
  const local = new Date(date.getTime() + CITY_UTC_OFFSET_MIN * 60000);
  const hour = local.getUTCHours();
  const weekday = local.getUTCDay() !== 0; // Sunday is lighter everywhere.
  if (weekday && ((hour >= 8 && hour < 11) || (hour >= 17 && hour < 21))) return 'peak';
  if (hour >= 7 && hour < 23) return 'day';
  return 'night';
}

function trafficFactor(date = new Date(), env = process.env) {
  if (String(env.VAAYU_TRAFFIC_ADJUST || '').toLowerCase() === 'off') return 1;
  return parseFactors(env.VAAYU_TRAFFIC_FACTORS)[trafficBand(date)];
}

/**
 * Expected minutes to arrive for a route. Traffic-aware providers are trusted as they are; free-flow
 * times are stretched by the current band's factor.
 */
function expectedMinutes(route, date = new Date(), env = process.env) {
  const base = Number(route && (route.durationMin ?? route.durationMinutes));
  if (!Number.isFinite(base) || base <= 0) return 0;
  if (route.trafficAware) return Math.max(1, Math.round(base));
  return Math.max(1, Math.round(base * trafficFactor(date, env)));
}

module.exports = { trafficBand, trafficFactor, expectedMinutes, parseFactors, DEFAULT_FACTORS };
