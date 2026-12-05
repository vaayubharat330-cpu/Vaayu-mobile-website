process.env.NODE_ENV = 'test';
process.env.ENABLE_DEV_REDIS = 'false';
const test = require('node:test');
const assert = require('node:assert/strict');
const { checkTripDistance, maxPickupKm, limitsFor, VEHICLE_LIMITS } = require('../../src/services/vehicleLimits');

test('bike: city trips up to 35 km, never outstation', () => {
  assert.equal(checkTripDistance('v_2w', 34.9).allowed, true);
  const far = checkTripDistance('v_2w', 52, { vehicleName: 'VAAYU Express (2W)' });
  assert.equal(far.allowed, false);
  assert.equal(far.maxKm, 35);
  assert.match(far.reason, /up to 35 km\. This trip is 52 km/);
  assert.equal(checkTripDistance('v_2w', 10, { isOutstation: true }).allowed, false);
});

test('electric 3W has the shortest range; 3W slightly more', () => {
  assert.equal(checkTripDistance('v_mini_3w', 31).allowed, false);
  assert.equal(checkTripDistance('v_3w', 31).allowed, true);
  assert.equal(checkTripDistance('v_3w', 41).allowed, false);
});

test('goods vehicles go further, and outstation has its own limit', () => {
  assert.equal(checkTripDistance('v_ace', 80).allowed, true);
  assert.equal(checkTripDistance('v_ace', 81).allowed, false);
  assert.equal(checkTripDistance('v_ace', 250, { isOutstation: true }).allowed, true);
  assert.equal(checkTripDistance('v_17ft', 790, { isOutstation: true }).allowed, true);
  assert.equal(checkTripDistance('v_17ft', 900, { isOutstation: true }).allowed, false);
});

test('limits grow with vehicle size', () => {
  const order = ['v_mini_3w', 'v_2w', 'v_3w', 'v_ace', 'v_pickup_8ft', 'v_14ft', 'v_17ft'];
  for (let i = 1; i < order.length; i++) assert.ok(limitsFor(order[i]).maxTripKm >= limitsFor(order[i - 1]).maxTripKm, order[i]);
  assert.ok(Object.keys(VEHICLE_LIMITS).length >= 8);
});

test('pickup radius per vehicle never exceeds the global cap', () => {
  assert.equal(maxPickupKm('v_2w', 15), 5);
  assert.equal(maxPickupKm('v_17ft', 15), 15);
  assert.equal(maxPickupKm('unknown', 15), 10);
});

test('fare estimates mark vehicles that cannot do a long route', async () => {
  const { calculateFareEstimates } = require('../../src/services/fareService');
  // Hyderabad (Hitec City) to Sangareddy: well over 35 km by road.
  const res = await calculateFareEstimates(17.4474, 78.3762, 17.6140, 78.0816);
  const bike = res.estimates.find((e) => e.vehicleId === 'v_2w');
  const truck = res.estimates.find((e) => e.vehicleId === 'v_14ft');
  assert.ok(res.distanceKm > 35, `distance ${res.distanceKm}`);
  assert.equal(bike.serviceable, false);
  assert.match(bike.unavailableReason, /35 km/);
  assert.equal(truck.serviceable, true);
  assert.equal(truck.unavailableReason, null);
});

test('an unknown vehicle id is refused instead of getting another vehicle\'s price', async () => {
  const { fareQuoteProvider } = require('../../src/services/fareQuoteProvider');
  const q = await fareQuoteProvider.getFareQuote(17.4474, 78.3762, 17.4935, 78.3996, { vehicleId: 'v_rocket' });
  assert.equal(q.success, false);
  assert.equal(q.code, 'INVALID_VEHICLE');
});
