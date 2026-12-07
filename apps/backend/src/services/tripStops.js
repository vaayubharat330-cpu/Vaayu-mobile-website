'use strict';

// Extra stops on an order (up to 3), each a PICKUP or a DROP, visited in the order the customer set.
// The price follows the total route (pickup, every stop in order, final drop); stops themselves cost nothing.
// The final drop keeps its own delivery code. Stops are confirmed by the driver being at the place.

const crypto = require('crypto');

const MAX_STOPS = 3;
const MAX_CODE_TRIES = 5;
const TYPES = new Set(['PICKUP', 'DROP']);

function normalizeStops(raw, { withCodes = false } = {}) {
  if (raw === undefined || raw === null || (Array.isArray(raw) && raw.length === 0)) return { ok: true, stops: [] };
  if (!Array.isArray(raw)) return { ok: false, error: 'Extra stops must be a list.' };
  if (raw.length > MAX_STOPS) return { ok: false, error: `You can add up to ${MAX_STOPS} extra stops.` };
  const stops = [];
  for (let i = 0; i < raw.length; i++) {
    const s = raw[i] && typeof raw[i] === 'object' ? raw[i] : {};
    const lat = Number(s.lat);
    const lng = Number(s.lng);
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180 || (lat === 0 && lng === 0)) {
      return { ok: false, error: `Extra stop ${i + 1} needs a place on the map.` };
    }
    const type = String(s.type || 'DROP').toUpperCase();
    if (!TYPES.has(type)) return { ok: false, error: `Extra stop ${i + 1} must be a pickup or a drop.` };
    const phoneRaw = s.contactPhone == null ? '' : String(s.contactPhone).replace(/\D/g, '').slice(-10);
    if (phoneRaw && !/^[6-9]\d{9}$/.test(phoneRaw)) return { ok: false, error: `Extra stop ${i + 1}: the contact mobile number is not valid.` };
    stops.push({
      id: `S${i + 1}`,
      type,
      address: String(s.address || '').trim().slice(0, 200) || `Stop ${i + 1}`,
      lat, lng,
      status: s.status === 'DONE' ? 'DONE' : 'PENDING',
      doneAt: s.doneAt || null,
      contactPhone: phoneRaw || null,
      // The code the person at this stop gives the driver. Never shown to the driver (see tripSecretRedaction).
      ...(withCodes ? { stopOtp: crypto.randomInt(1000, 10000).toString() } : {}),
    });
  }
  return { ok: true, stops };
}

/** The stop the driver must reach next, or null when every stop is done. */
function nextPendingStop(trip) {
  return (Array.isArray(trip && trip.intermediateStops) ? trip.intermediateStops : []).find(s => s && s.status !== 'DONE') || null;
}

module.exports = { MAX_STOPS, MAX_CODE_TRIES, normalizeStops, nextPendingStop };
