'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const database = require('../../src/db/database');

test('a driver can rate a trip\'s customer once; a second rating is refused', () => {
  const tripId = `T_RATE_${Date.now()}`;
  const driverId = `drv_rate_${Date.now()}`;
  const first = database.recordCustomerFeedback(tripId, driverId, null, 4, ['Polite'], 'Fine', false);
  assert.equal(first.success, true);
  assert.equal(first.feedback.rating, 4);
  const second = database.recordCustomerFeedback(tripId, driverId, null, 1, [], '', false);
  assert.equal(second.success, false);
  assert.equal(second.error.code, 'ALREADY_RATED');
  // another driver on another trip is unaffected
  assert.equal(database.recordCustomerFeedback(`${tripId}_2`, driverId, null, 5, [], '', false).success, true);
});
