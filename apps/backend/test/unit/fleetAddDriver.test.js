'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { EventEmitter } = require('node:events');
const { createFleetVendorRoutes } = require('../../src/http/fleetVendorRoutes');

function run(handler, owner, payload) {
  const req = new EventEmitter(); req.method = 'POST'; req.authorizedFleetOwner = owner;
  let status; let out = '';
  const res = { writeHead: (s) => { status = s; }, end: (b) => { out = b; } };
  const p = handler(req, res, { pathname: '/api/fleet/add-driver' });
  req.emit('data', JSON.stringify(payload)); req.emit('end');
  return p.then(() => ({ status, body: JSON.parse(out) }));
}

test('fleet owner adds a driver with KYC pending, under their own fleet', async () => {
  const created = [];
  const locked = [];
  const db = {
    setDriverAccessLocked: (id, v) => { locked.push([id, v]); },
    getVehicles: () => [{ id: 'veh_ace' }], getDrivers: () => [],
    createDriverProfile: (p) => { created.push(p); return { success: true, driver: { id: 'd1', name: p.name, phone: '+91 ' + p.phone, vehicleNumber: p.vehicleNumber, kycStatus: p.kycStatus } }; },
  };
  const handler = createFleetVendorRoutes({ db, parseJsonBody: (res, b) => JSON.parse(b), validateFields: () => true });
  const ok = await run(handler, { id: 'fo1', city: 'Hyderabad', declaredFleetSize: 2 }, { name: 'Ramu', phone: '98765 43210', vehicle_id: 'veh_ace', vehicle_number: 'ts09 ea 4589' });
  assert.strictEqual(ok.status, 201);
  assert.strictEqual(created[0].fleetOwnerId, 'fo1');
  assert.strictEqual(created[0].kycStatus, 'PENDING');
  assert.strictEqual(created[0].vehicleNumber, 'TS09EA4589');
  // A fleet-added driver cannot go online until Vaayu gives access.
  assert.deepStrictEqual(locked, [['d1', true]]);
  const noOwner = await run(handler, null, { name: 'Ramu', phone: '9876543210', vehicle_id: 'veh_ace' });
  assert.strictEqual(noOwner.status, 403);
  const badVeh = await run(handler, { id: 'fo1' }, { name: 'Ramu', phone: '9876543210', vehicle_id: 'nope' });
  assert.strictEqual(badVeh.status, 400);
});
