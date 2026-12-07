'use strict';
// A customer rates the driver: own delivered trip only, 1 to 5, one rating per trip, the driver's score is the running average.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createDriverRatingService } = require('../../src/services/driverRatingService');

const NOW = Date.parse('2026-12-07T10:00:00Z');

function setup({ trip = {}, driver = {} } = {}) {
  const trips = [{ id: 'T1', customerId: 'C1', status: 'DELIVERED', driver: { id: 'D1' }, completedAt: '2026-12-07T08:00:00Z', ...trip }];
  const drivers = [{ id: 'D1', userId: 'U_D1', rating: null, ...driver }];
  const db = {
    getTrips: () => trips,
    saveTrip: (t) => { trips[0] = t; return t; },
    getDrivers: () => drivers,
    updateDriverProfile: (id, changes) => { const d = drivers.find(x => x.id === id || x.userId === id); Object.assign(d, changes); return d; }
  };
  return { svc: createDriverRatingService({ db }), trips, drivers };
}
const code = async (p) => { try { await p; return null; } catch (e) { return e.code; } };

test('rating: saved on the trip and becomes the driver score', async () => {
  const { svc, trips, drivers } = setup();
  const r = await svc.rateDriver({ customerId: 'C1', tripId: 'T1', rating: 5, tags: ['Polite', 'On time'], comment: '  Great job  ', now: NOW });
  assert.equal(r.rating, 5);
  assert.equal(r.alreadyRated, false);
  assert.deepEqual(trips[0].customerRating.tags, ['Polite', 'On time']);
  assert.equal(trips[0].customerRating.comment, 'Great job');
  assert.equal(trips[0].customerRating.needsReview, false);
  assert.equal(drivers[0].rating, 5);
  assert.equal(drivers[0].ratingCount, 1);
});

test('rating: the driver score is the running average to one decimal place', async () => {
  const { svc, drivers } = setup({ driver: { rating: 4.5, ratingCount: 10 } });
  await svc.rateDriver({ customerId: 'C1', tripId: 'T1', rating: 1, tags: ['Late'], now: NOW });
  assert.equal(drivers[0].ratingCount, 11);
  assert.equal(drivers[0].rating, 4.2); // (4.5 * 10 + 1) / 11 = 4.18
});

test('rating: a driver with an old score but no count starts again from the first real rating', async () => {
  const { svc, drivers } = setup({ driver: { rating: 4.9 } });
  await svc.rateDriver({ customerId: 'C1', tripId: 'T1', rating: 4, now: NOW });
  assert.equal(drivers[0].rating, 4);
  assert.equal(drivers[0].ratingCount, 1);
});

test('rating: 1 and 2 stars are flagged for support', async () => {
  const { svc, trips } = setup();
  await svc.rateDriver({ customerId: 'C1', tripId: 'T1', rating: 2, tags: ['Rude'], now: NOW });
  assert.equal(trips[0].customerRating.needsReview, true);
});

test('rating: sending the same rating again is a retry; a different one is refused; the score counts once', async () => {
  const { svc, drivers } = setup();
  await svc.rateDriver({ customerId: 'C1', tripId: 'T1', rating: 4, now: NOW });
  const again = await svc.rateDriver({ customerId: 'C1', tripId: 'T1', rating: 4, now: NOW });
  assert.equal(again.alreadyRated, true);
  assert.equal(await code(svc.rateDriver({ customerId: 'C1', tripId: 'T1', rating: 2, now: NOW })), 'ALREADY_RATED');
  assert.equal(drivers[0].ratingCount, 1);
});

test('rating: only whole numbers from 1 to 5', async () => {
  const { svc } = setup();
  for (const rating of [0, 6, 3.5, 'x', null, undefined, -1]) {
    assert.equal(await code(svc.rateDriver({ customerId: 'C1', tripId: 'T1', rating, now: NOW })), 'INVALID_RATING', String(rating));
  }
});

test('rating: only the listed tags, and the comment has a limit', async () => {
  const { svc } = setup();
  assert.equal(await code(svc.rateDriver({ customerId: 'C1', tripId: 'T1', rating: 5, tags: ['Made up'], now: NOW })), 'INVALID_TAGS');
  assert.equal(await code(svc.rateDriver({ customerId: 'C1', tripId: 'T1', rating: 5, tags: 'Polite', now: NOW })), 'INVALID_TAGS');
  assert.equal(await code(svc.rateDriver({ customerId: 'C1', tripId: 'T1', rating: 5, comment: 'x'.repeat(301), now: NOW })), 'COMMENT_TOO_LONG');
});

test("rating: someone else's trip, a missing trip and an undelivered trip are refused", async () => {
  assert.equal(await code(setup().svc.rateDriver({ customerId: 'C2', tripId: 'T1', rating: 5, now: NOW })), 'TRIP_NOT_FOUND');
  assert.equal(await code(setup().svc.rateDriver({ customerId: 'C1', tripId: 'NOPE', rating: 5, now: NOW })), 'TRIP_NOT_FOUND');
  assert.equal(await code(setup().svc.rateDriver({ customerId: 'C1', rating: 5, now: NOW })), 'TRIP_REQUIRED');
  assert.equal(await code(setup({ trip: { status: 'IN_TRANSIT' } }).svc.rateDriver({ customerId: 'C1', tripId: 'T1', rating: 5, now: NOW })), 'TRIP_NOT_DELIVERED');
  assert.equal(await code(setup({ trip: { driver: null } }).svc.rateDriver({ customerId: 'C1', tripId: 'T1', rating: 5, now: NOW })), 'NO_DRIVER');
});

test('rating: closes seven days after delivery', async () => {
  const { svc } = setup({ trip: { completedAt: '2026-11-29T09:00:00Z' } });
  assert.equal(await code(svc.rateDriver({ customerId: 'C1', tripId: 'T1', rating: 5, now: NOW })), 'RATING_WINDOW_CLOSED');
});

test('rating: statusFor tells the Delivered screen whether to ask', () => {
  const { svc, trips } = setup();
  assert.deepEqual(svc.statusFor(trips[0], NOW), { canRate: true, rating: null });
  assert.deepEqual(svc.statusFor({ ...trips[0], customerRating: { rating: 4 } }, NOW), { canRate: false, rating: 4 });
  assert.equal(svc.statusFor({ ...trips[0], status: 'IN_TRANSIT' }, NOW).canRate, false);
});
