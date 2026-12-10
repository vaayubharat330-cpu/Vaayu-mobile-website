'use strict';
// Admin API for Pricing & features: anyone with admin access can read, only a SUPER_ADMIN can change.
const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');

const dbPath = require.resolve('../../src/db/database');
let state = {};
const realDb = require.cache[dbPath];
require.cache[dbPath] = { id: dbPath, filename: dbPath, loaded: true, exports: {
  getPricingPolicyState: () => JSON.parse(JSON.stringify(state)),
  savePricingPolicyState: (s) => { state = JSON.parse(JSON.stringify(s)); return state; },
  getSystemSettings: () => ({}), getVehicles: () => [], getTrips: () => []
} };
const store = require('../../src/services/pricing/pricingPolicyStore');
const { createAdminPricingPolicyRoutes } = require('../../src/http/adminPricingPolicyRoutes');
test.after(() => { if (realDb) require.cache[dbPath] = realDb; else delete require.cache[dbPath]; });

const handler = createAdminPricingPolicyRoutes({ parseJsonBody: (res, body) => { try { return JSON.parse(body); } catch (_) { res.writeHead(400); res.end('{}'); return null; } } });
function call(method, path, body, role = 'SUPER_ADMIN') {
  return new Promise((resolve) => {
    const req = new EventEmitter(); req.method = method; req.user = { role, username: `${role.toLowerCase()}@vaayu.in` };
    const res = { status: 0, writeHead(s) { this.status = s; }, end(b) { resolve({ status: this.status, body: b ? JSON.parse(b) : null }); } };
    handler(req, res, { pathname: path }).then((handled) => { if (!handled) resolve({ status: 404, body: null }); });
    setImmediate(() => { if (body !== undefined) req.emit('data', JSON.stringify(body)); req.emit('end'); });
  });
}

test('read, draft, preview, publish and roll back through the API', async () => {
  state = {}; store._resetForTests();
  const g = await call('GET', '/api/admin/pricing-policy');
  assert.equal(g.status, 200);
  assert.equal(g.body.canEdit, true);
  assert.ok(g.body.spec.sections.length >= 6);
  const p = g.body.published.policy;
  p.vehicles.V_AUTO_CNG.singleHelperFee = 100;
  const d = await call('PUT', '/api/admin/pricing-policy/draft', { policy: p });
  assert.equal(d.status, 200);
  assert.deepEqual(d.body.changes.map((c) => c.path), ['vehicles.V_AUTO_CNG.singleHelperFee']);
  const pv = await call('POST', '/api/admin/pricing-policy/preview', { trip: { distanceKm: 8, helperCount: 1 } });
  assert.equal(pv.body.success, true);
  assert.equal(pv.body.rows.find((r) => r.trip === 'custom' && r.vehicle === 'V_AUTO_CNG').change > 0, true);
  const pub = await call('POST', '/api/admin/pricing-policy/publish', { note: 'Auto helper 100' });
  assert.equal(pub.body.version, 1);
  const g2 = await call('GET', '/api/admin/pricing-policy');
  assert.equal(g2.body.published.policy.vehicles.V_AUTO_CNG.singleHelperFee, 100);
  assert.equal(g2.body.history[0].publishedBy, 'super_admin@vaayu.in');
  const v0 = await call('GET', '/api/admin/pricing-policy/version/0');
  assert.deepEqual(v0.body.changesFromLive.map((c) => c.path), ['vehicles.V_AUTO_CNG.singleHelperFee']);
  const rb = await call('POST', '/api/admin/pricing-policy/rollback', { version: 0 });
  assert.equal(rb.body.success, true);
  assert.equal(store.getPolicy().vehicles.V_AUTO_CNG.singleHelperFee, 90);
});

test('an admin who is not a super admin can look but not change', async () => {
  state = {}; store._resetForTests();
  const g = await call('GET', '/api/admin/pricing-policy', undefined, 'ADMIN');
  assert.equal(g.body.canEdit, false);
  const p = g.body.published.policy;
  p.surges.night = 1.5;
  for (const [m, path, body] of [['PUT', '/draft', { policy: p }], ['POST', '/publish', { policy: p }], ['POST', '/rollback', { version: 0 }], ['DELETE', '/draft']]) {
    const r = await call(m, `/api/admin/pricing-policy${path}`, body, 'ADMIN');
    assert.equal(r.status, 403, `${m} ${path}`);
  }
  assert.equal(store.getEnginePolicy().surges.night, 1.25);
});

test('publishing something invalid is refused with the reasons', async () => {
  state = {}; store._resetForTests();
  const p = store.defaultPolicy(); p.quoteValidMinutes = 0;
  const r = await call('POST', '/api/admin/pricing-policy/publish', { policy: p });
  assert.equal(r.status, 400);
  assert.match(r.body.errors[0].message, /Price held for: must be at least 1/);
});
