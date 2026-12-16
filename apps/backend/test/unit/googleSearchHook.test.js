'use strict';
// Address search and reverse geocoding with Google switched on, using a pretend Google (no real calls).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { googleGuard } = require('../../src/map-engine/googleGuard');
const { LocationSearchService } = require('../../src/map-engine/geocoding');

function setup(cap) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-'));
  process.env.GOOGLE_MAPS_API_KEY = 'AIzaFAKE-test-key-0000000000000000';
  process.env.GOOGLE_DAILY_CAP = String(cap);
  delete process.env.GOOGLE_AT_CAP;
  Object.assign(googleGuard, { dir, usageFile: path.join(dir, 'u.json'), cacheFile: path.join(dir, 'c.json'), usage: null, cache: null });
  delete googleGuard.settleLatest; // drop any instant-settle override from an earlier test
  const seen = [];
  googleGuard.transport = async ({ url, body }) => {
    seen.push(url);
    if (/latlng=/.test(url)) return { status: 'OK', results: [{ place_id: 'r1', formatted_address: '12 Test Road, Madhapur, Hyderabad', geometry: { location: { lat: 17.4, lng: 78.4 }, location_type: 'ROOFTOP' }, address_components: [] }] };
    if (/places:autocomplete/.test(url)) return { suggestions: [{ placePrediction: { placeId: 'ChIJqwertyTowers01', text: { text: 'Qwerty Towers, Gachibowli, Hyderabad' }, structuredFormat: { mainText: { text: 'Qwerty Towers' }, secondaryText: { text: 'Gachibowli, Hyderabad' } }, distanceMeters: 1200 } }] };
    if (/places\/ChIJqwertyTowers01/.test(url)) return { id: 'ChIJqwertyTowers01', displayName: { text: 'Qwerty Towers' }, formattedAddress: 'Gachibowli, Hyderabad 500032', location: { latitude: 17.4401, longitude: 78.3489 }, addressComponents: [{ longText: 'Hyderabad', types: ['locality'] }] };
    return {};
  };
  return seen;
}
const svc = () => { const s = new LocationSearchService(); s.fetchExternalProviders = async () => { throw new Error('free providers must not be used'); }; return s; };
const noWait = () => { googleGuard.settleLatest = async () => true; };

test('typing gives Google suggestions without coordinates, and the repeat is free', async () => {
  const seen = setup(50); noWait();
  const a = await svc().search('Qwerty Towers Gachibowli', 17.44, 78.35, { clientKey: 't1', suggest: true });
  const g = a.results.find((r) => r.source === 'GOOGLE');
  assert.ok(g && g.needsResolve && g.placeId === 'ChIJqwertyTowers01' && g.title === 'Qwerty Towers');
  const b = await svc().search('qwerty  towers gachibowli', 17.44, 78.35, { clientKey: 't1', suggest: true });
  assert.ok(b.results.length);
  assert.equal(seen.length, 1);
});

test('tapping a suggestion gets its exact point from Google once', async () => {
  const seen = setup(50);
  const s = svc();
  const r = await s.resolvePlace('ChIJqwertyTowers01', 17.44, 78.35, 't1b');
  assert.equal(r.success, true);
  assert.equal(r.place.lat, 17.4401);
  assert.equal(r.place.addressDetails.city, 'Hyderabad');
  await s.resolvePlace('ChIJqwertyTowers01', 17.44, 78.35, 't1b');
  assert.equal(seen.length, 1);
});

test('at the daily limit the search says so and the free providers are not used', async () => {
  setup(50); noWait();
  process.env.GOOGLE_CAP_AUTOCOMPLETE = '1';
  await svc().search('Alpha Bravo Charlie Lane', 17.44, 78.35, { clientKey: 't2', suggest: true });
  const r = await svc().search('Delta Echo Foxtrot Lane', 17.44, 78.35, { clientKey: 't2', suggest: true });
  delete process.env.GOOGLE_CAP_AUTOCOMPLETE;
  assert.equal(r.googleLimit, true);
  assert.match(r.googleMessage, /limit/i);
});

test('typing on: only the last query is sent to Google', async () => {
  const seen = setup(50);
  const s = svc();
  const p1 = s.search('Hotel Zeta Gachib', 17.44, 78.35, { clientKey: 't3', suggest: true });
  await new Promise((r) => setTimeout(r, 20));
  const p2 = s.search('Hotel Zeta Gachibowli', 17.44, 78.35, { clientKey: 't3', suggest: true });
  const [a, b] = await Promise.all([p1, p2]);
  assert.equal(a.superseded, true);
  assert.ok(!b.superseded);
  assert.equal(seen.length, 1);
});

test('reverse geocode uses Google and caches by rounded position', async () => {
  const seen = setup(50);
  process.env.GOOGLE_REVERSE = '1';
  const s = svc();
  const a = await s.reverseGeocode(17.40001, 78.40001);
  const b = await s.reverseGeocode(17.40002, 78.40002);
  assert.equal(a.source, 'GOOGLE_REVERSE');
  assert.equal(b.source, 'GOOGLE_REVERSE');
  assert.equal(seen.length, 1);
  delete process.env.GOOGLE_REVERSE;
});

test('without a key nothing changes: Google is not called', async () => {
  const seen = setup(50);
  delete process.env.GOOGLE_MAPS_API_KEY;
  const s = new LocationSearchService();
  s.fetchExternalProviders = async () => [];
  await s.search('Nowhere Special Street', 17.44, 78.35, { clientKey: 't5' });
  assert.equal(seen.length, 0);
});

test('several Google suggestions all come through, and our own landmark list does not crowd them out', async () => {
  setup(50); noWait();
  googleGuard.transport = async () => ({ suggestions: ['One', 'Two', 'Three'].map((n, i) => ({ placePrediction: { placeId: 'ChIJmany0000' + i, text: { text: `${n} Place, Hyderabad` }, structuredFormat: { mainText: { text: `${n} Place` }, secondaryText: { text: 'Hyderabad' } }, distanceMeters: 1000 * (i + 1) } })) });
  const r = await svc().search('madhapur', 17.44, 78.38, { clientKey: 't6', suggest: true });
  const google = r.results.filter((x) => x.source === 'GOOGLE');
  assert.equal(google.length, 3);
  assert.equal(r.results.length, 3);
});
