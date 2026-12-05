'use strict';
// Each building block of the order flow on its own, against a throwaway store:
// the delivery state machine, the dispatch candidate filter, and the driver suspension rule.
const os = require('os');
const path = require('path');
const fs = require('fs');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'vaayu-components-'));
process.env.VAAYU_DATA_FILE = path.join(tmp, 'store.json');
process.env.ENABLE_DEV_REDIS = 'false'; // in-memory locks: no Redis server needed
process.env.NODE_ENV = process.env.NODE_ENV || 'test'; // keep .env's production setting out of unit tests

const test = require('node:test');
const assert = require('node:assert/strict');
const db = require('../../src/db/database');
const { driverLocationService } = require('../../src/services/driverLocationService');
const { DeliveryStateMachine, DELIVERY_STATES: S } = require('../../src/services/deliveryStateMachine');
const { DispatchService } = require('../../src/services/dispatchService');
const { redisLockManager } = require('../../src/services/redisLockManager');

const PICKUP = { lat: 17.4474, lng: 78.3762 };
const DROP = { lat: 17.4935, lng: 78.3996 };
let n = 0;
const uid = (p) => `${p}_${Date.now()}_${++n}`;

function makeDriver(extra = {}) {
  const id = uid('drv');
  const raw = db.getDb(); if (!raw.driver_profiles) raw.driver_profiles = [];
  raw.driver_profiles.push({ id, userId: uid('usr'), name: `Driver ${id}`, phone: '9000000000', vehicleId: 'v_ace', status: 'ONLINE', kycStatus: 'APPROVED', ...extra });
  db.saveDb(raw);
  return (db.getDrivers() || []).find((d) => d.id === id);
}
function makeTrip(extra = {}) {
  const id = uid('ORD');
  db.createTrip({ id, tripId: id, customerId: 'cust_1', status: S.SEARCHING_DRIVER, version: 1, vehicleId: 'v_ace',
    pickupLat: PICKUP.lat, pickupLng: PICKUP.lng, dropLat: DROP.lat, dropLng: DROP.lng, pickupOtp: '1111', deliveryOtp: '2222', totalFare: 300, ...extra });
  return db.getTripById(id);
}
const asDriver = (d) => ({ type: 'DRIVER', id: d.userId });
const assignTo = async (sm, trip, d) => sm.transition(trip.id, S.DRIVER_ASSIGNED, { type: 'SYSTEM', id: 'T' }, { metadata: { assignedDriver: { driverId: d.id, userId: d.userId, name: d.name } } });

// Driver positions are stubbed per test.
const positions = new Map();
driverLocationService.getDriverState = async (id) => positions.get(id) || null;

test.after(async () => { try { await redisLockManager.redis?.quit?.(); } catch (_) {} fs.rmSync(tmp, { recursive: true, force: true }); setTimeout(() => process.exit(0), 50).unref(); });

// ---- Delivery state machine ----

test('an ended offer leaves the order with no driver', async () => {
  const sm = new DeliveryStateMachine(); const d = makeDriver(); const t = makeTrip();
  assert.ok((await assignTo(sm, t, d)).success);
  const back = await sm.transition(t.id, S.SEARCHING_DRIVER, { type: 'SYSTEM', id: 'T' }, { reason: 'timeout' });
  assert.ok(back.success);
  const saved = db.getTripById(t.id);
  assert.equal(saved.driver, null);
  assert.equal(saved.offerExpiresAt, null);
  assert.deepEqual(saved.previousDriverIds, [d.id]);
});

test('only the driver on the order may repeat a step; another driver is refused', async () => {
  const sm = new DeliveryStateMachine(); const a = makeDriver(); const b = makeDriver(); const t = makeTrip();
  await assignTo(sm, t, a);
  assert.ok((await sm.transition(t.id, S.DRIVER_ACCEPTED, asDriver(a))).success);
  const again = await sm.transition(t.id, S.DRIVER_ACCEPTED, asDriver(a));
  assert.ok(again.success && again.duplicate, 'same driver retrying is fine');
  const other = await sm.transition(t.id, S.DRIVER_ACCEPTED, asDriver(b));
  assert.equal(other.success, false);
  const customer = await sm.transition(t.id, S.DRIVER_ACCEPTED, { type: 'CUSTOMER', id: 'cust_1' });
  assert.equal(customer.success, false);
});

