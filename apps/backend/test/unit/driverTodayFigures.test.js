const test = require('node:test');
const assert = require('node:assert');
const db = require('../../src/db/database');

test('today figures are zero when the stored counters belong to an earlier day', () => {
  const driver = { todayTrips: 8, todayEarnings: 2144.02, todayDate: '2020-01-01' };
  assert.deepStrictEqual(db.driverTodayFigures(driver), { trips: 0, earnings: 0 });
  assert.deepStrictEqual(db.driverTodayFigures({ todayTrips: 5, todayEarnings: 900 }), { trips: 0, earnings: 0 });
});

test('today figures are kept when written today (India date)', () => {
  const driver = { todayTrips: 2, todayEarnings: 300, todayDate: db.istDateKey() };
  assert.deepStrictEqual(db.driverTodayFigures(driver), { trips: 2, earnings: 300 });
});

test('the India day starts at 18:30 UTC the evening before', () => {
  assert.strictEqual(db.istDateKey('2026-12-06T18:29:00Z'), '2026-12-06');
  assert.strictEqual(db.istDateKey('2026-12-06T18:31:00Z'), '2026-12-07');
});
