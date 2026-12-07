'use strict';
// A customer's tip: wallet to driver earnings, all of it, once per trip, only for the customer's own delivered trip.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createWalletService } = require('../../src/services/walletService');
const { PaymentIntegrationService } = require('../../src/services/ledger/paymentIntegrationService');

const NOW = Date.parse('2026-12-07T10:00:00Z');

// The in-memory ledger is shared by every service in this process, so each test gets its own ids.
let n = 0;
const run = Date.now().toString(36);
let C1, C2, D1, T1;
async function setup(tripExtra = {}, topUpRupees = 100) {
  n += 1; C1 = `C1_${run}_${n}`; C2 = `C2_${run}_${n}`; D1 = `D1_${run}_${n}`; T1 = `T1_${run}_${n}`;
  const paymentService = new PaymentIntegrationService();
  const trips = [{ id: T1, customerId: C1, status: 'DELIVERED', driver: { id: D1 }, completedAt: '2026-12-07T08:00:00Z', ...tripExtra }];
  const db = { getTrips: () => trips, getDb: () => ({ trips }), saveTrip: (t) => { trips[0] = t; return t; } };
  if (topUpRupees) await paymentService.topUpCustomerWallet({ customerId: C1, amountPaise: topUpRupees * 100, idempotencyKey: `TOPUP_TEST_${run}_${n}` });
  return { svc: createWalletService({ paymentService, db }), paymentService, trips };
}
const code = async (p) => { try { await p; return null; } catch (e) { return e.code; } };

test('tip: the whole amount moves from the customer wallet to the driver earnings', async () => {
  const { svc, paymentService, trips } = await setup();
  const r = await svc.tipDriver({ customerId: C1, tripId: T1, amount: 25, now: NOW });
  assert.equal(r.amount, 25);
  assert.equal(r.balance, 75);
  assert.equal(await paymentService.getDriverBalancePaise(D1), 2500, 'driver gets 100%, no commission or GST');
  assert.equal(await paymentService.getCustomerBalancePaise(C1), 7500);
  assert.equal(trips[0].tip.amountPaise, 2500);
});

test('tip: repeating the same tip changes nothing; a different amount is refused', async () => {
  const { svc, paymentService } = await setup();
  await svc.tipDriver({ customerId: C1, tripId: T1, amount: 20, now: NOW });
  const again = await svc.tipDriver({ customerId: C1, tripId: T1, amount: 20, now: NOW });
  assert.equal(again.idempotentReplay, true);
  assert.equal(await code(svc.tipDriver({ customerId: C1, tripId: T1, amount: 50, now: NOW })), 'ALREADY_TIPPED');
  assert.equal(await paymentService.getDriverBalancePaise(D1), 2000);
});

test('tip: amount limits, owner, delivered and 7-day rules', async () => {
  const { svc } = await setup();
  assert.equal(await code(svc.tipDriver({ customerId: C1, tripId: T1, amount: 5, now: NOW })), 'AMOUNT_OUT_OF_RANGE');
  assert.equal(await code(svc.tipDriver({ customerId: C1, tripId: T1, amount: 501, now: NOW })), 'AMOUNT_OUT_OF_RANGE');
  assert.equal(await code(svc.tipDriver({ customerId: C1, tripId: T1, amount: 'x', now: NOW })), 'INVALID_AMOUNT');
  assert.equal(await code(svc.tipDriver({ customerId: C2, tripId: T1, amount: 20, now: NOW })), 'TRIP_NOT_FOUND', 'another customer cannot tip on this trip');
  assert.equal(await code(svc.tipDriver({ customerId: C1, tripId: 'NOPE', amount: 20, now: NOW })), 'TRIP_NOT_FOUND');
  assert.equal(await code(svc.tipDriver({ customerId: C1, tripId: T1, amount: 20, now: NOW + 8 * 86400000 })), 'TIP_WINDOW_CLOSED');
  const open = await setup({ status: 'IN_TRANSIT' });
  assert.equal(await code(open.svc.tipDriver({ customerId: C1, tripId: T1, amount: 20, now: NOW })), 'TRIP_NOT_DELIVERED');
  const none = await setup({ driver: null });
  assert.equal(await code(none.svc.tipDriver({ customerId: C1, tripId: T1, amount: 20, now: NOW })), 'NO_DRIVER');
});

test('tip: not enough wallet money is a clear 402 and nothing moves', async () => {
  const { svc, paymentService, trips } = await setup({}, 15);
  let err = null;
  try { await svc.tipDriver({ customerId: C1, tripId: T1, amount: 40, now: NOW }); } catch (e) { err = e; }
  assert.equal(err.code, 'INSUFFICIENT_WALLET_BALANCE');
  assert.equal(err.status, 402);
  assert.equal(await paymentService.getCustomerBalancePaise(C1), 1500);
  assert.equal(await paymentService.getDriverBalancePaise(D1), 0);
  assert.equal(trips[0].tip, undefined);
});
