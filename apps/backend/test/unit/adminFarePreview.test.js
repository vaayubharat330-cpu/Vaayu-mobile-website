process.env.NODE_ENV = 'test';
process.env.ENABLE_DEV_REDIS = 'false';
const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { createAdminFareRoutes } = require('../../src/http/adminFareRoutes');

const VEHICLES = [
  { id: 'v_2w', name: 'Bike', baseFare: 30, includedKm: 2, perKmRate: 8, perMinRate: 0.5, helperCharge: 0 },
  { id: 'v_ace', name: 'Ace', baseFare: 120, includedKm: 3, perKmRate: 17.5, perMinRate: 1.1, helperCharge: 200 }
];
const db = { getVehicles: () => VEHICLES, getSystemSettings: () => ({ surgeMultiplier: 1 }) };
const parseJsonBody = (res, body) => { try { return JSON.parse(body); } catch (e) { res.writeHead(400); res.end('{}'); return null; } };
const handler = createAdminFareRoutes({ db, parseJsonBody });

function call(method, path, payload) {
  return new Promise((resolve) => {
    const req = new EventEmitter();
    req.method = method;
    const res = { writeHead(status) { this.status = status; }, end(text) { resolve({ handled: true, status: this.status, body: text ? JSON.parse(text) : null }); } };
    handler(req, res, { pathname: path }).then((handled) => {
      if (!handled) return resolve({ handled: false });
      req.emit('data', JSON.stringify(payload || {}));
      req.emit('end');
    });
  });
}

test('other paths and methods are not handled', async () => {
  assert.equal((await call('GET', '/api/admin/fare/preview')).handled, false);
  assert.equal((await call('POST', '/api/admin/fare/other')).handled, false);
});

test('a typed distance and time gives every vehicle its fare, platform fee, GST and driver share', async () => {
  const r = await call('POST', '/api/admin/fare/preview', { distanceKm: 10, durationMin: 30, helperCount: 1, extraDrops: 1, waitingMinutes: 9 });
  assert.equal(r.status, 200);
  assert.equal(r.body.trip.mode, 'MANUAL');
  const ace = r.body.rows.find((x) => x.vehicleId === 'v_ace');
  // Tata Ace rate card: one helper ₹130, stops have no fee of their own, 30 minutes of loading free.
  assert.equal(ace.breakdown.helperFee, 130);
  assert.equal(ace.breakdown.extraDropsFee, 0);
  assert.equal(ace.breakdown.waitingFee, 0);
  // The driver keeps the driver fare; the platform fee (with rounding) and GST are on top.
  assert.equal(ace.driverNet, ace.breakdown.driverFare);
  assert.ok(Math.abs(ace.driverNet + ace.commission + ace.gstOnCommission - ace.totalFare) < 0.01);
  assert.ok(Math.abs(ace.gstOnCommission - (ace.breakdown.platformFeeGst + ace.breakdown.fareGst)) < 0.01);
  assert.ok(ace.totalFare > ace.breakdown.driverFare);
  assert.equal(r.body.rows.length, 2);
});

test('outstation and surge are applied in typed mode, and surge is capped at 2x', async () => {
  const plain = (await call('POST', '/api/admin/fare/preview', { distanceKm: 90, durationMin: 120 })).body.rows[1];
  const out = (await call('POST', '/api/admin/fare/preview', { distanceKm: 90, durationMin: 120, isOutstation: true })).body.rows[1];
  assert.ok(out.totalFare > plain.totalFare);
  assert.equal(out.breakdown.driverAllowance, 400);
  const surged = (await call('POST', '/api/admin/fare/preview', { distanceKm: 10, durationMin: 20, surgeMultiplier: 50 })).body;
  assert.equal(surged.trip.surgeMultiplier, 2);
});

test('bad input is refused with a plain message', async () => {
  assert.equal((await call('POST', '/api/admin/fare/preview', { distanceKm: -1, durationMin: 5 })).status, 400);
  assert.equal((await call('POST', '/api/admin/fare/preview', { distanceKm: 99999, durationMin: 5 })).status, 400);
  const none = await call('POST', '/api/admin/fare/preview', {});
  assert.equal(none.status, 400);
  assert.match(none.body.error, /coordinates, or a distance and time/);
});