test('a reused idempotency key never returns another order\'s result', async () => {
  const sm = new DeliveryStateMachine(); const d = makeDriver(); const t1 = makeTrip(); const t2 = makeTrip();
  const r1 = await sm.transition(t1.id, S.CANCELLED, { type: 'CUSTOMER', id: 'cust_1' }, { idempotencyKey: 'same-key' });
  const r2 = await sm.transition(t2.id, S.CANCELLED, { type: 'CUSTOMER', id: 'cust_1' }, { idempotencyKey: 'same-key' });
  assert.ok(r1.success && r2.success);
  assert.equal(r1.trip.id, t1.id);
  assert.equal(r2.trip.id, t2.id);
  assert.equal(db.getTripById(t2.id).status, S.CANCELLED);
  void d;
});

test('pickup and delivery need the right codes, and delivery needs a stored code', async () => {
  const sm = new DeliveryStateMachine(); const d = makeDriver();
  positions.set(d.id, { lat: PICKUP.lat, lng: PICKUP.lng, livenessState: 'HEALTHY', status: 'ONLINE' });
  const t = makeTrip();
  await assignTo(sm, t, d);
  for (const st of [S.DRIVER_ACCEPTED, S.DRIVER_ARRIVING, S.DRIVER_AT_PICKUP]) assert.ok((await sm.transition(t.id, st, asDriver(d))).success, st);
  assert.equal((await sm.transition(t.id, S.PICKUP_CONFIRMED, asDriver(d), { otp: '9999' })).success, false);
  assert.ok((await sm.transition(t.id, S.PICKUP_CONFIRMED, asDriver(d), { otp: '1111' })).success);
  assert.ok((await sm.transition(t.id, S.IN_TRANSIT, asDriver(d))).success);
  positions.set(d.id, { lat: DROP.lat, lng: DROP.lng, livenessState: 'HEALTHY', status: 'ON_TRIP' });
  assert.ok((await sm.transition(t.id, S.DRIVER_AT_DROPOFF, asDriver(d))).success);
  // An order whose delivery code was never stored cannot be completed with the text "undefined".
  const raw = db.getDb(); const rec = raw.trips.find((x) => x.id === t.id); delete rec.deliveryOtp; db.saveDb(raw);
  assert.equal((await sm.transition(t.id, S.DELIVERED, asDriver(d), { otp: 'undefined' })).success, false);
});

test('arriving is refused when the driver is far from the pickup', async () => {
  const sm = new DeliveryStateMachine(); const d = makeDriver(); const t = makeTrip();
  positions.set(d.id, { lat: 17.40, lng: 78.48, livenessState: 'HEALTHY', status: 'ONLINE' });
  await assignTo(sm, t, d);
  await sm.transition(t.id, S.DRIVER_ACCEPTED, asDriver(d));
  await sm.transition(t.id, S.DRIVER_ARRIVING, asDriver(d));
  const r = await sm.transition(t.id, S.DRIVER_AT_PICKUP, asDriver(d));
  assert.equal(r.success, false);
  assert.equal(r.error.code, 'GEOFENCE_VALIDATION_FAILED');
});

test('a failed delivery keeps its reason', async () => {
  const sm = new DeliveryStateMachine(); const t = makeTrip({ status: S.DRIVER_AT_DROPOFF });
  const r = await sm.transition(t.id, S.FAILED, { type: 'ADMIN', id: 'adm' }, { reason: 'Receiver not home' });
  assert.ok(r.success);
  assert.equal(db.getTripById(t.id).failureReason, 'Receiver not home');
});

// ---- Dispatch candidates ----

