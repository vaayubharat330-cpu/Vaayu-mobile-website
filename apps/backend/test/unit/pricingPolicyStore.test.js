'use strict';
// The admin-editable pricing policy: drafts, checks, preview, publish, history and rollback, and that a
// published change reaches the fares, the server's rules and cancellations.
const test = require('node:test');
const assert = require('node:assert/strict');

const dbPath = require.resolve('../../src/db/database');
let state = {};
const realDb = require.cache[dbPath];
require.cache[dbPath] = { id: dbPath, filename: dbPath, loaded: true, exports: {
  getPricingPolicyState: () => JSON.parse(JSON.stringify(state)),
  savePricingPolicyState: (s) => { state = JSON.parse(JSON.stringify(s)); return state; },
  getSystemSettings: () => ({}), getVehicles: () => [], getTrips: () => []
} };
const store = require('../../src/services/pricing/pricingPolicyStore');
const { computeVehicleFare } = require('../../src/services/pricing/fareRules');
const orderPolicy = require('../../src/services/orderPolicy');
test.after(() => { if (realDb) require.cache[dbPath] = realDb; else delete require.cache[dbPath]; });

const AFTERNOON = '2026-09-29T14:30:00+05:30';
const ace = () => computeVehicleFare({ id: 'v_ace' }, { distanceKm: 10, durationMin: 30 }, { pickupTimestamp: AFTERNOON });
const reset = () => { state = {}; store._resetForTests(); };

test('with nothing published the built-in defaults apply, and they pass every check', () => {
  reset();
  assert.deepEqual(store.validatePolicy(store.defaultPolicy()), []);
  assert.equal(store.getState().published.version, 0);
  assert.equal(ace().baseFare, 221);
});

test('a draft changes nothing until it is published; publishing reaches the fares', () => {
  reset();
  const before = ace().totalFare;
  const p = store.defaultPolicy();
  p.vehicles.V_TATA_ACE.baseFare = 260;
  const saved = store.saveDraft(p, 'admin@vaayu.in');
  assert.deepEqual(saved.errors, []);
  assert.equal(ace().totalFare, before, 'a draft is not live');
  const r = store.publishDraft('admin@vaayu.in', 'Ace base up');
  assert.equal(r.success, true);
  assert.equal(r.version, 1);
  assert.equal(ace().baseFare, 260);
  assert.ok(ace().totalFare > before);
  const st = store.getState();
  assert.equal(st.draft, null);
  assert.equal(st.history[0].publishedBy, 'admin@vaayu.in');
  assert.equal(st.history[0].note, 'Ace base up');
});

test('bad values are refused with a plain message and nothing is published', () => {
  reset();
  const p = store.defaultPolicy();
  p.surges.maxCombined = 3;
  p.tax.fareGstRate = 0.5;
  p.vehicles.V_14FT.slabs = [{ uptoKm: 20, ratePerKm: 30 }, { uptoKm: 10, ratePerKm: 25 }, { uptoKm: null, ratePerKm: 20 }];
  p.platform.costs.push({ id: 'Bad Id', name: '', unit: 'PER_ORDER', amount: -1, enabled: true });
  const r = store.publishPolicy(p, 'x');
  assert.equal(r.success, false);
  const text = r.errors.map((e) => e.message).join(' | ');
  assert.match(text, /Highest total multiplier: must be at most 2/);
  assert.match(text, /GST on transport: must be at most 28%/);
  assert.match(text, /14ft truck: Rate per km: row 2 km must grow/);
  assert.match(text, /its code must be/);
  assert.equal(store.getState().published.version, 0);
});

