'use strict';
// Driver earnings by day: wallet trips show what the ledger credited, cash trips show cash collected,
// days follow India time, and other drivers' trips never appear.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createWalletService } = require('../../src/services/walletService');

// 4 Dec 2026, 13:00 IST
const NOW = Date.parse('2026-12-04T07:30:00Z');

function service(trips, statement) {
  const paymentService = {
    driverAccountId: id => `driver:${id}:earnings`,
    getAccountStatement: async () => statement,
  };
  const db = { getTrips: () => trips, getDb: () => ({ trips }) };
  return createWalletService({ paymentService, db });
}

const trip = (id, extra) => ({ id, status: 'DELIVERED', driver: { id: 'DRV_1' }, totalFare: 200, paymentInfo: { paymentMethod: 'CASH_ON_DELIVERY' }, pickupAddress: 'A', dropAddress: 'B', ...extra });

test('earnings: wallet credit, cash collected, India-time days, only this driver', async () => {
  const trips = [
    trip('T_WALLET', { completedAt: '2026-12-04T05:00:00Z', totalFare: 300, paymentInfo: { paymentMethod: 'WALLET' } }),
    trip('T_CASH', { completedAt: '2026-12-04T06:00:00Z', totalFare: 150 }),
    // 18:20 UTC on 3 Dec is 23:50 IST on 3 Dec.
    trip('T_LATE', { completedAt: '2026-12-03T18:20:00Z', totalFare: 100 }),
    // 00:10 IST on 4 Dec is still 3 Dec in UTC: it must count for 4 Dec.
    trip('T_MIDNIGHT', { completedAt: '2026-12-03T18:40:00Z', totalFare: 50 }),
    trip('T_PENDING', { completedAt: '2026-12-04T07:00:00Z', totalFare: 80, paymentInfo: { paymentMethod: 'WALLET' } }),
    trip('T_OTHER', { completedAt: '2026-12-04T05:00:00Z', driver: { id: 'DRV_2' } }),
    trip('T_CANCELLED', { completedAt: '2026-12-04T05:00:00Z', status: 'CANCELLED' }),
    trip('T_OLD', { completedAt: '2026-11-20T05:00:00Z' }),
  ];
  const statement = [
    { tripId: 'T_WALLET', amountPaise: 25866 },
    { tripId: null, amountPaise: -10000 }, // a payout hold is not trip earnings
  ];
  const e = await service(trips, statement).driverEarnings('DRV_1', { days: 7, now: NOW });

  assert.equal(e.to, '2026-12-04');
  assert.equal(e.from, '2026-11-28');
  assert.equal(e.days.length, 7);
  assert.equal(e.days[0].date, '2026-12-04', 'newest day first');

  // Cash orders count only the driver's share of the fare (the rest is Vaayu's fee), so the total is what he earned.
  assert.deepEqual(e.today, { trips: 4, walletEarnings: 258.66, cashEarnings: 176.4, cashCollected: 200, tips: 0, total: 435.06 });
  assert.equal(e.days[0].pendingTrips, 1, 'a wallet trip not yet settled is shown as pending, not as earned');
  assert.equal(e.days[1].date, '2026-12-03');
  assert.equal(e.days[1].trips, 1);
  assert.equal(e.days[1].cashCollected, 100);

  assert.deepEqual(e.period, { trips: 5, walletEarnings: 258.66, cashEarnings: 264.6, cashCollected: 300, tips: 0, total: 523.26 });
  const ids = e.trips.map(t => t.tripId);
  assert.ok(!ids.includes('T_OTHER') && !ids.includes('T_CANCELLED') && !ids.includes('T_OLD'));
  const wallet = e.trips.find(t => t.tripId === 'T_WALLET');
  assert.equal(wallet.earned, 258.66);
  assert.equal(wallet.fare, 300);
  assert.equal(e.trips.find(t => t.tripId === 'T_PENDING').earned, null);
  assert.equal(e.trips.find(t => t.tripId === 'T_CASH').cashCollected, 150);
});

test('earnings: a ledger outage shows wallet trips as pending instead of failing', async () => {
  const svc = createWalletService({
    paymentService: { driverAccountId: id => id, getAccountStatement: async () => { throw new Error('ledger down'); } },
    db: { getTrips: () => [trip('T1', { completedAt: '2026-12-04T05:00:00Z', paymentInfo: { paymentMethod: 'WALLET' } })] },
  });
  const e = await svc.driverEarnings('DRV_1', { now: NOW });
  assert.equal(e.today.trips, 1);
  assert.equal(e.today.walletEarnings, 0);
  assert.equal(e.days[0].pendingTrips, 1);
});

test('earnings: the number of days is kept between 1 and 31', async () => {
  const svc = service([], []);
  assert.equal((await svc.driverEarnings('DRV_1', { days: 500, now: NOW })).days.length, 31);
  assert.equal((await svc.driverEarnings('DRV_1', { days: 'x', now: NOW })).days.length, 7);
  assert.equal((await svc.driverEarnings('DRV_1', { days: 0, now: NOW })).days.length, 7);
});

test('earnings: a tip adds to that day, that trip and the total, and is not mixed into the fare', async () => {
  const trips = [trip('T_TIP', { completedAt: '2026-12-04T05:00:00Z', totalFare: 150, tip: { amountPaise: 2000 } })];
  const e = await service(trips, []).driverEarnings('DRV_1', { now: NOW });
  assert.equal(e.today.tips, 20);
  assert.equal(e.today.cashCollected, 150);
  assert.equal(e.today.total, 152.3); // driver share 132.30 + tip 20
  assert.equal(e.period.tips, 20);
  assert.equal(e.trips[0].tip, 20);
  assert.equal(e.trips[0].fare, 150);
});
