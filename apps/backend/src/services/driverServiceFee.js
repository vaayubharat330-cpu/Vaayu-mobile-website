'use strict';
// Service fee a driver owes Vaayu after taking cash orders.
// On a cash order the driver collects the whole fare from the customer and keeps his own share. What he owes Vaayu
// is the rest: the platform fee plus GST on it (fare minus the driver's earning). The amount piles up over many
// orders until the driver pays it. The most a driver may owe at one time is SERVICE_FEE_LIMIT_RUPEES (₹500);
// at the limit he cannot go online until he pays. Wallet orders owe nothing (Vaayu already keeps its share).
const { splitTripPaise } = require('./pricing/basicFareSplit');

const SERVICE_FEE_LIMIT_RUPEES = Number(process.env.DRIVER_SERVICE_FEE_LIMIT || 500);

function isCashTrip(t) {
  const method = String((t.paymentInfo && t.paymentInfo.paymentMethod) || 'CASH_ON_DELIVERY').toUpperCase();
  return !(method === 'WALLET' || (t.paymentInfo && t.paymentInfo.provider === 'VAAYU_WALLET'));
}

// Fee owed on one delivered cash order, in paise.
function feeForTripPaise(trip) {
  const fare = Math.round(Number(trip.totalFare ?? (trip.fareBreakdown && trip.fareBreakdown.total) ?? 0) * 100);
  const split = splitTripPaise(trip, fare);
  return Math.max(0, split.farePaise - split.driverNetPaise);
}

// profile: the driver record; trips: all orders. Paid amounts are kept on the profile (serviceFeePaidRupees).
function summarize(profile, trips) {
  const ids = new Set([profile.id, profile.userId].filter(Boolean).map(String));
  let owedPaise = 0;
  for (const t of trips || []) {
    if (!t || t.status !== 'DELIVERED' || !t.driver || !ids.has(String(t.driver.id))) continue;
    if (!isCashTrip(t)) continue;
    owedPaise += feeForTripPaise(t);
  }
  const paidPaise = Math.round(Number(profile.serviceFeePaidRupees || 0) * 100);
  const owed = Math.max(0, owedPaise - paidPaise) / 100;
  const limit = SERVICE_FEE_LIMIT_RUPEES;
  return { owed, limit, canOwe: Math.max(0, Math.round((limit - owed) * 100) / 100), atLimit: owed >= limit };
}

module.exports = { SERVICE_FEE_LIMIT_RUPEES, summarize, feeForTripPaise, isCashTrip };
