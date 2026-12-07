'use strict';
// Extra stops: up to 3, each a pickup or a drop, done in order at the place, and the final drop waits for them.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { normalizeStops, nextPendingStop, MAX_STOPS } = require('../../src/services/tripStops');
const db = require('../../src/db/database');
const { driverLocationService } = require('../../src/services/driverLocationService');
const { redisLockManager } = require('../../src/services/redisLockManager');
const { deliveryStateMachine, DELIVERY_STATES } = require('../../src/services/deliveryStateMachine');

test('normalize: none is fine, up to 3, type PICKUP or DROP, needs a real place', () => {
  assert.deepEqual(normalizeStops(undefined), { ok: true, stops: [] });
  assert.deepEqual(normalizeStops([]), { ok: true, stops: [] });
  const r = normalizeStops([{ lat: 17.4, lng: 78.4, address: ' Shop A ', type: 'pickup' }, { lat: 17.5, lng: 78.5 }]);
  assert.equal(r.ok, true);
  assert.deepEqual(r.stops.map(s => [s.id, s.type, s.address, s.status]), [['S1', 'PICKUP', 'Shop A', 'PENDING'], ['S2', 'DROP', 'Stop 2', 'PENDING']]);
  assert.equal(MAX_STOPS, 3);
  assert.equal(normalizeStops(new Array(4).fill({ lat: 17, lng: 78 })).ok, false);
  assert.equal(normalizeStops([{ lat: 'x', lng: 78 }]).ok, false);
  assert.equal(normalizeStops([{ lat: 0, lng: 0 }]).ok, false);
  assert.equal(normalizeStops([{ lat: 17, lng: 78, type: 'SWAP' }]).ok, false);
  assert.equal(normalizeStops('nope').ok, false);
});

test('driver confirms stops in order, at the place, after pickup; the final drop waits for them', async () => {
  const stops = normalizeStops([{ lat: 17.40, lng: 78.40, address: 'A', type: 'PICKUP' }, { lat: 17.45, lng: 78.45, address: 'B', type: 'DROP' }]).stops;
  let trip = { id: 'T_STOP', status: DELIVERY_STATES.IN_TRANSIT, driver: { id: 'D1' }, intermediateStops: stops, dropLat: 17.5, dropLng: 78.5, version: 3, customerId: 'C1' };
  const saved = [];
  const origLock = redisLockManager.acquireTripLock, origRel = redisLockManager.releaseTripLock;
  redisLockManager.acquireTripLock = async () => ({ success: true });
  redisLockManager.releaseTripLock = async () => {};
  const origGet = db.getTripById, origSave = db.saveTrip, origState = driverLocationService.getDriverState;
  db.getTripById = () => trip;
  db.saveTrip = (t) => { trip = t; saved.push(t.version); return t; };
  let here = { lat: 17.40, lng: 78.40 };
  driverLocationService.getDriverState = async () => here;
  const driver = { type: 'DRIVER', id: 'D1' };
  try {
    assert.equal(nextPendingStop(trip).id, 'S1');
    // Final drop is blocked while stops remain.
    here = { lat: 17.5, lng: 78.5 };
    const early = await deliveryStateMachine.transition('T_STOP', DELIVERY_STATES.DRIVER_AT_DROPOFF, driver, {});
    assert.equal(early.error.code, 'STOPS_PENDING');
    // Out of order, wrong place, wrong driver, unknown stop.
    here = { lat: 17.45, lng: 78.45 };
    assert.equal((await deliveryStateMachine.completeStop('T_STOP', 'S2', driver)).error.code, 'STOP_OUT_OF_ORDER');
    here = { lat: 17.0, lng: 78.0 };
    assert.equal((await deliveryStateMachine.completeStop('T_STOP', 'S1', driver)).error.code, 'GEOFENCE_VALIDATION_FAILED');
    here = { lat: 17.40, lng: 78.40 };
    assert.equal((await deliveryStateMachine.completeStop('T_STOP', 'S1', { type: 'DRIVER', id: 'D2' })).error.code, 'UNAUTHORIZED_TRANSITION');
    assert.equal((await deliveryStateMachine.completeStop('T_STOP', 'S9', driver)).error.code, 'STOP_NOT_FOUND');
    assert.equal((await deliveryStateMachine.completeStop('T_STOP', 'S1', { type: 'CUSTOMER', id: 'C1' })).error.code, 'UNAUTHORIZED_TRANSITION');
    // First stop done; repeating it changes nothing.
    const one = await deliveryStateMachine.completeStop('T_STOP', 'S1', driver);
    assert.equal(one.success, true);
    assert.equal(one.trip.deliveryOtp, undefined, 'the delivery code is never returned to the driver');
    assert.equal(trip.intermediateStops[0].status, 'DONE');
    const before = saved.length;
    assert.equal((await deliveryStateMachine.completeStop('T_STOP', 'S1', driver)).duplicate, true);
    assert.equal(saved.length, before);
    // Second stop, then the drop is allowed.
    here = { lat: 17.45, lng: 78.45 };
    assert.equal((await deliveryStateMachine.completeStop('T_STOP', 'S2', driver)).success, true);
    assert.equal(nextPendingStop(trip), null);
    // Not yet picked up: stops cannot be done.
    trip = { ...trip, status: DELIVERY_STATES.DRIVER_AT_PICKUP, intermediateStops: normalizeStops([{ lat: 17.45, lng: 78.45 }]).stops };
    assert.equal((await deliveryStateMachine.completeStop('T_STOP', 'S1', driver)).error.code, 'INVALID_STATE_TRANSITION');
  } finally {
    redisLockManager.acquireTripLock = origLock; redisLockManager.releaseTripLock = origRel;
    db.getTripById = origGet; db.saveTrip = origSave; driverLocationService.getDriverState = origState;
  }
});
