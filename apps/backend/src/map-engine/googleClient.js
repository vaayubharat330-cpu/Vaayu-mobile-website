'use strict';
// The four Google calls Vaayu uses, all behind the usage guard (cache first, then a capped paid call).
//   geocodeSearch   Places Text Search    text -> places with coordinates          (service "search")
//   geocodeReverse  Geocoding API         coordinates -> address                   (service "geocode")
//   computeRoute    Routes API            road distance, traffic ETA, line         (service "routes")
//   computeMatrix   Routes API (matrix)   road time from several drivers to a pickup (service "matrix", billed per pair)
// These use Google's current APIs (the old Directions and Distance Matrix APIs are not offered to new projects).
const { googleGuard, GoogleCapError } = require('./googleGuard');

const DAY = 24 * 3600 * 1000;
const r4 = (n) => Number(n).toFixed(4);
const r2 = (n) => Number(n).toFixed(2);

function typeToConfidence(locationType) {
  switch (locationType) {
    case 'ROOFTOP': return { confidence: 0.95, confidenceLevel: 'HIGH_CONFIDENCE', requiresPinConfirmation: false };
    case 'RANGE_INTERPOLATED': return { confidence: 0.75, confidenceLevel: 'APPROXIMATE', requiresPinConfirmation: false };
    case 'GEOMETRIC_CENTER': return { confidence: 0.65, confidenceLevel: 'APPROXIMATE', requiresPinConfirmation: false };
    default: return { confidence: 0.45, confidenceLevel: 'APPROXIMATE', requiresPinConfirmation: true };
  }
}

function component(result, ...types) {
  const c = (result.address_components || []).find((x) => types.some((t) => (x.types || []).includes(t)));
  return c ? c.long_name : null;
}

function addressDetails(result) {
  return {
    houseNumber: component(result, 'street_number'),
    street: component(result, 'route'),
    locality: component(result, 'sublocality_level_1', 'sublocality', 'neighborhood'),
    city: component(result, 'locality'),
    state: component(result, 'administrative_area_level_1'),
    pincode: component(result, 'postal_code'),
    country: component(result, 'country') || 'India'
  };
}

function googleError(data, label) {
  const status = data && data.status;
  if (status === 'OK' || status === 'ZERO_RESULTS') return null;
  const e = new Error(`Google ${label} answered ${status || 'no status'}${data && data.error_message ? ': ' + googleGuard.redact(data.error_message) : ''}`);
  e.googleStatus = status;
  return e;
}

// Text search through Places API (New) Text Search (the test key does not include the Geocoding API).
// Returns places with coordinates, shaped like the other providers' data.
async function geocodeSearch(query, near) {
  const q = String(query || '').trim().toLowerCase().replace(/\s+/g, ' ');
  const bias = near && Number.isFinite(near.lat) && Number.isFinite(near.lng) ? near : null;
  const key = `gs:${q}|${bias ? r2(bias.lat) + ',' + r2(bias.lng) : ''}`;
  const { value, cached } = await googleGuard.run('search', key, 14 * DAY, async () => {
    const body = { textQuery: q, regionCode: 'IN', languageCode: 'en', maxResultCount: 8 };
    if (bias) body.locationBias = { circle: { center: { latitude: Number(r2(bias.lat)), longitude: Number(r2(bias.lng)) }, radius: 30000 } };
    const data = await googleGuard.request({
      method: 'POST', url: 'https://places.googleapis.com/v1/places:searchText', body,
      fieldMask: 'places.id,places.displayName,places.formattedAddress,places.location,places.types,places.addressComponents'
    });
    return ((data && data.places) || []).slice(0, 8).map((p) => {
      const comp = (...types) => { const c = (p.addressComponents || []).find((x) => types.some((t) => (x.types || []).includes(t))); return c ? c.longText : null; };
      const name = p.displayName && p.displayName.text;
      return {
        placeId: p.id,
        name,
        address: name && p.formattedAddress && !p.formattedAddress.startsWith(name) ? `${name}, ${p.formattedAddress}` : p.formattedAddress,
        lat: p.location.latitude,
        lng: p.location.longitude,
        // Places returns a named place or address, not a rooftop grade: treat named places as precise.
        locationType: name ? 'ROOFTOP' : 'GEOMETRIC_CENTER',
        types: p.types || [],
        details: {
          houseNumber: comp('street_number'), street: comp('route'),
          locality: comp('sublocality_level_1', 'sublocality', 'neighborhood'),
          city: comp('locality'), state: comp('administrative_area_level_1'),
          pincode: comp('postal_code'), country: comp('country') || 'India'
        }
      };
    });
  });
  return { places: value, cached };
}

