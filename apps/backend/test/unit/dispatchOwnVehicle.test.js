'use strict';
process.env.NODE_ENV = 'test';
process.env.ENABLE_DEV_REDIS = 'false';
const test = require('node:test');
const assert = require('node:assert');
const db = require('../../src/db/database');
const { dispatchService } = require('../../src/services/dispatchService');
const { driverLocationService } = require('../../src/services/driverLocationService');

// A Business's own vehicle is offered Vaayu orders only while its owner is not using it.
test('an own vehicle is not offered an order that clashes with the owner\'s planned job; a free one is', async (t) => {
  const keep = { getDrivers: db.getDrivers, getTrips: db.getTrips, getMerchantVehicle: db.getMerchantVehicle };
  const keepLoc = driverLocationService.getDriverState;
  t.after(() => { Object.assign(db, keep); driverLocationService.getDriverState = keepLoc; });
  const now = Date.now();
  const vehicle = (schedules) => ({ id: 'mv1', status: 'ACTIVE', keepForOwnUse: false, baseLat: 17.45, baseLng: 78.38, schedules });
  db.getDrivers = () => [{ id: 'dOwn', name: 'Own', vehicleId: 'v_ace', status: 'OFFLINE', merchantVehicleId: 'mv1' }, { id: 'dPlain', name: 'Plain', vehicleId: 'v_ace' }];
  db.getTrips = () => [];
  driverLocationService.getDriverState = async () => ({ lat: 17.451, lng: 78.381, livenessState: 'HEALTHY', status: 'ONLINE', updatedAt: new Date().toISOString() });
  const order = { id: 'ORD-OWN-1', vehicleId: 'v_ace', pickupLat: 17.45, pickupLng: 78.38, durationMin: 30 };

  db.getMerchantVehicle = () => vehicle([]);
  let ids = (await dispatchService.getCandidateDrivers(order, {})).map((c) => c.driverId);
  assert.ok(ids.includes('dOwn'), 'free own vehicle is offered');

  db.getMerchantVehicle = () => vehicle([{ start: new Date(now + 10 * 60000).toISOString(), end: new Date(now + 120 * 60000).toISOString() }]);
  const explain = [];
  ids = (await dispatchService.getCandidateDrivers(order, { explain })).map((c) => c.driverId);
  assert.ok(!ids.includes('dOwn'), 'clashing own vehicle is not offered');
  assert.ok(ids.includes('dPlain'), 'ordinary drivers are unaffected');

  db.getMerchantVehicle = () => ({ ...vehicle([]), keepForOwnUse: true });
  ids = (await dispatchService.getCandidateDrivers(order, {})).map((c) => c.driverId);
  assert.ok(!ids.includes('dOwn'), 'a vehicle kept for own work is not offered');
});
