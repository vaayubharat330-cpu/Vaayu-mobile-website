'use strict';
// Basic fare split used until the pricing algorithms are built (see docs/DEV_LOG.md, roadmap).
// Driver net = fare - platform commission - GST on that commission, all in paise, rounded down.
// Every place that shows or pays driver earnings uses this, so replacing the policy later means
// changing this one module (and DEFAULT_COMMISSION_CONFIG for the ledger settlement).
const { DEFAULT_COMMISSION_CONFIG } = require('../ledger/paymentStateMachine');

function splitFarePaise(farePaise, config = DEFAULT_COMMISSION_CONFIG) {
  const fare = Math.max(0, Math.round(Number(farePaise) || 0));
  const commissionPaise = Math.floor(fare * config.commissionBps / 10000);
  const gstPaise = Math.floor(commissionPaise * config.gstBps / 10000);
  return { farePaise: fare, commissionPaise, gstPaise, driverNetPaise: Math.max(0, fare - commissionPaise - gstPaise) };
}

// Same split from a rupee fare; amounts returned in rupees (2 decimals).
function splitFareRupees(fareRupees, config = DEFAULT_COMMISSION_CONFIG) {
  const s = splitFarePaise(Math.round((Number(fareRupees) || 0) * 100), config);
  return { fare: s.farePaise / 100, commission: s.commissionPaise / 100, gst: s.gstPaise / 100, driverNet: s.driverNetPaise / 100 };
}

// Split of one order, from what was priced at booking. An order priced by the Vaayu engines carries
// fareBreakdown.driverFare: the driver gets the driver fare, tolls and any tip; Vaayu keeps the platform fee
// (with rounding and any earlier cancellation fee it collects for another driver); the rest is GST (18% on the
// fee, plus the 5% on the fare that Vaayu files). Older orders fall back to the commission split above.
//   returns { farePaise, driverNetPaise, commissionPaise, gstPaise, byPricing: true|false }
function splitTripPaise(trip, farePaiseOverride = null) {
  const fb = (trip && trip.fareBreakdown) || {};
  const farePaise = farePaiseOverride !== null && farePaiseOverride !== undefined
    ? Math.max(0, Math.round(Number(farePaiseOverride) || 0))
    : Math.max(0, Math.round(Number(trip && (trip.totalFare ?? fb.total)) * 100 || 0));
  const driverFare = Number(fb.driverFare);
  if (!Number.isFinite(driverFare) || driverFare <= 0) return { ...splitFarePaise(farePaise), byPricing: false };
  const paise = (v) => Math.round((Number(v) || 0) * 100);
  const forDriverGst = fb.fareGstTreatment === 'COLLECTED_FOR_DRIVER' ? paise(fb.fareGst) : 0;
  let driverNetPaise = paise(driverFare) + paise(fb.tollFee) + paise(fb.driverTip) + paise(fb.addOnsDriverShare) + forDriverGst;
  let commissionPaise = paise(fb.platformFee) + paise(fb.roundingAdjustment) + paise(fb.previousCancellationFee) + paise(fb.businessRegistrationFee) + paise(fb.addOnsPlatformShare);
  driverNetPaise = Math.min(driverNetPaise, farePaise);
  commissionPaise = Math.max(0, Math.min(commissionPaise, farePaise - driverNetPaise));
  const gstPaise = farePaise - driverNetPaise - commissionPaise;
  return { farePaise, driverNetPaise, commissionPaise, gstPaise, byPricing: true };
}

module.exports = { splitFarePaise, splitFareRupees, splitTripPaise };
