process.env.NODE_ENV = 'test';
process.env.ENABLE_DEV_REDIS = 'false';
const test = require('node:test');
const assert = require('node:assert/strict');
const { isInsideCity, classifyTrip, OUTSTATION_MIN_KM } = require('../../src/services/cityGeofence');
const { effectiveCapacityKg } = require('../../src/services/vehicleLimits');

const HITEC = [17.4474, 78.3762];
const CHARMINAR = [17.3616, 78.4747];
const SANGAREDDY = [17.6140, 78.0816]; // outside, ~60 km
const MEDAK = [18.0451, 78.2608]; // outside, ~100 km

test('city boundary: core areas inside, satellite towns outside', () => {
  for (const [lat, lng] of [HITEC, CHARMINAR, [17.5406, 78.4867], [17.3457, 78.5522], [17.4058, 78.5591]]) assert.ok(isInsideCity(lat, lng), `${lat},${lng}`);
  for (const [lat, lng] of [SANGAREDDY, MEDAK, [17.533, 78.2645], [17.0, 78.5]]) assert.ok(!isInsideCity(lat, lng), `${lat},${lng}`);
});

test('outstation is charged only when leaving the city and longer than 75 km', () => {
  assert.equal(OUTSTATION_MIN_KM, 75);
  assert.deepEqual(classifyTrip(...HITEC, ...CHARMINAR, 20), { pickupInCity: true, dropInCity: true, leavesCity: false, outstationCharged: false });
  assert.equal(classifyTrip(...HITEC, ...SANGAREDDY, 60).outstationCharged, false);
  assert.equal(classifyTrip(...HITEC, ...SANGAREDDY, 60).leavesCity, true);
  assert.equal(classifyTrip(...HITEC, ...MEDAK, 100).outstationCharged, true);
  assert.equal(classifyTrip(...MEDAK, ...HITEC, 100).outstationCharged, true, 'into the city counts too');
});

test('bike carries 15 kg at most even if older data says 20', () => {
  assert.equal(effectiveCapacityKg({ id: 'v_2w', capacityKg: 20 }), 15);
  assert.equal(effectiveCapacityKg({ id: 'v_ace', capacityKg: 750 }), 750);
});

test('fares: autos only inside the city; no outstation charge under 75 km; charge above', async () => {
  const { calculateFareEstimates } = require('../../src/services/fareService');
  const city = await calculateFareEstimates(...HITEC, ...CHARMINAR);
  assert.equal(city.leavesCity, false);
  assert.equal(city.estimates.find((e) => e.vehicleId === 'v_3w').serviceable, true);

  const near = await calculateFareEstimates(...HITEC, ...SANGAREDDY);
  assert.equal(near.leavesCity, true);
  const auto = near.estimates.find((e) => e.vehicleId === 'v_3w');
  assert.equal(auto.serviceable, false);
  assert.match(auto.unavailableReason, /only inside Hyderabad/);
  const aceNear = near.estimates.find((e) => e.vehicleId === 'v_ace');
  if (near.distanceKm <= 75) {
    assert.equal(near.isOutstation, false);
    assert.equal(aceNear.fareBreakdown.outstationCharge, 0);
  }

  const far = await calculateFareEstimates(...HITEC, ...MEDAK);
  assert.ok(far.distanceKm > 75, `distance ${far.distanceKm}`);
  assert.equal(far.isOutstation, true);
  const aceFar = far.estimates.find((e) => e.vehicleId === 'v_ace');
  assert.equal(aceFar.serviceable, true);
  assert.ok(aceFar.fareBreakdown.outstationCharge > 0);
  // Outstation is an extra charge on top of the city fare, never a cheaper fare.
  const cityPart = aceFar.fareBreakdown.baseFare + aceFar.fareBreakdown.distanceFare + aceFar.fareBreakdown.timeFare;
  assert.ok(aceFar.totalFare >= cityPart + aceFar.fareBreakdown.outstationCharge - 1);
  assert.equal(far.estimates.find((e) => e.vehicleId === 'v_2w').serviceable, false);
});
