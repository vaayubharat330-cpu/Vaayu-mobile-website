const test = require('node:test');
const assert = require('node:assert/strict');
const { settleCollectedDues } = require('../../src/services/driverAdjustmentSettlement');

function fakes({ dues, adjustments }) {
  const credits = new Map();
  const db = {
    getCustomerDuesCollectedOn: (id) => dues.filter(d => d.collectedOnOrderId === id),
    getDriverAdjustmentsForOrder: (id) => adjustments.filter(a => a.orderId === id),
  };
  const paymentService = {
    creditDriverAdjustment: async (c) => { const first = !credits.has(c.idempotencyKey); if (first) credits.set(c.idempotencyKey, c); return { success: true, idempotentReplay: !first }; },
  };
  return { db, paymentService, credits };
}

test('the driver share of a collected cancellation fee is credited to his earnings once', async () => {
  const f = fakes({
    dues: [{ orderId: 'ORD-1', collectedOnOrderId: 'ORD-2', rupees: 100 }],
    adjustments: [{ orderId: 'ORD-1', driverId: 'drv_1', kind: 'CANCELLATION_COMPENSATION', rupees: 80 }],
  });
  const a = await settleCollectedDues({ ...f, onOrderId: 'ORD-2' });
  assert.equal(a.credited.length, 1);
  const credit = [...f.credits.values()][0];
  assert.equal(credit.amountPaise, 8000);
  assert.equal(credit.driverId, 'drv_1');
  await settleCollectedDues({ ...f, onOrderId: 'ORD-2' }); // repeat: same key, never a second credit
  assert.equal(f.credits.size, 1);
});

test('nothing is paid for dues collected on another booking, penalties, or zero amounts', async () => {
  const f = fakes({
    dues: [{ orderId: 'ORD-1', collectedOnOrderId: 'ORD-9', rupees: 100 }, { orderId: 'ORD-3', collectedOnOrderId: 'ORD-2', rupees: 50 }],
    adjustments: [
      { orderId: 'ORD-1', driverId: 'drv_1', kind: 'CANCELLATION_COMPENSATION', rupees: 80 },
      { orderId: 'ORD-3', driverId: 'drv_2', kind: 'CANCELLATION_PENALTY', rupees: -20 },
      { orderId: 'ORD-3', driverId: 'drv_2', kind: 'CANCELLATION_COMPENSATION', rupees: 0 },
    ],
  });
  const r = await settleCollectedDues({ ...f, onOrderId: 'ORD-2' });
  assert.equal(r.credited.length, 0);
  assert.equal(f.credits.size, 0);
});

test('a return-trip share is paid the same way, and a ledger failure is reported, not thrown', async () => {
  const f = fakes({
    dues: [{ orderId: 'ORD-5', collectedOnOrderId: 'ORD-6', rupees: 90 }],
    adjustments: [{ orderId: 'ORD-5', driverId: 'drv_3', kind: 'RETURN_TRIP', rupees: 72 }],
  });
  f.paymentService.creditDriverAdjustment = async () => ({ success: false, error: { code: 'LEDGER_DOWN' } });
  const r = await settleCollectedDues({ ...f, onOrderId: 'ORD-6' });
  assert.equal(r.failed.length, 1);
  assert.equal(r.failed[0].error.code, 'LEDGER_DOWN');
});

test('catch-up: a share whose fee was collected earlier is credited when the driver opens his wallet, once', async () => {
  const { settleForDriver } = require('../../src/services/driverAdjustmentSettlement');
  const credits = new Map();
  const db = {
    getDriverAdjustments: () => [
      { orderId: 'ORD-1', driverId: 'drv_1', kind: 'CANCELLATION_COMPENSATION', rupees: 80 },
      { orderId: 'ORD-2', driverId: 'drv_1', kind: 'CANCELLATION_COMPENSATION', rupees: 40 },
    ],
    isCustomerDueCollected: (id) => id === 'ORD-1',
  };
  const paymentService = { creditDriverAdjustment: async (c) => { credits.set(c.idempotencyKey, c); return { success: true }; } };
  const r = await settleForDriver({ db, paymentService, driverId: 'drv_1' });
  assert.equal(r.credited.length, 1);
  assert.equal([...credits.values()][0].amountPaise, 8000); // ORD-2 stays unpaid until its fee is collected
  await settleForDriver({ db, paymentService, driverId: 'drv_1' });
  assert.equal(credits.size, 1);
});