async function candidatesFor(trip, setup = () => {}) {
  const svc = new DispatchService(); setup(svc);
  return (await svc.getCandidateDrivers(trip)).map((c) => c.driverId);
}
const near = { lat: 17.4450, lng: 78.3765, livenessState: 'HEALTHY', status: 'ONLINE' };

test('dispatch asks nearby online drivers with the right vehicle only', async () => {
  const ok = makeDriver(); positions.set(ok.id, near);
  const wrongVehicle = makeDriver({ vehicleId: 'v_2w' }); positions.set(wrongVehicle.id, near);
  const far = makeDriver(); positions.set(far.id, { ...near, lat: 17.0, lng: 78.0 });
  const stale = makeDriver(); positions.set(stale.id, { ...near, livenessState: 'OFFLINE' });
  const t = makeTrip();
  const ids = await candidatesFor(t);
  assert.ok(ids.includes(ok.id));
  for (const d of [wrongVehicle, far, stale]) assert.ok(!ids.includes(d.id), d.id);
});

test('dispatch skips suspended, blocked and rejected-document drivers', async () => {
  const suspended = makeDriver(); positions.set(suspended.id, near); db.updateDriverStatus(suspended.id, 'SUSPENDED');
  const rejected = makeDriver({ kycStatus: 'REJECTED' }); positions.set(rejected.id, near);
  const ids = await candidatesFor(makeTrip());
  assert.ok(!ids.includes(suspended.id));
  assert.ok(!ids.includes(rejected.id));
});

test('a declined driver is not asked again; a driver who missed the offer is, after the cooldown', async () => {
  const d1 = makeDriver(); positions.set(d1.id, near);
  const d2 = makeDriver(); positions.set(d2.id, near);
  const t = makeTrip();
  let ids = await candidatesFor(t, (s) => { s.declinedDrivers.set(t.id, new Set([d1.id])); s.missedOffers.set(t.id, new Map([[d2.id, Date.now()]])); });
  assert.ok(!ids.includes(d1.id) && !ids.includes(d2.id));
  ids = await candidatesFor(t, (s) => { s.declinedDrivers.set(t.id, new Set([d1.id])); s.missedOffers.set(t.id, new Map([[d2.id, Date.now() - 61000]])); });
  assert.ok(!ids.includes(d1.id) && ids.includes(d2.id));
});

// ---- Suspension ----

test('a suspended driver cannot put themselves back online', () => {
  const d = makeDriver();
  db.updateDriverStatus(d.id, 'SUSPENDED');
  db.updateDriverProfile(d.id, { status: 'ONLINE' });
  assert.equal(db.getDrivers().find((x) => x.id === d.id).status, 'SUSPENDED');
  assert.equal(db.isDriverAccountBlocked(db.getDrivers().find((x) => x.id === d.id)), true);
  db.updateDriverStatus(d.id, 'OFFLINE'); // staff lifts it
  db.updateDriverProfile(d.id, { status: 'ONLINE' });
  assert.equal(db.getDrivers().find((x) => x.id === d.id).status, 'ONLINE');
});

test('a driver suspended before this rule existed is still held', () => {
  const d = makeDriver();
  const raw = db.getDb(); raw.driver_profiles.find((x) => x.id === d.id).status = 'SUSPENDED'; db.saveDb(raw);
  db.updateDriverProfile(d.id, { status: 'ONLINE' });
  assert.equal(db.getDrivers().find((x) => x.id === d.id).status, 'SUSPENDED');
});

test('two dispatch runs for the same order at once share one result', async () => {
  const svc = new DispatchService();
  let runs = 0;
  svc._findAndOfferDriverOnce = async () => { runs += 1; await new Promise((r) => setTimeout(r, 30)); return { success: true, run: runs }; };
  const [a, b] = await Promise.all([svc.findAndOfferDriver('ORD-X'), svc.findAndOfferDriver('ORD-X')]);
  assert.equal(runs, 1);
  assert.deepEqual(a, b);
  await svc.findAndOfferDriver('ORD-X'); // a later call starts a fresh run
  assert.equal(runs, 2);
});
