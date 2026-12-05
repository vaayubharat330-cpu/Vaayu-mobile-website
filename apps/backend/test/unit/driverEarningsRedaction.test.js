'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { redactTripSecrets } = require('../../src/security/tripSecretRedaction');

const trip = { id: 'T1', customerId: 'c1', pickupOtp: '1111', deliveryOtp: '2222', totalFare: 262, driverEarnings: 231.09 };

test('customer sees the fare but not the driver payout', () => {
  const out = redactTripSecrets(trip, { id: 'c1', role: 'CUSTOMER' });
  assert.strictEqual(out.totalFare, 262);
  assert.strictEqual(out.driverEarnings, undefined);
});

test('driver sees his net payout and no codes', () => {
  const out = redactTripSecrets(trip, { id: 'd1', role: 'DRIVER' });
  assert.strictEqual(out.driverEarnings, 231.09);
  assert.strictEqual(out.pickupOtp, undefined);
});

test('customer does not see the offered driver before acceptance', () => {
  const offered = { ...trip, status: 'DRIVER_ASSIGNED', driver: { id: 'd1', name: 'Ravi', phone: '9876500004' } };
  assert.strictEqual(redactTripSecrets(offered, { id: 'c1', role: 'CUSTOMER' }).driver, null);
  const accepted = { ...offered, status: 'DRIVER_ACCEPTED' };
  assert.strictEqual(redactTripSecrets(accepted, { id: 'c1', role: 'CUSTOMER' }).driver.name, 'Ravi');
  assert.strictEqual(redactTripSecrets(offered, { id: 'd1', role: 'DRIVER' }).driver.name, 'Ravi');
});
