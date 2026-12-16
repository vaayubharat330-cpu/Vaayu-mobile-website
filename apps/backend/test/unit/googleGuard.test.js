'use strict';
// Google usage guard: caps, cache, key hiding, and the four Google calls with a pretend Google (no real calls).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { GoogleGuard, GoogleCapError } = require('../../src/map-engine/googleGuard');
const { googleGuard } = require('../../src/map-engine/googleGuard');
const client = require('../../src/map-engine/googleClient');

const KEY = 'AIzaFAKE-test-key-0000000000000000';
function fresh(overrides = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gg-'));
  process.env.GOOGLE_MAPS_API_KEY = KEY;
  delete process.env.GOOGLE_MAPS_DISABLED;
  for (const k of Object.keys(process.env)) if (k.startsWith('GOOGLE_CAP_')) delete process.env[k];
  process.env.GOOGLE_DAILY_CAP = String(overrides.cap || 50);
  return new GoogleGuard({ dir, now: overrides.now });
}

test('same question twice is paid once', async () => {
  const g = fresh();
  let calls = 0;
  const a = await g.run('geocode', 'k1', 1000 * 60, async () => { calls++; return { v: 1 }; });
  const b = await g.run('geocode', 'k1', 1000 * 60, async () => { calls++; return { v: 2 }; });
  assert.equal(calls, 1);
  assert.equal(a.cached, false);
  assert.equal(b.cached, true);
  assert.deepEqual(b.value, { v: 1 });
  assert.equal(g.status().total.used, 1);
  assert.equal(g.status().cacheHitsToday, 1);
});

test('the total daily cap stops paid calls and says why', async () => {
  const g = fresh({ cap: 3 });
  process.env.GOOGLE_CAP_SEARCH = '10';
  for (let i = 0; i < 3; i++) await g.run('search', 'q' + i, 1000, async () => ({ i }));
  await assert.rejects(() => g.run('search', 'q9', 1000, async () => ({})), (e) => e instanceof GoogleCapError && e.code === 'GOOGLE_DAILY_CAP' && /reset/.test(e.message));
  assert.equal(g.status().total.used, 3);
  assert.equal(g.status().blockedToday, 1);
  // A cached answer is still served at the cap.
  const hit = await g.run('search', 'q1', 1000, async () => ({}));
  assert.equal(hit.cached, true);
});

test('each service has its own cap', async () => {
  const g = fresh({ cap: 50 });
  process.env.GOOGLE_CAP_MATRIX = '2';
  await g.run('matrix', 'a', 1000, async () => 1);
  await g.run('matrix', 'b', 1000, async () => 1);
  await assert.rejects(() => g.run('matrix', 'c', 1000, async () => 1), /Google matrix/);
  await g.run('routes', 'r', 1000, async () => 1); // another service is unaffected
});

test('a matrix is charged one call per pair', async () => {
  const g = fresh({ cap: 10 });
  process.env.GOOGLE_CAP_MATRIX = '10';
  await g.run('matrix', 'm', 1000, async () => 1, 4);
  assert.equal(g.status().services.matrix.used, 4);
  await assert.rejects(() => g.run('matrix', 'm2', 1000, async () => 1, 7), GoogleCapError);
});

test('counts and cache survive a restart, and a new India day starts at zero', async () => {
  let t = Date.parse('2026-12-16T10:00:00Z');
  const g = fresh({ now: () => t });
  await g.run('geocode', 'x', 1000 * 3600, async () => ({ ok: 1 }));
  g.flush();
  const g2 = new GoogleGuard({ dir: g.dir, now: () => t });
  assert.equal(g2.status().total.used, 1);
  assert.equal((await g2.run('geocode', 'x', 1000 * 3600, async () => ({ no: 1 }))).cached, true);
  t += 24 * 3600 * 1000;
  const g3 = new GoogleGuard({ dir: g.dir, now: () => t });
  assert.equal(g3.status().total.used, 0);
});

test('the key never appears in errors or status', async () => {
  const g = fresh();
  g.transport = async () => { throw new Error(`failed https://x/y?key=${KEY}&a=1 using ${KEY}`); };
  await assert.rejects(() => g.run('geocode', 'k', 1000, () => g.request({ url: 'https://x' })), (e) => !e.message.includes(KEY));
  assert.ok(!JSON.stringify(g.status()).includes(KEY));
});

test('not configured: no paid call is attempted', async () => {
  const g = fresh();
  delete process.env.GOOGLE_MAPS_API_KEY;
  let called = false;
  await assert.rejects(() => g.run('geocode', 'n', 1000, async () => { called = true; }), (e) => e.code === 'GOOGLE_NOT_CONFIGURED');
  assert.equal(called, false);
});