async function geocodeReverse(lat, lng) {
  const key = `gr:${r4(lat)},${r4(lng)}`;
  const { value, cached } = await googleGuard.run('geocode', key, 30 * DAY, async () => {
    const url = `https://maps.googleapis.com/maps/api/geocode/json?latlng=${r4(lat)},${r4(lng)}&language=en&result_type=street_address|premise|subpremise|route|sublocality`;
    let data = await googleGuard.request({ url, keyInUrl: true });
    const err = googleError(data, 'reverse geocoding');
    if (err) throw err;
    const r = (data.results || [])[0];
    if (!r) return { none: true };
    return { address: r.formatted_address, placeId: r.place_id, locationType: r.geometry.location_type, details: addressDetails(r) };
  });
  return { result: value && !value.none ? value : null, cached };
}

const latLng = (p) => ({ latitude: Number(p.lat), longitude: Number(p.lng) });
const seconds = (d) => Number(String(d || '0s').replace('s', '')) || 0;

// Road route with traffic-aware time. waypoints: [{lat,lng}, ...] (first = origin, last = destination).
async function computeRoute(waypoints) {
  if (!Array.isArray(waypoints) || waypoints.length < 2) return null;
  const key = 'rt:' + waypoints.map((w) => `${r4(w.lat)},${r4(w.lng)}`).join('>');
  const { value, cached } = await googleGuard.run('routes', key, 20 * 60 * 1000, async () => {
    const body = {
      origin: { location: { latLng: latLng(waypoints[0]) } },
      destination: { location: { latLng: latLng(waypoints[waypoints.length - 1]) } },
      travelMode: 'DRIVE',
      routingPreference: 'TRAFFIC_AWARE',
      polylineEncoding: 'ENCODED_POLYLINE'
    };
    if (waypoints.length > 2) body.intermediates = waypoints.slice(1, -1).map((w) => ({ location: { latLng: latLng(w) } }));
    const data = await googleGuard.request({
      method: 'POST', url: 'https://routes.googleapis.com/directions/v2:computeRoutes', body,
      fieldMask: 'routes.duration,routes.staticDuration,routes.distanceMeters,routes.polyline.encodedPolyline'
    });
    const route = data && data.routes && data.routes[0];
    if (!route) return null;
    return {
      distanceMeters: Number(route.distanceMeters) || 0,
      durationSec: seconds(route.duration),
      staticDurationSec: seconds(route.staticDuration),
      encodedPolyline: route.polyline ? route.polyline.encodedPolyline : null
    };
  });
  return value ? { ...value, cached } : null;
}

// Road time from each origin to one destination. Google bills per origin-destination pair, so the guard
// is charged one call per pair and the caller should pass only a few nearest candidates.
async function computeMatrix(origins, destination) {
  if (!Array.isArray(origins) || !origins.length || !destination) return [];
  const list = origins.slice(0, 10);
  const key = 'mx:' + list.map((o) => `${r2(o.lat)},${r2(o.lng)}`).join(';') + '>' + `${r4(destination.lat)},${r4(destination.lng)}`;
  const { value, cached } = await googleGuard.run('matrix', key, 3 * 60 * 1000, async () => {
    const body = {
      origins: list.map((o) => ({ waypoint: { location: { latLng: latLng(o) } } })),
      destinations: [{ waypoint: { location: { latLng: latLng(destination) } } }],
      travelMode: 'DRIVE', routingPreference: 'TRAFFIC_AWARE'
    };
    const data = await googleGuard.request({
      method: 'POST', url: 'https://routes.googleapis.com/distanceMatrix/v2:computeRouteMatrix', body,
      fieldMask: 'originIndex,destinationIndex,duration,distanceMeters,condition'
    });
    const rows = Array.isArray(data) ? data : (data && data.elements) || [];
    return rows.filter((r) => !r.condition || r.condition === 'ROUTE_EXISTS').map((r) => ({
      originIndex: r.originIndex || 0, durationSec: seconds(r.duration), distanceMeters: Number(r.distanceMeters) || 0
    }));
  }, list.length);
  return (value || []).map((r) => ({ ...r, cached }));
}

// ---- typing suggestions (Places Autocomplete) and the exact point of the one picked (Place Details) ----
// Google bills the pick, not each keystroke, as long as one session token covers the typing and the pick.
// The server keeps one token per client and renews it after a pick, so the apps and pages need not send one.
const crypto = require('crypto');
const sessions = new Map();
function sessionFor(clientKey) {
  const now = Date.now();
  const cur = sessions.get(clientKey);
  if (cur && now - cur.at < 3 * 60 * 1000) return cur.token;
  const token = crypto.randomUUID();
  sessions.set(clientKey, { token, at: now });
  if (sessions.size > 5000) for (const [k, v] of sessions) if (now - v.at > 3 * 60 * 1000) sessions.delete(k);
  return token;
}
function endSession(clientKey) { sessions.delete(clientKey); }

