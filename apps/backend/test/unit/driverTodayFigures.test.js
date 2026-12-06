const test = require('node:test');
const assert = require('node:assert');
const db = require('../../src/db/database');

const driver = { id: 'drv_today_test' };
const hoursAgo = h => new Date(Date.now() - h * 3600 * 1000).toISOString();

test('today counts only trips completed today (India date)', () => {
  const state = {
    driver_earning_entries: [
      { driverId: driver.id, tripId: 'a', amount: 266, completedAt: new Date().toISOString() },
      { driverId: driver.id, tripId: 'b', amount: 262, completedAt: hoursAgo(48) },
      { driverId: 'someone_else', tripId: 'c', amount: 500, completedAt: new Date().toISOString() },
    ],
  };
  assert.deepStrictEqual(db.driverTodayFigures(driver, state), { trips: 1, earnings: 266 });
});

test('a driver with no trips today shows zero', () => {
  const state = { driver_earning_entries: [{ driverId: driver.id, tripId: 'old', amount: 900, completedAt: hoursAgo(72) }] };
  assert.deepStrictEqual(db.driverTodayFigures(driver, state), { trips: 0, earnings: 0 });
  assert.deepStrictEqual(db.driverTodayFigures(driver, {}), { trips: 0, earnings: 0 });
});

test("today's earnings include compensation paid today but not penalties", () => {
  const state = {
    driver_earning_entries: [{ driverId: driver.id, tripId: 'a', amount: 100, completedAt: new Date().toISOString() }],
    driver_adjustments: [
      { driverId: driver.id, rupees: 40, createdAt: new Date().toISOString() },
      { driverId: driver.id, rupees: -25, createdAt: new Date().toISOString() },
      { driverId: driver.id, rupees: 60, createdAt: hoursAgo(72) },
    ],
  };
  assert.deepStrictEqual(db.driverTodayFigures(driver, state), { trips: 1, earnings: 140 });
});

test('the India day starts at 18:30 UTC the evening before', () => {
  assert.strictEqual(db.istDateKey('2026-12-06T18:29:00Z'), '2026-12-06');
  assert.strictEqual(db.istDateKey('2026-12-06T18:31:00Z'), '2026-12-07');
});
