process.env.NODE_ENV = 'test';
process.env.ENABLE_DEV_REDIS = 'false';
const test = require('node:test');
const assert = require('node:assert/strict');
const db = require('../../src/db/database');
const { checkVehicleAvailability, buildGstRows, summariseGst, gstCsv } = require('../../src/services/businessFleetGst');

const T = (h, m = 0) => new Date(Date.UTC(2026, 11, 20, h, m)).toISOString();
const active = { status: 'ACTIVE', keepForOwnUse: false, baseLat: 17.385, baseLng: 78.4867 };

test('a vehicle that is not approved or is kept for own use takes no orders', () => {
  assert.equal(checkVehicleAvailability({ ...active, status: 'PENDING_CHECK' }, [], {}).reason, 'NOT_APPROVED');
  assert.equal(checkVehicleAvailability({ ...active, keepForOwnUse: true }, [], {}).reason, 'KEPT_FOR_OWN_USE');
  assert.equal(checkVehicleAvailability(active, [], { now: T(8), start: T(8), end: T(9) }).available, true);
});

test('an order that overlaps the owner\'s planned work (plus a 30 minute buffer) is not offered', () => {
  const sch = [{ start: T(10), end: T(12), label: 'Stock run' }];
  assert.equal(checkVehicleAvailability(active, sch, { now: T(8), start: T(9), end: T(10, 10) }).reason, 'SCHEDULE_CLASH');
  assert.equal(checkVehicleAvailability(active, sch, { now: T(8), start: T(9, 45), end: T(10, 5) }).available, false, 'buffer counts');
  assert.equal(checkVehicleAvailability(active, sch, { now: T(8), start: T(8), end: T(9) }).available, true);
  assert.equal(checkVehicleAvailability(active, sch, { now: T(8), start: T(12, 30), end: T(13) }).available, true, 'after the job');
});

test('when the next planned job is soon and the vehicle is far away, it is told to head back first', () => {
  const sch = [{ start: T(10), end: T(12), label: 'Stock run', lat: 17.385, lng: 78.4867 }];
  const far = checkVehicleAvailability(active, sch, { now: T(8), start: T(8), end: T(8, 40), lat: 17.55, lng: 78.6 });
  assert.equal(far.available, true);
  assert.ok(far.goToBase && far.goToBase.distanceKm > 5);
  const near = checkVehicleAvailability(active, sch, { now: T(8), start: T(8), end: T(8, 40), lat: 17.386, lng: 78.487 });
  assert.equal(near.goToBase, null);
  const later = [{ start: T(20), end: T(22), lat: 17.385, lng: 78.4867 }];
  assert.equal(checkVehicleAvailability(active, later, { now: T(8), start: T(8), end: T(9), lat: 17.55, lng: 78.6 }).goToBase, null, 'job is hours away');
});

test('registering a vehicle: plate needed, GSTIN optional but checked, duplicates refused, admin approval needed', () => {
  const m = db.createMerchant({ businessName: 'Fleet Test Co', phone: '9000000061' });
  assert.equal(db.createMerchantVehicle(m.id, { registrationNumber: 'AB1' }).success, false);
  assert.equal(db.createMerchantVehicle(m.id, { registrationNumber: 'TS09AB1234', gstin: 'bad' }).success, false);
  const r = db.createMerchantVehicle(m.id, { registrationNumber: 'ts 09 ab 1234', vehicleId: 'v_ace', baseLat: 17.4, baseLng: 78.4, driver: { name: 'Raju', phone: '+91 90000 00062' } });
  assert.equal(r.success, true);
  assert.equal(r.vehicle.registrationNumber, 'TS09AB1234');
  assert.equal(r.vehicle.gstin, null);
  assert.equal(r.vehicle.status, 'PENDING_CHECK');
  assert.equal(r.vehicle.driver.phone, '9000000062');
  assert.equal(db.createMerchantVehicle(m.id, { registrationNumber: 'TS09AB1234' }).success, false, 'duplicate');
  const ok = db.createMerchantVehicle(m.id, { registrationNumber: 'TS10CD5678', gstin: '36ABCDE1234F1Z5' });
  assert.equal(ok.vehicle.gstin, '36ABCDE1234F1Z5');
  assert.equal(db.reviewMerchantVehicle(r.vehicle.id, 'MAYBE').success, false);
  assert.equal(db.reviewMerchantVehicle(r.vehicle.id, 'ACTIVE', 'admin1').vehicle.status, 'ACTIVE');
  assert.equal(db.setMerchantVehicleOwnUse(m.id, r.vehicle.id, true).vehicle.keepForOwnUse, true);
  assert.equal(db.setMerchantVehicleOwnUse('other', r.vehicle.id, false).success, false, 'only its own business');
  const sc = db.addMerchantVehicleSchedule(m.id, r.vehicle.id, { start: new Date(Date.now() + 3600e3).toISOString(), end: new Date(Date.now() + 7200e3).toISOString(), label: 'Delivery round' });
  assert.equal(sc.success, true);
  assert.equal(db.addMerchantVehicleSchedule(m.id, r.vehicle.id, { start: T(12), end: T(10) }).success, false);
  assert.equal(db.listMerchantVehicles(m.id).find((v) => v.id === r.vehicle.id).schedules.length, 1);
  assert.equal(db.removeMerchantVehicleSchedule(m.id, sc.schedule.id).success, true);
});

test('earnings from an own vehicle go straight to the business wallet, once per order', () => {
  const m = db.createMerchant({ businessName: 'Earn Test Co', phone: '9000000063' });
  assert.equal(db.creditMerchantWallet(m.id, 321.5, { type: 'EARNING', referenceId: 'trip_x' }).balance, 321.5);
  assert.equal(db.creditMerchantWallet(m.id, 321.5, { type: 'EARNING', referenceId: 'trip_x' }).replay, true);
  assert.equal(db.getMerchantWallet(m.id).balance, 321.5);
});

test('GST rows: only delivered orders of the month; credit shown only with a GSTIN; CSV is safe to open in a sheet', () => {
  const trips = [
    { id: 'T_1', createdAt: '2026-12-03T10:00:00Z', status: 'DELIVERED', totalFare: 118, pickupAddress: '=HYPERLINK("x")', dropAddress: 'B', fareBreakdown: { driverFare: 90, platformFee: 10, gst: 18 } },
    { id: 'T_2', createdAt: '2026-12-04T10:00:00Z', status: 'CANCELLED', totalFare: 200 },
    { id: 'T_3', createdAt: '2026-11-04T10:00:00Z', status: 'DELIVERED', totalFare: 300 }
  ];
  const withGst = { gstin: '36ABCDE1234F1Z5' };
  const rows = buildGstRows(trips, withGst, '2026-12');
  assert.equal(rows.length, 1);
  assert.equal(rows[0].total, 118);
  assert.equal(rows[0].taxableValue + rows[0].gst, 118);
  assert.equal(rows[0].buyerGstin, '36ABCDE1234F1Z5');
  const s = summariseGst(rows, withGst, '2026-12');
  assert.equal(s.itcEligible, true);
  assert.equal(s.itcAmount, s.gst);
  assert.equal(summariseGst(rows, {}, '2026-12').itcAmount, 0);
  const csv = gstCsv(rows);
  assert.ok(csv.split('\n').length === 2);
  assert.ok(!/(^|,)=HYPERLINK/.test(csv), 'formula text is neutralised');
});
