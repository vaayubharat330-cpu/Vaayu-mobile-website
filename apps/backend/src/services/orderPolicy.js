'use strict';
// VAAYU order rules: what a cancellation costs, how long a driver waits for free, and which reasons
// excuse a cancellation. Pure functions over a trip, so the same rule is used by the server, shown in
// the apps before the customer confirms, and tested on its own.
//
// The customer's cancellation fee depends on the vehicle and how far the driver has already driven
// (CUSTOMER_CANCEL_RULES). A driver who cancels without a valid reason pays 10% of the fare, at most
// Rs 100. Valid reasons are listed in the app; dynamic pricing stays within 2x the base fare.

// Every number here can be changed by a super admin in the admin panel (Pricing > Cancellations, and the
// vehicles' free loading time and waiting rate). The constants are the built-in defaults.
const CANCEL_FEE_RATE = 0.10;
const CANCEL_FEE_CAP = 100;
const CANCEL_FEE_MIN = 20;
function policyCancel() {
  try { return require('./pricing/pricingPolicyStore').getCancellation() || {}; } catch (_) { return {}; }
}
const num = (v, d) => (Number.isFinite(Number(v)) ? Number(v) : d);
const cancelFeeRate = () => num(policyCancel().driverPenaltyRate, CANCEL_FEE_RATE);
const cancelFeeCap = () => num(policyCancel().driverPenaltyCap, CANCEL_FEE_CAP);
const cancelFeeMin = () => num(policyCancel().driverPenaltyMin, CANCEL_FEE_MIN);
/** After a driver accepts, the customer may still change their mind for free for this long. */
const freeCancelAfterAcceptMs = () => (process.env.VAAYU_FREE_CANCEL_AFTER_ACCEPT_SEC !== undefined
  ? Number(process.env.VAAYU_FREE_CANCEL_AFTER_ACCEPT_SEC) : num(policyCancel().freeCancelAfterAcceptSec, 180)) * 1000;
const FREE_CANCEL_AFTER_ACCEPT_MS = 180 * 1000;
/** A driver this late against the pickup time promised at acceptance makes cancelling free. */
const driverLateGraceMs = () => num(policyCancel().driverLateGraceMin, 10) * 60 * 1000;
/** The highest dynamic-pricing multiplier on the base fare (MoRTH 2025). */
const MAX_SURGE_MULTIPLIER = 2;
/** Share of a cancellation or no-show fee that goes to the driver who spent the time. */
const DRIVER_SHARE_OF_FEE_DEFAULT = 0.8;
const driverShareOfFee = () => num(policyCancel().driverShareOfFee, DRIVER_SHARE_OF_FEE_DEFAULT);

/** Free loading/unloading time (minutes) and the charge per minute after it, per vehicle. */
const WAITING_RULES = {
  v_2w: { freeMin: 5, perMin: 1.5, capRupees: 60 },
  v_mini_3w: { freeMin: 15, perMin: 2, capRupees: 150 },
  v_3w: { freeMin: 15, perMin: 2, capRupees: 150 },
  v_ace: { freeMin: 20, perMin: 2.5, capRupees: 250 },
  v_pickup_8ft: { freeMin: 25, perMin: 3, capRupees: 300 },
  v_pickup_9ft: { freeMin: 25, perMin: 3, capRupees: 300 },
  v_14ft: { freeMin: 40, perMin: 4, capRupees: 500 },
  v_17ft: { freeMin: 45, perMin: 4, capRupees: 600 },
};
const DEFAULT_WAITING = { freeMin: 20, perMin: 2.5, capRupees: 250 };

/**
 * What a customer pays to cancel after the free window: a base for the vehicle plus a rate for every
 * km the driver has already driven towards the pickup, up to the vehicle's maximum.
 */
