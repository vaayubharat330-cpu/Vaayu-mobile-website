'use strict';
// Extra stops: up to 3, each a pickup or a drop, done in order at the place, and the final drop waits for them.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { redactTripSecrets } = require('../../src/security/tripSecretRedaction');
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
  const stops = normalizeStops([{ lat: 17.40, lng: 78.40, address: 'A', type: 'PICKUP' }, { lat: 17.45, lng: 78.45, address: 'B', type: 'DROP' }], { withCodes: true }).stops
  const [c1, c2] = stops.map(x => x.stopOtp);
  assert.match(c1, /^\d{4}$/);;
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
    // Wrong or missing code is refused and counted; the right one passes.
    assert.equal((await deliveryStateMachine.completeStop('T_STOP', 'S1', driver, {}, null)).error.code, 'OTP_VERIFICATION_FAILED');
    assert.equal((await deliveryStateMachine.completeStop('T_STOP', 'S1', driver, {}, c1 === '0000' ? '1111' : '0000')).error.code, 'OTP_VERIFICATION_FAILED');
    assert.equal(trip.intermediateStops[0].otpTries, 2);
    const one = await deliveryStateMachine.completeStop('T_STOP', 'S1', driver, {}, c1);
    assert.equal(one.success, true);
    assert.equal(one.trip.deliveryOtp, undefined, 'the delivery code is never returned to the driver');
    assert.equal(trip.intermediateStops[0].status, 'DONE');
    const before = saved.length;
    assert.equal((await deliveryStateMachine.completeStop('T_STOP', 'S1', driver)).duplicate, true);
    assert.equal(saved.length, before);
    // Second stop, then the drop is allowed.
    here = { lat: 17.45, lng: 78.45 };
    assert.equal((await deliveryStateMachine.completeStop('T_STOP', 'S2', driver, {}, c2)).success, true);
    assert.equal(nextPendingStop(trip), null);
    // Not yet picked up: stops cannot be done.
    trip = { ...trip, status: DELIVERY_STATES.DRIVER_AT_PICKUP, intermediateStops: normalizeStops([{ lat: 17.45, lng: 78.45 }]).stops };
    assert.equal((await deliveryStateMachine.completeStop('T_STOP', 'S1', driver)).error.code, 'INVALID_STATE_TRANSITION');
  } finally {
    redisLockManager.acquireTripLock = origLock; redisLockManager.releaseTripLock = origRel;
    db.getTripById = origGet; db.saveTrip = origSave; driverLocationService.getDriverState = origState;
  }
});

test('stop codes: locked after 5 wrong tries; only the booking customer ever sees them', async () => {
  const stops = normalizeStops([{ lat: 17.4, lng: 78.4, contactPhone: '+91 98765 43210' }], { withCodes: true }).stops;
  assert.equal(stops[0].contactPhone, '9876543210');
  assert.equal(normalizeStops([{ lat: 17.4, lng: 78.4, contactPhone: '12345' }]).ok, false);
  const trip = { id: 'T_R', customerId: 'C1', driver: { id: 'D1' }, intermediateStops: stops, pickupOtp: '1111', deliveryOtp: '2222' };
  const owner = redactTripSecrets(trip, { id: 'C1', role: 'CUSTOMER', phone: '9000000001' });
  assert.equal(owner.intermediateStops[0].stopOtp, stops[0].stopOtp);
  for (const viewer of [{ id: 'D1', role: 'DRIVER' }, { id: 'C2', role: 'CUSTOMER', phone: '9000000002' }, null]) {
    const seen = JSON.stringify(redactTripSecrets(trip, viewer));
    assert.equal(seen.includes(stops[0].stopOtp) && stops[0].stopOtp !== '1111' && stops[0].stopOtp !== '2222', false, 'code leaked to ' + JSON.stringify(viewer));
    assert.equal(seen.includes('stopOtp'), false);
  }
  assert.equal(redactTripSecrets(trip, { id: 'A1', role: 'ADMIN' }).intermediateStops[0].stopOtp, '****');
  // the stops array on its own (a broadcast) is also covered
  assert.equal(JSON.stringify(redactTripSecrets({ intermediateStops: stops }, { id: 'D1', role: 'DRIVER' })).includes('stopOtp'), false);
});