test('new platform costs and paid features can be added and reach the bill and the split', () => {
  reset();
  const p = store.defaultPolicy();
  p.platform.costs.push({ id: 'ai_checks', name: 'AI document checks', unit: 'PER_ORDER', amount: 1.5, enabled: true });
  p.addOns.push({ id: 'insurance', name: 'Goods insurance', description: 'Covers up to Rs 10,000', enabled: true, mode: 'OPTIONAL', priceType: 'FLAT', amount: 49, driverShare: 0, gstRate: 0.18, vehicles: [], customerTypes: [], outstationOnly: false });
  p.addOns.push({ id: 'fragile', name: 'Fragile handling', enabled: true, mode: 'AUTOMATIC', priceType: 'FLAT', amount: 30, driverShare: 1, gstRate: 0, vehicles: ['V_TATA_ACE'], customerTypes: [], outstationOnly: false });
  assert.equal(store.publishPolicy(p, 'x').success, true);
  const f = ace();
  assert.deepEqual(f.addOns.map((x) => x.id), ['fragile']);
  assert.equal(f.addOnsDriverShare, 30);
  const picked = computeVehicleFare({ id: 'v_ace' }, { distanceKm: 10, durationMin: 30 }, { pickupTimestamp: AFTERNOON, addOnIds: ['insurance'] });
  assert.equal(picked.addOnsPlatformShare, 49);
  const { splitTripPaise } = require('../../src/services/pricing/basicFareSplit');
  const s = splitTripPaise({ totalFare: picked.totalFare, fareBreakdown: picked });
  assert.equal(s.driverNetPaise, Math.round((picked.driverFare + 30) * 100), 'the driver gets his fare and his share of the features');
});

test('preview compares the live policy with the draft for every vehicle and sample trip', () => {
  reset();
  const p = store.defaultPolicy();
  p.vehicles.V_2W.baseFare = 50;
  const r = store.preview(p, { distanceKm: 7, durationMin: 20 });
  assert.equal(r.success, true);
  const bike = r.rows.find((x) => x.trip === 'custom' && x.vehicle === 'V_2W');
  assert.ok(bike.change > 0);
  assert.equal(r.rows.find((x) => x.trip === 'custom' && x.vehicle === 'V_TATA_ACE').change, 0);
  assert.ok(!r.rows.some((x) => x.trip === 'outstation' && x.vehicle === 'V_2W'), 'city-only vehicles are left out of outstation');
});

test('history keeps every version and any of them can be restored', () => {
  reset();
  const p = store.defaultPolicy();
  p.surges.night = 1.3; store.publishPolicy(p, 'a', 'night 1.3');
  p.surges.night = 1.5; store.publishPolicy(p, 'a', 'night 1.5');
  assert.equal(store.getEnginePolicy().surges.night, 1.5);
  const r = store.rollback(1, 'b');
  assert.equal(r.success, true);
  assert.equal(r.version, 3);
  assert.equal(store.getEnginePolicy().surges.night, 1.3);
  assert.equal(store.getState().history[0].note, 'Restored version 1');
  store.rollback(0, 'b');
  assert.equal(store.getEnginePolicy().surges.night, 1.25, 'version 0 is the built-in defaults');
});

test('cancellation rules and the waiting rate follow the published policy', () => {
  reset();
  const p = store.defaultPolicy();
  p.cancellation.customer.V_TATA_ACE = { ...p.cancellation.customer.V_TATA_ACE, baseRupees: 40, perKm: 10, capRupees: 120 };
  p.cancellation.driverShareOfFee = 0.9;
  p.cancellation.customer.V_2W.freeWaitMin = 2;
  store.publishPolicy(p, 'x');
  assert.equal(orderPolicy.customerCancellationFee({ vehicleId: 'v_ace', totalFare: 500 }, 2), 60);
  assert.equal(orderPolicy.DRIVER_SHARE_OF_FEE, 0.9);
  const NOW = Date.now();
  assert.equal(orderPolicy.waitingCharge('v_2w', NOW - 15 * 60000, NOW).chargeableMinutes, 13);
  reset();
});

test('the diff lists what changed, in paths', () => {
  const a = store.defaultPolicy(); const b = store.defaultPolicy();
  b.vehicles.V_17FT.baseFare = 2800; b.operations.businessRegistrationFee = 300;
  const d = store.diff(a, b).map((x) => x.path).sort();
  assert.deepEqual(d, ['operations.businessRegistrationFee', 'vehicles.V_17FT.baseFare']);
});