const CUSTOMER_CANCEL_RULES = {
  v_2w: { baseRupees: 10, perKm: 5, capRupees: 50 },
  v_mini_3w: { baseRupees: 15, perKm: 7, capRupees: 75 },
  v_3w: { baseRupees: 15, perKm: 7, capRupees: 75 },
  v_ace: { baseRupees: 25, perKm: 10, capRupees: 100 },
  v_pickup_8ft: { baseRupees: 30, perKm: 12, capRupees: 150 },
  v_pickup_9ft: { baseRupees: 30, perKm: 12, capRupees: 150 },
  v_14ft: { baseRupees: 50, perKm: 15, capRupees: 250 },
  v_17ft: { baseRupees: 60, perKm: 18, capRupees: 300 },
};
const DEFAULT_CUSTOMER_CANCEL = { baseRupees: 25, perKm: 10, capRupees: 100 };
/** A cancelled order never charged the earlier fee it was carrying: put that fee back as owed. Returns how many. */
function reopenDuesCollectedOn(dues, orderId) {
  let n = 0;
  for (const due of Array.isArray(dues) ? dues : []) if (orderId && due.collectedOnOrderId === orderId) { due.collectedOnOrderId = null; n += 1; }
  return n;
}

/** Great-circle distance in km. */
function haversineKm(lat1, lng1, lat2, lng2) {
  const r = (d) => (Number(d) * Math.PI) / 180;
  const dLat = r(lat2 - lat1); const dLng = r(lng2 - lng1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(r(lat1)) * Math.cos(r(lat2)) * Math.sin(dLng / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}
const CODE_BY_VEHICLE_ID = { v_2w: 'V_2W', v_mini_3w: 'V_3W_ELECTRIC', v_3w: 'V_AUTO_CNG', v_ace: 'V_TATA_ACE', v_pickup_8ft: 'V_PICKUP_8FT', v_pickup_9ft: 'V_PICKUP_9FT', v_14ft: 'V_14FT', v_17ft: 'V_17FT' };
const customerCancelRule = (vehicleId) => {
  const set = (policyCancel().customer || {})[CODE_BY_VEHICLE_ID[vehicleId]];
  return set || CUSTOMER_CANCEL_RULES[vehicleId] || DEFAULT_CUSTOMER_CANCEL;
};

/** Reasons a customer can give. `waived` ones cost nothing (checked against what the trip shows). */
const CUSTOMER_CANCEL_REASONS = [
  { code: 'CHANGE_OF_PLANS', label: 'My plans changed' },
  { code: 'BOOKED_BY_MISTAKE', label: 'Booked by mistake / wrong details' },
  { code: 'FOUND_OTHER_VEHICLE', label: 'Found another vehicle' },
  { code: 'DRIVER_LATE', label: 'Driver is late or not moving', waivedWhen: 'DRIVER_VERIFIED_LATE' },
  { code: 'DRIVER_ASKED_TO_CANCEL', label: 'Driver asked me to cancel', waived: true, review: true },
  { code: 'DRIVER_NOT_RESPONDING', label: 'Driver is not responding', waived: true, review: true },
  { code: 'DRIVER_ASKED_MORE_MONEY', label: 'Driver asked for more money', waived: true, review: true },
  { code: 'OTHER', label: 'Other reason' },
];

/** Reasons a driver can give after accepting. Valid ones carry no penalty. */
const DRIVER_CANCEL_REASONS = [
  { code: 'VEHICLE_BREAKDOWN', label: 'Vehicle breakdown', valid: true },
  { code: 'ACCIDENT_OR_EMERGENCY', label: 'Accident or personal emergency', valid: true },
  { code: 'SENDER_NOT_AVAILABLE', label: 'Sender not available at pickup', valid: true, needsFullWait: true, customerAtFault: true },
  { code: 'PROHIBITED_OR_OVERSIZED_GOODS', label: 'Goods prohibited, unsafe or too big for the vehicle', valid: true, customerAtFault: true },
  { code: 'UNSAFE_LOCATION', label: 'Pickup location unsafe or unreachable', valid: true },
  { code: 'OTHER', label: 'Other reason', valid: false },
];

const CUSTOMER_CANCELLABLE = new Set(['CREATED', 'SEARCHING_DRIVER', 'DRIVER_ASSIGNED', 'DRIVER_ACCEPTED', 'DRIVER_ARRIVING', 'DRIVER_AT_PICKUP']);
const BEFORE_ACCEPT = new Set(['CREATED', 'SEARCHING_DRIVER', 'DRIVER_ASSIGNED']);

const ms = (iso) => { const t = Date.parse(iso || ''); return Number.isFinite(t) ? t : null; };
const fareOf = (trip) => Number(trip?.totalFare ?? trip?.fareBreakdown?.total ?? trip?.fare ?? 0) || 0;
const milestone = (trip, state) => ms(trip?.milestones?.[state]);
// Waiting at the pickup or the drop (no-show and cancellation): per vehicle in the pricing policy
// (admin panel: Cancellations table), WAITING_RULES by default.
const waitingRule = (vehicleId) => {
  const base = WAITING_RULES[vehicleId] || DEFAULT_WAITING;
  const set = (policyCancel().customer || {})[CODE_BY_VEHICLE_ID[vehicleId]];
  if (!set) return base;
  return { freeMin: num(set.freeWaitMin, base.freeMin), perMin: num(set.waitPerMin, base.perMin), capRupees: num(set.waitCapRupees, base.capRupees) };
};

/** 10% of the fare, at least Rs 20, at most Rs 100, never more than the fare itself. */
function cancellationFee(trip) {
  const fare = fareOf(trip);
  if (fare <= 0) return 0;
  return Math.min(fare, Math.min(cancelFeeCap(), Math.max(cancelFeeMin(), Math.round(fare * cancelFeeRate()))));
}

/**
 * Customer's cancellation fee: the vehicle's base plus its per-km rate for [approachKm], the distance
 * the driver has driven since accepting, up to the vehicle's maximum and never more than the fare.
 */
function customerCancellationFee(trip, approachKm = 0) {
  const fare = fareOf(trip);
  if (fare <= 0) return 0;
  const rule = customerCancelRule(trip?.vehicleId);
  const km = Math.max(0, Number(approachKm) || 0);
  return Math.min(fare, rule.capRupees, Math.round(rule.baseRupees + rule.perKm * km));
}

/** True when the driver has blown the pickup time promised when they accepted (and is not at pickup yet). */
function driverIsLate(trip, now = Date.now()) {
  if (!['DRIVER_ACCEPTED', 'DRIVER_ARRIVING'].includes(trip?.status)) return false;
  const acceptedAt = milestone(trip, 'DRIVER_ACCEPTED');
  if (!acceptedAt) return false;
  const promisedMin = Number(trip?.promisedPickupEtaMin);
  const promisedMs = (Number.isFinite(promisedMin) && promisedMin > 0 ? promisedMin : 15) * 60 * 1000;
  return now > acceptedAt + promisedMs + driverLateGraceMs();
}

/**
 * What it costs the customer to cancel right now, and why. Shown before they confirm.
 * { allowed, feeRupees, free, why, waitingRupees }
 */
function customerCancellationQuote(trip, { reasonCode = null, now = Date.now(), approachKm = 0 } = {}) {
  const status = String(trip?.status || '');
  if (!CUSTOMER_CANCELLABLE.has(status)) {
    if (status === 'CANCELLED') return { allowed: false, feeRupees: 0, free: false, why: 'This order is already cancelled.' };
    if (['COMPLETED', 'DELIVERED'].includes(status)) return { allowed: false, feeRupees: 0, free: false, why: 'This order has already been delivered.' };
    return { allowed: false, feeRupees: 0, free: false, why: 'Your parcel is already with the driver. Contact VAAYU support to stop or return it.' };
  }
  const free = (why) => ({ allowed: true, feeRupees: 0, free: true, why });
  if (BEFORE_ACCEPT.has(status)) return free('No driver has accepted yet, so cancelling is free.');
  const acceptedAt = milestone(trip, 'DRIVER_ACCEPTED');
  const freeMs = freeCancelAfterAcceptMs();
  if (acceptedAt && now - acceptedAt <= freeMs) return free(`Free within ${Math.round(freeMs / 60000 * 10) / 10} minutes of a driver accepting.`);
  if (driverIsLate(trip, now)) return free('Free because your driver is running late.');
  const reason = CUSTOMER_CANCEL_REASONS.find((r) => r.code === reasonCode);
  if (reason && reason.waived) return free('No charge for this reason. We will check it with the driver.');
  let waitingRupees = 0;
  if (status === 'DRIVER_AT_PICKUP') waitingRupees = waitingCharge(trip.vehicleId, milestone(trip, 'DRIVER_AT_PICKUP'), now).rupees;
  const rule = customerCancelRule(trip?.vehicleId);
  const km = Math.round(Math.max(0, Number(approachKm) || 0) * 10) / 10;
  const baseFee = customerCancellationFee(trip, km);
  const feeRupees = baseFee + waitingRupees;
  const parts = km > 0 ? `₹${rule.baseRupees} + ₹${rule.perKm}/km for the ${km} km the driver has driven, at most ₹${rule.capRupees}` : `₹${rule.baseRupees} for this vehicle; more once the driver starts driving, at most ₹${rule.capRupees}`;
  return { allowed: true, feeRupees, free: false, waitingRupees, approachKm: km, why: `A driver is already on the way. Cancelling now costs ₹${feeRupees} (${parts}${waitingRupees ? `, plus ₹${waitingRupees} waiting` : ''}).` };
}

/** Waiting charge for the time between [startMs] and [endMs] beyond the vehicle's free time. */
function waitingCharge(vehicleId, startMs, endMs = Date.now()) {
  const rule = waitingRule(vehicleId);
  if (!startMs || !endMs || endMs <= startMs) return { minutes: 0, chargeableMinutes: 0, rupees: 0, freeMin: rule.freeMin, perMin: rule.perMin };
  const minutes = Math.floor((endMs - startMs) / 60000);
  const chargeableMinutes = Math.max(0, minutes - rule.freeMin);
  const rupees = Math.min(rule.capRupees, Math.round(chargeableMinutes * rule.perMin));
  return { minutes, chargeableMinutes, rupees, freeMin: rule.freeMin, perMin: rule.perMin };
}

/**
 * What happens when the driver cancels an accepted order with [reasonCode].
 * { allowed, valid, driverPenaltyRupees, customerFeeRupees, redispatch, why }
 */
function driverCancellationOutcome(trip, reasonCode, { now = Date.now(), approachKm = 0 } = {}) {
  const status = String(trip?.status || '');
  if (!['DRIVER_ACCEPTED', 'DRIVER_ARRIVING', 'DRIVER_AT_PICKUP'].includes(status)) {
    return { allowed: false, why: status === 'DRIVER_ASSIGNED' ? 'Decline the offer instead.' : 'This order can no longer be cancelled from the app. Call VAAYU support.' };
  }
  const reason = DRIVER_CANCEL_REASONS.find((r) => r.code === reasonCode) || DRIVER_CANCEL_REASONS.find((r) => r.code === 'OTHER');
  if (reason.needsFullWait) {
    if (status !== 'DRIVER_AT_PICKUP') return { allowed: false, why: 'Mark yourself arrived at the pickup first.' };
    const wait = waitingCharge(trip.vehicleId, milestone(trip, 'DRIVER_AT_PICKUP'), now);
    if (wait.minutes < wait.freeMin) {
      return { allowed: false, why: `Please wait ${wait.freeMin - wait.minutes} more minute(s) and try calling the sender before cancelling.` };
    }
  }
  const fee = cancellationFee(trip);
  return {
    allowed: true,
    valid: reason.valid,
    reasonCode: reason.code,
    driverPenaltyRupees: reason.valid ? 0 : fee,
    customerFeeRupees: reason.customerAtFault ? customerCancellationFee(trip, approachKm) : 0,
    // The customer still needs their parcel moved unless they caused the cancellation.
    redispatch: !reason.customerAtFault,
    why: reason.valid ? (reason.customerAtFault ? 'The customer is charged the cancellation fee; part of it is paid to you.' : 'No penalty. We will find the customer another driver.') : `Cancelling without a listed reason costs Rs ${fee}, credited to the customer.`,
  };
}

/** Clamp a surge multiplier to the legal range. */
function clampSurge(multiplier) {
  const m = Number(multiplier);
  return Math.min(MAX_SURGE_MULTIPLIER, Math.max(1, Number.isFinite(m) ? m : 1));
}

// ---- Failed delivery: return to sender ----
// The driver waits at the drop point; if the receiver does not come (or refuses the
// parcel) the driver may start a return after RETURN_MIN_WAIT_MS. The parcel goes back
// to the pickup, the sender gives the pickup code to close the order, and the customer
// pays a return charge equal to the trip's own base + distance fare.
const RETURN_MIN_WAIT_MS = Number(process.env.VAAYU_RETURN_MIN_WAIT_SEC || 300) * 1000;
const RETURN_REASONS = [
  { code: 'RECEIVER_NOT_AVAILABLE', label: 'Receiver not available' },
  { code: 'RECEIVER_REFUSED', label: 'Receiver refused the parcel' },
  { code: 'WRONG_ADDRESS', label: 'Address is wrong or cannot be reached' },
];

function tripOwnFare(trip) {
  const fb = (trip && trip.fareBreakdown) || {};
  const total = Number(trip && trip.totalFare) || 0;
  return Math.max(0, Math.round(total - (Number(fb.driverTip) || 0) - (Number(fb.previousCancellationFee) || 0)));
}

function returnCharge(trip) {
  const fb = (trip && trip.fareBreakdown) || {};
  const own = tripOwnFare(trip);
  const byParts = Math.round((Number(fb.baseFare) || 0) + (Number(fb.distanceFare) || 0));
  return byParts > 0 ? Math.min(byParts, own) : own;
}

function isCashTrip(trip) {
  const m = String((trip && (trip.paymentInfo?.paymentMethod || trip.paymentMethod)) || 'CASH_ON_DELIVERY').toUpperCase();
  return m !== 'WALLET';
}

// Can the driver start a return now? Returns { ok, waitedSec, waitLeftSec, error }.
function returnStartCheck(trip, { now = Date.now(), reasonCode } = {}) {
  if (!trip || trip.status !== 'DRIVER_AT_DROPOFF') return { ok: false, error: 'A return can only start at the drop point.' };
  if (!RETURN_REASONS.some(r => r.code === reasonCode)) return { ok: false, error: 'Choose why the parcel could not be delivered.' };
  const arrived = Date.parse((trip.milestones || {}).DRIVER_AT_DROPOFF || '') || now;
  const waitedMs = Math.max(0, now - arrived);
  const leftMs = Math.max(0, RETURN_MIN_WAIT_MS - waitedMs);
  if (leftMs > 0) return { ok: false, waitedSec: Math.floor(waitedMs / 1000), waitLeftSec: Math.ceil(leftMs / 1000), error: `Please wait ${Math.ceil(leftMs / 60000)} more min for the receiver and try calling them before returning the parcel.` };
  return { ok: true, waitedSec: Math.floor(waitedMs / 1000), waitLeftSec: 0 };
}

// The return plan stored on the trip when the return starts.
function returnPlan(trip, reasonCode, now = new Date()) {
  const charge = returnCharge(trip);
  const cash = isCashTrip(trip);
  const fare = Math.round(Number(trip.totalFare) || 0);
  const reason = RETURN_REASONS.find(r => r.code === reasonCode);
  return {
    reasonCode,
    reasonLabel: reason ? reason.label : reasonCode,
    startedAt: now.toISOString(),
    returnCharge: charge,
    paymentMethod: cash ? 'CASH' : 'WALLET',
    // Cash: nothing was collected at the drop, so the sender pays the fare and the return charge.
    // Wallet: the fare is already paid; the return charge is added to the customer's next booking.
    collectFromSender: cash ? fare + charge : 0,
    addedToNextBooking: cash ? 0 : charge,
    message: cash
      ? `The parcel is coming back to you. Pay the driver ₹${fare + charge} (₹${fare} fare + ₹${charge} return charge) when you get it.`
      : `The parcel is coming back to you. A return charge of ₹${charge} will be added to your next booking.`,
  };
}

module.exports = {
  CANCEL_FEE_CAP, CANCEL_FEE_RATE, FREE_CANCEL_AFTER_ACCEPT_MS, MAX_SURGE_MULTIPLIER,
  /** The driver's share of a cancellation fee, as published in the admin panel. */
  get DRIVER_SHARE_OF_FEE() { return driverShareOfFee(); },
  WAITING_RULES, CUSTOMER_CANCEL_REASONS, DRIVER_CANCEL_REASONS,
  CUSTOMER_CANCEL_RULES, reopenDuesCollectedOn, haversineKm, cancellationFee, customerCancellationFee, customerCancelRule, driverIsLate, customerCancellationQuote, waitingCharge, driverCancellationOutcome, clampSurge, waitingRule,
  RETURN_MIN_WAIT_MS, RETURN_REASONS, returnCharge, returnStartCheck, returnPlan, isCashTrip,
};
