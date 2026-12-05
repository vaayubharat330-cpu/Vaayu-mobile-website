'use strict';
// Address search must only offer places in India: outside providers return same-named places worldwide.
const test = require('node:test');
const assert = require('node:assert');
const { LocationSearchService, isInIndia } = require('../../src/map-engine/geocoding');

test('isInIndia accepts Indian coordinates and rejects foreign ones', () => {
  assert.strictEqual(isInIndia(17.3616, 78.4747), true); // Hyderabad
  assert.strictEqual(isInIndia(28.61, 77.21), true); // Delhi
  assert.strictEqual(isInIndia(-34.92, 138.6), false); // Adelaide
  assert.strictEqual(isInIndia(43.73, -79.27), false); // Toronto
});

test('outside provider results outside India are dropped, and providers are asked for India only', async () => {
  const svc = new LocationSearchService();
  const urls = [];
  svc.httpJson = async (url) => {
    urls.push(url);
    return {
      features: [
        { geometry: { coordinates: [138.6, -34.92] }, properties: { name: 'Charminar', city: 'Adelaide', country: 'Australia' } },
        { geometry: { coordinates: [78.4747, 17.3616] }, properties: { name: 'Charminar Bus Stop', city: 'Hyderabad', country: 'India' } }
      ]
    };
  };
  svc.nominatimJson = async (url) => { urls.push(url); return []; };

  const results = await svc.fetchExternalProviders('charminar', 17.485, 78.404, { explicitCity: null });
  assert.deepStrictEqual(results.map(r => r.title), ['Charminar Bus Stop']);
  assert.match(urls[0], /&bbox=68\.1,6\.5,97\.5,35\.7/);

  svc.httpJson = async () => ({ features: [] });
  urls.length = 0;
  await svc.fetchExternalProviders('some street', 17.485, 78.404, { explicitCity: null });
  assert.match(urls.find(u => u.includes('/search?')) || '', /&countrycodes=in/);
});

test('search keeps places near the customer unless they name another city', async () => {
  const svc = new LocationSearchService();
  svc.httpJson = async () => ({
    features: [
      { geometry: { coordinates: [72.85, 19.17] }, properties: { name: 'Inorbit Mall', city: 'Mumbai', country: 'India' } },
      { geometry: { coordinates: [83.30, 17.73] }, properties: { name: 'Inorbit Mall', city: 'Visakhapatnam', country: 'India' } },
      { geometry: { coordinates: [78.384, 17.436] }, properties: { name: 'Inorbit Mall', city: 'Hyderabad', country: 'India' } }
    ]
  });
  svc.nominatimJson = async () => [];
  const near = await svc.search('inorbit mall zzq', 17.4435, 78.3772);
  assert.ok(near.results.length >= 1);
  assert.ok(near.results.every((r) => r.distanceKm <= 80), JSON.stringify(near.results.map((r) => [r.title, r.distanceKm])));
});
