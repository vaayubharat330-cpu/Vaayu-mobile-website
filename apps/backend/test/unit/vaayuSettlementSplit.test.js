process.env.NODE_ENV = 'test';
const test = require('node:test');
const assert = require('node:assert/strict');
const { computeVehicleFare } = require('../../src/services/pricing/fareRules');
const { splitTripPaise } = require('../../src/services/pricing/basicFareSplit');

test('an order priced by the Vaayu engines pays the driver the whole driver fare and tip (tolls are not in the fare)', () => {
  const fb = computeVehicleFare({ id: 'v_ace' }, { distanceKm: 12, durationMin: 35 }, { tollFee: 40, pickupTimestamp: '2026-09-29T14:30:00+05:30' });
  const trip = { totalFare: fb.totalFare + 20, fareBreakdown: { ...fb, driverTip: 20 } };
  const s = splitTripPaise(trip);
  assert.equal(s.byPricing, true);
  assert.equal(fb.tollFee, 0);
  assert.equal(s.driverNetPaise, Math.round((fb.driverFare + 20) * 100));
  assert.equal(s.farePaise, s.driverNetPaise + s.commissionPaise + s.gstPaise);
  assert.equal(s.gstPaise, Math.round((fb.platformFeeGst + fb.fareGst) * 100));
});

test('an older order without a driver fare keeps the commission split', () => {
  const s = splitTripPaise({ totalFare: 500, fareBreakdown: { baseFare: 250 } });
  assert.equal(s.byPricing, false);
  assert.equal(s.commissionPaise, 5000);
});
