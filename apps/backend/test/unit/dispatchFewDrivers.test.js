'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { dispatchService } = require('../../src/services/dispatchService');

function fakeOrder(over = {}) {
  return { id: 'ORD-FEW-1', vehicleId: 'v_ace', pickupLat: 17.45, pickupLng: 78.38, createdAt: new Date(Date.now() - 90 * 1000).toISOString(), status: 'SEARCHING_DRIVER', ...over };
}

test('the search status counts free drivers, busy drivers and free drivers of other vehicle types', async (t) => {
  const orig = dispatchService.getCandidateDrivers;
  t.after(() => { dispatchService.getCandidateDrivers = orig; });
  dispatchService.getCandidateDrivers = async (order, { explain }) => {
    explain.push({ driverId: 'd2', vehicleId: 'v_ace', reason: 'on another order' });
    explain.push({ driverId: 'd3', vehicleId: 'v_2w', reason: 'different vehicle type', freeNearby: true, distKm: 1.2 });
    explain.push({ driverId: 'd4', vehicleId: 'v_2w', reason: 'different vehicle type', freeNearby: true, distKm: 0.6 });
    explain.push({ driverId: 'd5', vehicleId: 'v_3w', reason: 'different vehicle type', freeNearby: true, distKm: 90 });
    explain.push({ driverId: 'd6', vehicleId: 'v_ace', reason: 'offline' });
    return [{ driverId: 'd1' }];
  };
  const s = await dispatchService.getSearchStatus(fakeOrder());
  assert.strictEqual(s.freeDrivers, 1);
  assert.strictEqual(s.busyDrivers, 1);
  assert.deepStrictEqual(s.otherVehicleTypes.map(({ name, ...o }) => o), [{ vehicleId: 'v_2w', freeDrivers: 2, nearestKm: 0.6 }]);
  assert.ok(s.otherVehicleTypes[0].name);
  assert.ok(s.searchingForSec >= 89 && s.searchingForSec <= 92);
  assert.ok(s.giveUpInSec > 0);
  assert.match(s.message, /1 driver nearby/);
  assert.ok(!JSON.stringify(s).includes('d1'), 'no driver ids reach the customer');
});

test('with nobody free but someone busy, the customer is told a driver is busy', async (t) => {
  const orig = dispatchService.getCandidateDrivers;
  t.after(() => { dispatchService.getCandidateDrivers = orig; });
  dispatchService.getCandidateDrivers = async (order, { explain }) => { explain.push({ driverId: 'd2', vehicleId: 'v_ace', reason: 'holding an offer for ORD-X' }); return []; };
  const s = await dispatchService.getSearchStatus(fakeOrder());
  assert.strictEqual(s.freeDrivers, 0);
  assert.match(s.message, /1 driver is busy/);
});
