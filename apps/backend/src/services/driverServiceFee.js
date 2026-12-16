'use strict';
// Service fee a driver owes Vaayu after taking cash orders. It is everything on the fare except the driver's own
// share (plus TCS), shown in four parts:
//   platform fee, GST on it (and on the fare where Vaayu files that GST), TCS (0.5% of the driver fare, only for a
//   GST-registered driver), and service charge (rounding, paid add-ons' Vaayu share, any earlier cancellation or
//   business-registration fee Vaayu collects).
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

const TCS_RATE = Number(process.env.DRIVER_TCS_RATE || 0.005);
const paise = (v) => Math.round((Number(v) || 0) * 100);

// The four parts of the fee on one delivered cash order, in paise.
function partsForTripPaise(trip, driver) {
  const fb = trip.fareBreakdown || {};
  const fare = paise(trip.totalFare ?? fb.total ?? 0);
  const split = splitTripPaise(trip, fare);
  const byPricing = split.byPricing && Number(fb.platformFee) > 0;
  const platformFeePaise = byPricing ? Math.min(paise(fb.platformFee), split.commissionPaise) : split.commissionPaise;
  const serviceChargePaise = Math.max(0, split.commissionPaise - platformFeePaise);
  const gstPaise = split.gstPaise;
  const registered = driver && driver.gstStatus && String(driver.gstStatus).toUpperCase() !== 'UNREGISTERED';
  const tcsPaise = registered ? Math.round(paise(fb.driverFare) * TCS_RATE) : 0;
  return { platformFeePaise, gstPaise, tcsPaise, serviceChargePaise, totalPaise: platformFeePaise + gstPaise + tcsPaise + serviceChargePaise };
}
function feeForTripPaise(trip, driver) { return partsForTripPaise(trip, driver).totalPaise; }

// profile: the driver record; trips: all orders. Paid amounts are kept on the profile (serviceFeePaidRupees).
function summarize(profile, trips) {
  const ids = new Set([profile.id, profile.userId].filter(Boolean).map(String));
  let owedPaise = 0;
  const sum = { platformFeePaise: 0, gstPaise: 0, tcsPaise: 0, serviceChargePaise: 0 };
  for (const t of trips || []) {
    if (!t || t.status !== 'DELIVERED' || !t.driver || !ids.has(String(t.driver.id))) continue;
    if (!isCashTrip(t)) continue;
    const parts = partsForTripPaise(t, profile);
    owedPaise += parts.totalPaise;
    for (const k of Object.keys(sum)) sum[k] += parts[k];
  }
  const paidPaise = Math.round(Number(profile.serviceFeePaidRupees || 0) * 100);
  const owed = Math.max(0, owedPaise - paidPaise) / 100;
  const limit = SERVICE_FEE_LIMIT_RUPEES;
  const parts = { platformFee: sum.platformFeePaise / 100, gst: sum.gstPaise / 100, tcs: sum.tcsPaise / 100, serviceCharge: sum.serviceChargePaise / 100 };
  return { owed, limit, parts, canOwe: Math.max(0, Math.round((limit - owed) * 100) / 100), atLimit: owed >= limit };
}

module.exports = { SERVICE_FEE_LIMIT_RUPEES, summarize, feeForTripPaise, partsForTripPaise, isCashTrip };
