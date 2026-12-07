'use strict';
// A customer who cancelled late owes a fee that is added to the next booking. The estimate must show it
// before they book, which needs the signed-in customer to be known on the (otherwise public) estimate route.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { createTripBookingRoutes } = require('../../src/http/tripBookingRoutes');

function run({ signedIn, dues }) {
  const guardCalls = [];
  const routes = createTripBookingRoutes({
    db: { getCustomerDues: (id) => (id === 'cust_1' ? dues : []) },
    fareQuoteProvider: { getFareQuote: async () => ({ success: true, estimates: [] }) },
    isAdminFeatureEnabled: () => true,
    parseJsonBody: (res, body) => JSON.parse(body),
    redisRateLimiter: { checkRateLimit: async () => ({ allowed: true }) },
    enforceSecurityChecks: async (req, res, opts) => { guardCalls.push(opts); if (req.headers.authorization) req.user = { id: 'cust_1', role: 'CUSTOMER' }; return true; },
    crypto: require('node:crypto'), logger: console, metricsService: {},
  });
  const req = new EventEmitter(); req.method = 'POST'; req.headers = signedIn ? { authorization: 'Bearer x' } : {};
  let out = '';
  const res = { writeHead() {}, end(b) { out = b; res.done(); } };
  return new Promise((resolve) => {
    res.done = () => resolve({ body: JSON.parse(out), guardCalls });
    routes(req, res, { pathname: '/api/trips/estimate' });
    req.emit('data', JSON.stringify({ pickupLat: 17.45, pickupLng: 78.38, dropLat: 17.43, dropLng: 78.39, vehicleId: 'v_ace' }));
    req.emit('end');
  });
}

test('estimate shows the signed-in customer an unpaid cancellation fee', async () => {
  const r = await run({ signedIn: true, dues: [{ rupees: 60 }, { rupees: 40 }] });
  assert.equal(r.body.previousCancellationFee, 100);
});

test('estimate shows no fee when nothing is owed, or when nobody is signed in', async () => {
  assert.equal((await run({ signedIn: true, dues: [] })).body.previousCancellationFee, undefined);
  const anon = await run({ signedIn: false, dues: [{ rupees: 100 }] });
  assert.equal(anon.body.previousCancellationFee, undefined);
  assert.equal(anon.guardCalls.length, 0, 'anonymous estimates skip the sign-in check');
});