test('search waits until typing stops: only the latest query goes on', async () => {
  const g = fresh();
  const first = g.settleLatest('c1', 'madha', 50);
  await new Promise((r) => setTimeout(r, 10));
  const second = g.settleLatest('c1', 'madhapur', 50);
  assert.equal(await first, false);
  assert.equal(await second, true);
});

function useFake(transport) {
  const g = fresh();
  Object.assign(googleGuard, { dir: g.dir, usageFile: g.usageFile, cacheFile: g.cacheFile, usage: null, cache: null, transport });
  return googleGuard;
}

test('address search uses Places Text Search, maps the result and caches it', async () => {
  let n = 0;
  useFake(async ({ method, url, body, fieldMask }) => {
    n++;
    assert.equal(method, 'POST');
    assert.match(url, /places\.googleapis\.com\/v1\/places:searchText/);
    assert.equal(body.textQuery, 'inorbit mall');
    assert.ok(/places\.location/.test(fieldMask));
    return { places: [{ id: 'p1', displayName: { text: 'Inorbit Mall' }, formattedAddress: 'Madhapur, Hyderabad 500081', location: { latitude: 17.4337, longitude: 78.3869 }, types: ['shopping_mall'], addressComponents: [{ longText: 'Hyderabad', types: ['locality'] }, { longText: '500081', types: ['postal_code'] }] }] };
  });
  const a = await client.geocodeSearch('Inorbit  Mall', { lat: 17.45, lng: 78.38 });
  const b = await client.geocodeSearch('inorbit mall', { lat: 17.451, lng: 78.381 });
  assert.equal(n, 1);
  assert.equal(a.places[0].lat, 17.4337);
  assert.equal(a.places[0].details.pincode, '500081');
  assert.equal(a.places[0].address, 'Inorbit Mall, Madhapur, Hyderabad 500081');
  assert.equal(b.cached, true);
});

test('route is traffic aware, decoded fields come back, and the second ask is free', async () => {
  let n = 0;
  useFake(async ({ method, url, body, fieldMask }) => {
    n++;
    assert.equal(method, 'POST');
    assert.match(url, /routes\.googleapis\.com\/directions\/v2:computeRoutes/);
    assert.equal(body.routingPreference, 'TRAFFIC_AWARE');
    assert.ok(/routes\.duration/.test(fieldMask));
    return { routes: [{ distanceMeters: 5200, duration: '780s', staticDuration: '600s', polyline: { encodedPolyline: '_p~iF~ps|U_ulLnnqC' } }] };
  });
  const w = [{ lat: 17.44, lng: 78.38 }, { lat: 17.40, lng: 78.48 }];
  const r = await client.computeRoute(w);
  assert.equal(r.distanceMeters, 5200);
  assert.equal(r.durationSec, 780);
  assert.equal((await client.computeRoute(w)).cached, true);
  assert.equal(n, 1);
});

test('matrix returns road time per driver and is charged per pair', async () => {
  useFake(async ({ body }) => body.origins.map((_, i) => ({ originIndex: i, destinationIndex: 0, duration: `${(i + 1) * 100}s`, distanceMeters: (i + 1) * 1000, condition: 'ROUTE_EXISTS' })));
  const rows = await client.computeMatrix([{ lat: 17.4, lng: 78.4 }, { lat: 17.41, lng: 78.41 }, { lat: 17.42, lng: 78.42 }], { lat: 17.43, lng: 78.43 });
  assert.equal(rows.length, 3);
  assert.equal(rows[2].durationSec, 300);
  assert.equal(googleGuard.status().services.matrix.used, 3);
});

test('Google refusing the key gives a readable error without the key', async () => {
  useFake(async () => ({ status: 'REQUEST_DENIED', error_message: `The provided API key is invalid. key=${KEY}` }));
  await assert.rejects(() => client.geocodeReverse(17.1, 78.1), (e) => /REQUEST_DENIED/.test(e.message) && !e.message.includes(KEY));
});

test('map config hands the key out once an hour per client and stops at the map-load cap', async () => {
  useFake(async () => ({}));
  process.env.GOOGLE_CAP_MAPLOADS = '2';
  const a = client.mapConfig('mc1');
  assert.equal(a.provider, 'google');
  assert.equal(client.mapConfig('mc1').provider, 'google');
  assert.equal(googleGuard.status().services.maploads.used, 1);
  assert.equal(client.mapConfig('mc2').provider, 'google');
  const capped = client.mapConfig('mc3');
  assert.equal(capped.provider, 'osm');
  assert.equal(capped.googleLimit, true);
  assert.ok(!JSON.stringify(capped).includes(KEY));
  delete process.env.GOOGLE_CAP_MAPLOADS;
  process.env.GOOGLE_MAPS_DISABLED = '1';
  assert.deepEqual(client.mapConfig('mc4'), { provider: 'osm' });
  delete process.env.GOOGLE_MAPS_DISABLED;
});
