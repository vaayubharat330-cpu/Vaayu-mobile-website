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

module.exports = { splitFarePaise, splitFareRupees };
