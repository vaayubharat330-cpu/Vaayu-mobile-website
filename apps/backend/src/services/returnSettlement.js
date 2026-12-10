'use strict';

// Money for an order that was returned to the sender. Used when the driver closes the return with the
// sender's code, and when staff mark the parcel returned from the admin portal, so both pay the same.
//
// Cash order: the driver collected fare + return charge from the sender; his earning is the usual split
// of that total. Wallet order: the fare held at booking is settled to the driver as for a delivery, the
// return charge is added to the customer's next booking (done in the delivery state machine), and the
// driver's share of that charge is credited now as a RETURN_TRIP adjustment.
//
// Every step is safe to repeat: the ledger settlement has a fixed idempotency key, and both the earning
// entry and the adjustment are recorded once per order.

const { splitFarePaise, splitTripPaise } = require('./pricing/basicFareSplit');
const orderPolicy = require('./orderPolicy');

function hasLedgerPayment(trip) {
  const method = String(trip?.paymentInfo?.paymentMethod || '').trim().toUpperCase();
  return method === 'WALLET' || Boolean(trip?.paymentInfo?.provider === 'VAAYU_WALLET');
}

async function settleReturnedTrip({ db, paymentService, orderId }) {
  const trip = db.getTripById ? db.getTripById(orderId) : null;
  const rts = trip && trip.returnToSender;
  if (!trip || !rts || !rts.returnedAt) return { settled: false, reason: 'NOT_RETURNED' };
  const assignedDriverId = trip.driver?.id || trip.driver?.userId;
  const out = { settled: true, paymentSettlement: null, driverEarnings: 0 };
  const farePaise = Math.round(Number(trip.totalFare ?? trip.fareBreakdown?.total ?? 0) * 100);

  if (assignedDriverId && hasLedgerPayment(trip) && paymentService && paymentService.settleTrip) {
    try {
      const split = splitTripPaise(trip, farePaise);
      out.paymentSettlement = await paymentService.settleTrip({ tripId: orderId, driverId: assignedDriverId, amountPaise: farePaise, ...(split.byPricing ? { platformCommissionPaise: split.commissionPaise, driverEarningsPaise: split.driverNetPaise } : {}), idempotencyKey: `VAAYU:${orderId}:SETTLEMENT` });
    } catch (error) {
      out.paymentSettlement = { success: false, error: { code: 'SETTLEMENT_EXCEPTION', message: error.message || 'Settlement could not be completed.' } };
    }
  }

  const profile = assignedDriverId ? (db.getDrivers?.() || []).find((d) => d.id === assignedDriverId || d.userId === assignedDriverId) : null;
  if (!profile || !db.recordDriverTripCompletion) return out;

  const chargePaise = Math.round(Number(rts.returnCharge || 0) * 100);
  let netPaise;
  let returnShare = 0;
  if (rts.paymentMethod === 'CASH') {
    netPaise = splitTripPaise(trip, farePaise).driverNetPaise + splitFarePaise(chargePaise).driverNetPaise;
  } else {
    const settled = out.paymentSettlement && out.paymentSettlement.success ? out.paymentSettlement : null;
    netPaise = settled && Number.isFinite(Number(settled.driverEarningsPaise)) ? Number(settled.driverEarningsPaise) : splitTripPaise(trip, farePaise).driverNetPaise;
    returnShare = Math.round(Number(rts.returnCharge || 0) * orderPolicy.DRIVER_SHARE_OF_FEE);
    if (returnShare > 0) db.addDriverAdjustment?.(profile.id, { orderId, rupees: returnShare, kind: 'RETURN_TRIP' });
  }
  const earnings = Math.max(0, netPaise) / 100;
  const rec = db.recordDriverTripCompletion(profile.id, orderId, earnings);
  // A repeat keeps the figure recorded the first time.
  const recorded = rec && rec.duplicate && rec.entry ? Number(rec.entry.amount) : earnings;
  out.driverEarnings = Math.round((recorded + returnShare) * 100) / 100;
  try {
    const fresh = db.getTripById(orderId);
    if (fresh && fresh.driverEarnings !== out.driverEarnings) { fresh.driverEarnings = out.driverEarnings; db.saveTrip?.(fresh); }
  } catch (_) { /* display only */ }
  return out;
}

module.exports = { settleReturnedTrip, hasLedgerPayment };
