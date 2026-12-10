'use strict';

// A driver's share of a cancellation fee (or return charge) is recorded when the order ends, but the
// customer pays that fee on the NEXT booking. Only when that booking carries the fee does the money
// exist, so that is when the driver's share moves into his withdrawable earnings (the ledger).
//
// Safe to repeat: every credit has a fixed idempotency key per order and kind, so a second call, a
// retry, or the fee being re-collected after a cancelled booking never pays the driver twice.

const PAYABLE_KINDS = new Set(['CANCELLATION_COMPENSATION', 'RETURN_TRIP', 'FINAL_BILL_EXTRA']);

async function settleCollectedDues({ db, paymentService, onOrderId }) {
  const out = { credited: [], failed: [] };
  if (!db.getCustomerDuesCollectedOn || !db.getDriverAdjustmentsForOrder || !paymentService || !paymentService.creditDriverAdjustment) return out;
  const orderIds = [...new Set(db.getCustomerDuesCollectedOn(onOrderId).map(d => d.orderId).filter(Boolean))];
  for (const orderId of orderIds) {
    for (const adj of db.getDriverAdjustmentsForOrder(orderId)) {
      if (!PAYABLE_KINDS.has(adj.kind) || !(Number(adj.rupees) > 0)) continue;
      const r = await paymentService.creditDriverAdjustment({
        driverId: adj.driverId,
        amountPaise: Math.round(Number(adj.rupees) * 100),
        orderId,
        kind: adj.kind,
        idempotencyKey: `${orderId}:${adj.kind}:${adj.driverId}`,
      });
      (r && r.success ? out.credited : out.failed).push({ orderId, driverId: adj.driverId, kind: adj.kind, rupees: adj.rupees, error: r && r.error });
    }
  }
  return out;
}

// Catch-up for one driver: credits every share whose fee has been collected but was never credited
// (older orders, or a moment when the ledger was unavailable). Runs when the driver opens his wallet.
async function settleForDriver({ db, paymentService, driverId }) {
  const out = { credited: [], failed: [] };
  if (!driverId || !db.getDriverAdjustments || !db.isCustomerDueCollected || !paymentService || !paymentService.creditDriverAdjustment) return out;
  for (const adj of db.getDriverAdjustments(driverId)) {
    if (!PAYABLE_KINDS.has(adj.kind) || !(Number(adj.rupees) > 0) || !db.isCustomerDueCollected(adj.orderId)) continue;
    const r = await paymentService.creditDriverAdjustment({
      driverId: adj.driverId,
      amountPaise: Math.round(Number(adj.rupees) * 100),
      orderId: adj.orderId,
      kind: adj.kind,
      idempotencyKey: `${adj.orderId}:${adj.kind}:${adj.driverId}`,
    });
    (r && r.success ? out.credited : out.failed).push({ orderId: adj.orderId, driverId: adj.driverId, kind: adj.kind, rupees: adj.rupees, error: r && r.error });
  }
  return out;
}

module.exports = { settleCollectedDues, settleForDriver, PAYABLE_KINDS };