async function autocomplete(query, near, clientKey = 'anon') {
  const q = String(query || '').trim().toLowerCase().replace(/\s+/g, ' ');
  const bias = near && Number.isFinite(near.lat) && Number.isFinite(near.lng) ? near : null;
  const key = `ac:${q}|${bias ? r2(bias.lat) + ',' + r2(bias.lng) : ''}`;
  const { value, cached } = await googleGuard.run('autocomplete', key, 24 * 3600 * 1000, async () => {
    const body = { input: q, includedRegionCodes: ['in'], languageCode: 'en', sessionToken: sessionFor(clientKey) };
    if (bias) { body.locationBias = { circle: { center: { latitude: Number(r2(bias.lat)), longitude: Number(r2(bias.lng)) }, radius: 50000 } }; body.origin = { latitude: bias.lat, longitude: bias.lng }; }
    const data = await googleGuard.request({ method: 'POST', url: 'https://places.googleapis.com/v1/places:autocomplete', body });
    return ((data && data.suggestions) || []).filter((x) => x.placePrediction).slice(0, 8).map((x) => {
      const p = x.placePrediction;
      const sf = p.structuredFormat || {};
      return {
        placeId: p.placeId,
        title: (sf.mainText && sf.mainText.text) || (p.text && p.text.text) || '',
        subtitle: (sf.secondaryText && sf.secondaryText.text) || '',
        address: (p.text && p.text.text) || '',
        distanceMeters: Number.isFinite(p.distanceMeters) ? p.distanceMeters : null,
        types: p.types || []
      };
    });
  });
  return { suggestions: value, cached };
}

async function placeDetails(placeId, clientKey = 'anon') {
  const id = String(placeId || '').trim();
  if (!/^[A-Za-z0-9_-]{10,200}$/.test(id)) throw new Error('Bad place id');
  const { value, cached } = await googleGuard.run('details', `pd:${id}`, 30 * DAY, async () => {
    const token = sessionFor(clientKey);
    const p = await googleGuard.request({
      url: `https://places.googleapis.com/v1/places/${id}?sessionToken=${encodeURIComponent(token)}&languageCode=en`,
      fieldMask: 'id,displayName,formattedAddress,location,types,addressComponents'
    });
    endSession(clientKey);
    const comp = (...types) => { const c = (p.addressComponents || []).find((x) => types.some((t) => (x.types || []).includes(t))); return c ? c.longText : null; };
    const name = p.displayName && p.displayName.text;
    return {
      placeId: p.id, name,
      address: name && p.formattedAddress && !p.formattedAddress.startsWith(name) ? `${name}, ${p.formattedAddress}` : p.formattedAddress,
      lat: p.location.latitude, lng: p.location.longitude, types: p.types || [],
      details: {
        houseNumber: comp('street_number'), street: comp('route'),
        locality: comp('sublocality_level_1', 'sublocality', 'neighborhood'),
        city: comp('locality'), state: comp('administrative_area_level_1'),
        pincode: comp('postal_code'), country: comp('country') || 'India'
      }
    };
  });
  return { place: value, cached };
}

// What a page or app needs to draw a Google map. Each fresh hand-out of the key counts as one map load against the
// daily cap (the same client is not counted again for an hour). Without Google, or at the cap, the OpenStreetMap map is used.
const mapGrants = new Map();
function mapConfig(clientKey = 'anon') {
  if (!googleGuard.isConfigured()) return { provider: 'osm' };
  const now = Date.now();
  const last = mapGrants.get(clientKey);
  if (!(last && now - last < 3600 * 1000)) {
    try { googleGuard.consume('maploads'); } catch (e) {
      if (e instanceof GoogleCapError) return { provider: 'osm', googleLimit: true, message: e.message };
      throw e;
    }
    mapGrants.set(clientKey, now);
    if (mapGrants.size > 5000) for (const [k, v] of mapGrants) if (now - v > 3600 * 1000) mapGrants.delete(k);
  }
  // A separate website key (GOOGLE_MAPS_WEB_KEY, limited to Maps JavaScript API and our sites) is used when set;
  // otherwise the single key is handed out (testing only).
  return { provider: 'google', key: process.env.GOOGLE_MAPS_WEB_KEY || googleGuard.getKey() };
}
module.exports = { mapConfig, autocomplete, placeDetails,  geocodeSearch, geocodeReverse, computeRoute, computeMatrix, typeToConfidence, GoogleCapError };
