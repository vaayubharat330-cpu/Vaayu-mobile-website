"use strict";
// ============================================================================
// VAAYU LOGISTICS — SHARED PRICING CORE (all 8 vehicle types)
// ----------------------------------------------------------------------------
// One calculator, one rate card per vehicle (see the eight *PricingEngine.ts files).
//
// HOW A BILL IS BUILT
//   1. Driver fare      — base + distance slabs + time + waiting (loading and at stops)
//                         + one helper + surges (+ far pickup and outstation for 7ft and bigger).
//                         The driver keeps 100% of it.
//   2. Platform fee     — what this one order costs Vaayu to run (maps, live tracking,
//                         SMS/OTP, hosting, support, payment gateway) + a small margin.
//                         Capped per vehicle. Added on top of the driver fare.
//   3. GST              — 18% on the platform fee, always.
//                         5% on the driver fare, paid by the customer, except when a
//                         GST-registered business books a GTA driver (reverse charge).
//   4. Pass-throughs    — tolls and parking. Vaayu quotes them as not included (the server sends 0);
//                         if given, they are paid back to the driver in full.
//   5. Settlement       — Vaayu collects online, or the driver collects cash:
//                         who owes whom, and TCS 0.5% where it applies.
//
// Every rupee figure is a parameter of the rate card or of PLATFORM_COST_MODEL, so the
// numbers can be changed without touching this logic. Have a chartered accountant confirm the
// GST and TCS treatment before going live.
// ============================================================================
Object.defineProperty(exports, "__esModule", { value: true });
exports.isNightHour = exports.isPeakHour = exports.QUOTE_VALID_MINUTES = exports.FARE_ESCALATION_CAP = exports.FAR_PICKUP_KM = exports.FREE_WAIT_PER_STOP_MINUTES = exports.PEAK_HOURS = exports.SURGES = exports.TAX = exports.PLATFORM_COST_MODEL = exports.DEFAULT_POLICY = exports.BookingCancellationStage = void 0;
exports.applyVehicleOverrides = applyVehicleOverrides;
exports.istHour = istHour;
exports.calculateFare = calculateFare;
exports.calculateCancellation = calculateCancellation;
var BookingCancellationStage;
(function (BookingCancellationStage) {
    BookingCancellationStage["BEFORE_DRIVER_ASSIGNED"] = "BEFORE_DRIVER_ASSIGNED";
    BookingCancellationStage["DRIVER_ASSIGNED_WITHIN_GRACE"] = "DRIVER_ASSIGNED_WITHIN_GRACE";
    BookingCancellationStage["DRIVER_ASSIGNED_AFTER_GRACE"] = "DRIVER_ASSIGNED_AFTER_GRACE";
    BookingCancellationStage["DRIVER_ARRIVED_AT_PICKUP"] = "DRIVER_ARRIVED_AT_PICKUP";
    BookingCancellationStage["CUSTOMER_NO_SHOW"] = "CUSTOMER_NO_SHOW";
})(BookingCancellationStage || (exports.BookingCancellationStage = BookingCancellationStage = {}));
exports.DEFAULT_POLICY = Object.freeze({
    surges: {
        nightEnabled: true, night: 1.25, nightFromHour: 22, nightToHour: 6,
        peakEnabled: true, peak: 1.15, peakHours: [[8, 11], [17, 21]],
        demandEnabled: true, rainEnabled: true, maxCombined: 2.0
    },
    waiting: { freeWaitPerStopMinutes: 3 },
    farPickup: { enabled: true, km: 3 },
    fareEscalationCap: 1.75,
    quoteValidMinutes: 5,
    tax: { fareGstRate: 0.05, platformFeeGstRate: 0.18, tcsRate: 0.005 },
    platform: {
        costs: [
            { id: 'maps', name: 'Maps: route, ETA and place search', unit: 'PER_ORDER', amount: 1.0, enabled: true },
            { id: 'maps_km', name: 'Maps: ETA refreshes along the way', unit: 'PER_KM', amount: 0.04, enabled: true },
            { id: 'tracking', name: 'Live GPS tracking', unit: 'PER_MINUTE', amount: 0.02, enabled: true },
            { id: 'messaging', name: 'OTPs and notifications (SMS)', unit: 'PER_ORDER', amount: 1.2, enabled: true },
            { id: 'hosting', name: 'Servers, database and photo storage', unit: 'PER_ORDER', amount: 0.5, enabled: true },
            { id: 'margin', name: "Vaayu's margin", unit: 'PERCENT_OF_DRIVER_FARE', amount: 0.012, enabled: true }
        ],
        gatewayPercent: 0.02,
        minimumFee: 3.0
    },
    addOns: [],
    vehicles: {}
});
// The defaults under their older names, for callers that read them directly.
const costAmount = (id) => exports.DEFAULT_POLICY.platform.costs.find((c) => c.id === id)?.amount ?? 0;
exports.PLATFORM_COST_MODEL = Object.freeze({
    mapsPerOrder: costAmount('maps'),
    mapsPerKm: costAmount('maps_km'),
    trackingPerMinute: costAmount('tracking'),
    messagingPerOrder: costAmount('messaging'),
    hostingPerOrder: costAmount('hosting'),
    gatewayPercent: exports.DEFAULT_POLICY.platform.gatewayPercent,
    marginPercent: costAmount('margin'),
    minimumFee: exports.DEFAULT_POLICY.platform.minimumFee
});
exports.TAX = Object.freeze({ ...exports.DEFAULT_POLICY.tax });
exports.SURGES = Object.freeze({ night: exports.DEFAULT_POLICY.surges.night, peak: exports.DEFAULT_POLICY.surges.peak, maxCombined: exports.DEFAULT_POLICY.surges.maxCombined });
exports.PEAK_HOURS = Object.freeze(exports.DEFAULT_POLICY.surges.peakHours.map((w) => Object.freeze([w[0], w[1]])));
exports.FREE_WAIT_PER_STOP_MINUTES = exports.DEFAULT_POLICY.waiting.freeWaitPerStopMinutes;
exports.FAR_PICKUP_KM = exports.DEFAULT_POLICY.farPickup.km;
exports.FARE_ESCALATION_CAP = exports.DEFAULT_POLICY.fareEscalationCap;
/** A quote holds its price for this long, for the same customer and trip. */
exports.QUOTE_VALID_MINUTES = exports.DEFAULT_POLICY.quoteValidMinutes;
const isPeakHour = (hourIst, policy = exports.DEFAULT_POLICY) => policy.surges.peakHours.some(([from, to]) => hourIst >= from && hourIst < to);
exports.isPeakHour = isPeakHour;
const isNightHour = (hourIst, policy = exports.DEFAULT_POLICY) => {
    const { nightFromHour: a, nightToHour: b } = policy.surges;
    return a === b ? false : a < b ? hourIst >= a && hourIst < b : hourIst >= a || hourIst < b;
};
exports.isNightHour = isNightHour;
/** The vehicle-specific rupee amount of a cost item or add-on. */
const amountFor = (item, code) => {
    const v = item.perVehicle?.[code];
    return typeof v === 'number' && Number.isFinite(v) ? v : item.amount;
};
/** A rate card with an admin's overrides on top (only the fields given change). */
function applyVehicleOverrides(card, o) {
    if (!o)
        return card;
    const out = { ...card, ...o, code: card.code, notices: card.notices };
    if (o.slabs)
        out.slabs = o.slabs.map((sl) => ({ uptoKm: sl.uptoKm === null || sl.uptoKm === undefined || !Number.isFinite(Number(sl.uptoKm)) ? Infinity : Number(sl.uptoKm), ratePerKm: Number(sl.ratePerKm) }));
    if (o.outstation !== undefined)
        out.outstation = o.outstation === null ? null : { ...(card.outstation ?? { driverAllowancePer12h: 0, emptyReturnFreeKm: 0, emptyReturnRatePerKm: 0, maxOutstationKm: 0 }), ...o.outstation };
    if (o.cancellation)
        out.cancellation = { ...card.cancellation, ...o.cancellation };
    if (o.maxDimensions)
        out.maxDimensions = { ...card.maxDimensions, ...o.maxDimensions };
    return out;
}
// ----------------------------------------------------------------------------
// Helpers
// ----------------------------------------------------------------------------
const r2 = (n) => Math.round(n * 100) / 100;
/** Hour of day in India (UTC+05:30), so a server running in UTC still applies night surge correctly. */
function istHour(iso) {
    const ms = Date.parse(iso);
    if (Number.isNaN(ms))
        throw new Error(`INVALID_PICKUP_TIME: "${iso}" is not an ISO 8601 date and time.`);
    const ist = new Date(ms + 330 * 60 * 1000);
    return ist.getUTCHours();
}
function nonNegative(name, value) {
    const v = value ?? 0;
    if (!Number.isFinite(v) || v < 0)
        throw new Error(`INVALID_INPUT: ${name} must be zero or more (got ${value}).`);
    return v;
}
// ----------------------------------------------------------------------------
// The calculator
// ----------------------------------------------------------------------------
function calculateFare(card, req, policy = exports.DEFAULT_POLICY) {
    const P = policy;
    const lines = [];
    const alerts = [];
    const driverLine = (chargeId, name, amount, description) => lines.push({ chargeId, name, amount: r2(amount), description, paidTo: 'DRIVER' });
    // ---- STAGE 1: inputs, safety and legal limits --------------------------------
    const km = nonNegative('actualDistanceKm', req.actualDistanceKm);
    const minutes = nonNegative('durationWithTrafficMin', req.durationWithTrafficMin);
    const weight = nonNegative('cargoWeightKg', req.cargoWeightKg);
    const hour = istHour(req.pickupTimestamp);
    if (weight > card.maxWeightKg) {
        throw new Error(`PAYLOAD_LIMIT_EXCEEDED: The load is ${weight} kg. ${card.name} carries up to ${card.maxWeightKg} kg. Choose a bigger vehicle.`);
    }
    if (req.dimensions) {
        const { length, width, height } = req.dimensions;
        const max = card.maxDimensions;
        if (length > max.length || width > max.width || height > max.height) {
            throw new Error(`DIMENSION_LIMIT_EXCEEDED: The load (${length} x ${width} x ${height} ${card.dimensionUnit}) does not fit ${card.name} (${max.length} x ${max.width} x ${max.height} ${card.dimensionUnit}).`);
        }
    }
    if (req.isHazardousOrFlammable) {
        throw new Error('PROHIBITED_CARGO: Flammable liquids, chemicals, gas cylinders and other hazardous goods cannot be carried.');
    }
    const enforce = req.enforceLimits !== false;
    const helpersAsked = Math.floor(nonNegative('helperCount', req.helperCount));
    const helpers = enforce ? helpersAsked : Math.min(helpersAsked, card.maxHelpers);
    if (helpers > card.maxHelpers) {
        throw new Error(card.maxHelpers === 0
            ? `HELPERS_NOT_AVAILABLE: ${card.name} does not take helpers.`
            : `HELPERS_LIMIT: ${card.name} takes at most ${card.maxHelpers} helpers.`);
    }
    // Without enforcement, a city-only vehicle on an outstation route is priced as a city trip (the caller blocks it).
    const outstation = req.isOutstation === true && (enforce || card.outstation !== null);
    if (outstation && !card.outstation) {
        throw new Error(`OUTSTATION_NOT_AVAILABLE: Outstation trips are for Tata Ace 7ft and bigger. ${card.name} is for city trips only.`);
    }
    if (enforce && outstation && card.outstation && km > card.outstation.maxOutstationKm) {
        throw new Error(`OUTSTATION_TOO_FAR: ${card.name} takes outstation trips up to ${card.outstation.maxOutstationKm} km (this one is ${km} km).`);
    }
    if (enforce && !outstation && km > card.maxTripKm) {
        throw new Error(`CITY_TRIP_TOO_FAR: ${card.name} takes city trips up to ${card.maxTripKm} km. ${card.outstation ? 'Book it as outstation.' : 'Choose a bigger vehicle.'}`);
    }
    alerts.push(...(card.notices?.(req, hour) ?? []));
    // ---- STAGE 2: distance (minimum billable km = km in the base fare) ----------
    const billableKm = Math.max(km, card.includedKm);
    driverLine('CHG_BASE_FARE', 'Base fare', card.baseFare, `Includes the first ${card.includedKm} km`);
    const slabFares = [];
    let from = card.includedKm;
    card.slabs.forEach((slab, i) => {
        const upto = Math.min(billableKm, slab.uptoKm);
        const kmInSlab = Math.max(0, upto - from);
        const fare = kmInSlab * slab.ratePerKm;
        slabFares.push(r2(fare));
        if (kmInSlab > 0) {
            const label = Number.isFinite(slab.uptoKm) ? `${from}–${slab.uptoKm} km` : `above ${from} km`;
            driverLine(`CHG_DIST_SLAB_${i + 1}`, `Distance (${label})`, fare, `${kmInSlab.toFixed(2)} km at ₹${slab.ratePerKm}/km`);
        }
        from = Math.max(from, slab.uptoKm);
    });
    const distanceFare = slabFares.reduce((a, b) => a + b, 0);
    // ---- STAGE 3: time and waiting -----------------------------------------------
    const timeFare = minutes * card.perMinRate;
    driverLine('CHG_TRANSIT_TIME', 'Travel time', timeFare, `${minutes} min in traffic at ₹${card.perMinRate}/min`);
    const loadingWait = Math.max(0, nonNegative('loadingUnloadingWaitMinutes', req.loadingUnloadingWaitMinutes)
        - nonNegative('driverCausedDelayMinutes', req.driverCausedDelayMinutes));
    const billableLoadingWait = Math.max(0, loadingWait - card.freeLoadingMinutes);
    const stops = Math.floor(nonNegative('stopsCount', req.stopsCount));
    const freePerStop = P.waiting.freeWaitPerStopMinutes;
    const freeAtStops = stops * freePerStop;
    const billableTransitWait = Math.max(0, nonNegative('transitWaypointsWaitMinutes', req.transitWaypointsWaitMinutes) - freeAtStops);
    const waitingFare = billableLoadingWait * card.loadingWaitRatePerMin + billableTransitWait * card.transitWaitRatePerMin;
    if (waitingFare > 0) {
        driverLine('CHG_WAITING', 'Waiting', waitingFare, `${billableLoadingWait} min loading after ${card.freeLoadingMinutes} free, ${billableTransitWait} min at stops after ${freeAtStops} free (${freePerStop} per stop) at ₹${card.transitWaitRatePerMin}/min`);
    }
    // ---- STAGE 4: one helper (covers stairs and long carries too) -------------------
    const helperFee = helpers === 0 ? 0 : card.singleHelperFee;
    if (helperFee > 0)
        driverLine('CHG_HELPER', 'Loading helper (1 person)', helperFee, 'Loading, unloading, stairs and long carries');
    // ---- STAGE 5: outstation (7ft and bigger) ------------------------------------
    let driverAllowance = 0;
    let emptyReturnCharge = 0;
    if (outstation && card.outstation) {
        const hoursOnRoad = (minutes + loadingWait + nonNegative('transitWaypointsWaitMinutes', req.transitWaypointsWaitMinutes)) / 60;
        const blocks = Math.max(1, Math.ceil(hoursOnRoad / 12));
        driverAllowance = blocks * card.outstation.driverAllowancePer12h;
        driverLine('CHG_OUTSTATION_ALLOWANCE', 'Driver allowance (outstation)', driverAllowance, `${blocks} x 12 h at ₹${card.outstation.driverAllowancePer12h}`);
        if (!req.isRoundTrip && billableKm > card.outstation.emptyReturnFreeKm) {
            const returnKm = billableKm - card.outstation.emptyReturnFreeKm;
            emptyReturnCharge = returnKm * card.outstation.emptyReturnRatePerKm;
            driverLine('CHG_EMPTY_RETURN', 'Empty return', emptyReturnCharge, `${returnKm.toFixed(1)} km beyond ${card.outstation.emptyReturnFreeKm} km at ₹${card.outstation.emptyReturnRatePerKm}/km`);
        }
    }
    // ---- STAGE 6: surges (allowance is a fixed daily rate and is not surged) ------
    const subtotal = card.baseFare + distanceFare + timeFare + waitingFare + helperFee + emptyReturnCharge;
    const applied = [];
    let multiplier = 1;
    const S = P.surges;
    if (S.nightEnabled && (0, exports.isNightHour)(hour, P)) {
        multiplier *= S.night;
        applied.push({ type: 'NIGHT', multiplier: S.night });
    }
    const demand = S.demandEnabled && req.isPeakHourDemand === true;
    if (S.peakEnabled && (demand || (0, exports.isPeakHour)(hour, P))) {
        multiplier *= S.peak;
        applied.push({ type: demand ? 'PEAK_DEMAND' : 'PEAK_HOURS', multiplier: S.peak });
    }
    if (S.rainEnabled && req.isRaining) {
        multiplier *= card.rainSurge;
        applied.push({ type: 'RAIN', multiplier: card.rainSurge });
    }
    const extra = req.extraSurgeMultiplier ?? 1;
    if (!Number.isFinite(extra) || extra < 1)
        throw new Error(`INVALID_INPUT: extraSurgeMultiplier must be 1 or more (got ${req.extraSurgeMultiplier}).`);
    if (extra > 1) {
        multiplier *= extra;
        applied.push({ type: 'ZONE_DEMAND', multiplier: extra });
    }
    const effectiveMultiplier = Math.min(S.maxCombined, Math.round(multiplier * 1000) / 1000);
    const surgeAmount = subtotal * (effectiveMultiplier - 1);
    if (surgeAmount > 0)
        driverLine('CHG_SURGE', 'Surge', surgeAmount, `${effectiveMultiplier}x (${applied.map((a) => a.type).join(', ')}) — all of it goes to the driver`);
    // Far pickup (Tata Ace and bigger): the nearest driver is more than 3 km away, so the driver fare goes up 10%.
    const nearest = req.nearestDriverKm;
    const farPickupCharge = P.farPickup.enabled && card.farPickupSurcharge && nearest !== undefined && Number.isFinite(nearest) && nearest > P.farPickup.km
        ? (subtotal + surgeAmount) * card.farPickupSurcharge : 0;
    if (farPickupCharge > 0)
        driverLine('CHG_FAR_PICKUP', `Far pickup (+${Math.round((card.farPickupSurcharge ?? 0) * 100)}%)`, farPickupCharge, `Nearest driver ${nearest.toFixed(1)} km from the pickup (more than ${P.farPickup.km} km)`);
    // Minimum fare = the base fare; the driver fare is a whole rupee.
    const beforeMinimum = subtotal + surgeAmount + farPickupCharge + driverAllowance;
    const minimumFareTopUp = Math.max(0, card.baseFare - beforeMinimum);
    const driverFare = Math.round(beforeMinimum + minimumFareTopUp);
    // ---- STAGE 7: GST on the transport fare --------------------------------------
    const gstStatus = req.driverGstStatus ?? 'UNREGISTERED';
    const customerType = req.customerType ?? 'INDIVIDUAL';
    const collectionMode = req.collectionMode ?? 'VAAYU_COLLECTS';
    const fareGstTreatment = gstStatus === 'UNREGISTERED' ? 'COLLECTED_BY_VAAYU'
        : gstStatus === 'GTA' && customerType === 'GST_REGISTERED_BUSINESS' ? 'REVERSE_CHARGE'
            : 'COLLECTED_FOR_DRIVER';
    const T = P.tax;
    const fiveP = r2(driverFare * T.fareGstRate);
    const fareGst = fareGstTreatment === 'REVERSE_CHARGE' ? 0 : fiveP;
    const reverseChargeGst = fareGstTreatment === 'REVERSE_CHARGE' ? fiveP : 0;
    // ---- STAGE 8: platform fee from this order's own costs -----------------------
    const parking = nonNegative('parkingCharges', req.parkingCharges);
    const tolls = nonNegative('tollsAmount', req.tollsAmount);
    const passThrough = parking + tolls;
    // Paid features first: their price is collected online too, so it counts for the gateway.
    const picked = new Set(req.addOnIds ?? []);
    const addOns = [];
    for (const f of P.addOns ?? []) {
        if (!f || !f.enabled)
            continue;
        if (f.mode === 'OPTIONAL' && !picked.has(f.id))
            continue;
        if (f.vehicles && f.vehicles.length && !f.vehicles.includes(card.code))
            continue;
        if (f.customerTypes && f.customerTypes.length && !f.customerTypes.includes(customerType))
            continue;
        if (f.outstationOnly && !outstation)
            continue;
        const base = amountFor(f, card.code);
        const price = r2(f.priceType === 'PERCENT_OF_DRIVER_FARE' ? base * driverFare : base);
        if (!(price > 0))
            continue;
        const share = Math.min(1, Math.max(0, Number(f.driverShare) || 0));
        const gst = r2(price * Math.max(0, Number(f.gstRate) || 0));
        addOns.push({ id: f.id, name: f.name, price, gst, driverShare: r2(price * share), platformShare: r2(price - r2(price * share)) });
    }
    const addOnPrice = r2(addOns.reduce((t, x) => t + x.price, 0));
    const addOnGst = r2(addOns.reduce((t, x) => t + x.gst, 0));
    const pc = P.platform;
    const costs = {};
    const costMinutes = minutes + loadingWait;
    for (const item of pc.costs ?? []) {
        if (!item || !item.enabled)
            continue;
        const amt = amountFor(item, card.code);
        const v = item.unit === 'PER_KM' ? amt * billableKm
            : item.unit === 'PER_MINUTE' ? amt * costMinutes
                : item.unit === 'PERCENT_OF_DRIVER_FARE' ? amt * driverFare
                    : amt;
        costs[item.id] = r2((costs[item.id] ?? 0) + v);
    }
    costs.support = card.supportCostPerOrder;
    costs.paymentGateway = 0;
    const beforeGateway = r2(Object.entries(costs).reduce((t, [k, v]) => (k === 'paymentGateway' ? t : t + v), 0));
    if (collectionMode === 'VAAYU_COLLECTS') {
        // The gateway charges on everything collected, its own share included: solve fee = r x (bill).
        const g = pc.gatewayPercent;
        const billWithoutGateway = driverFare + fareGst + passThrough + addOnPrice + addOnGst + beforeGateway * (1 + T.platformFeeGstRate);
        costs.paymentGateway = r2((g * billWithoutGateway) / (1 - g * (1 + T.platformFeeGstRate)));
    }
    const uncapped = r2(beforeGateway + costs.paymentGateway);
    const cap = r2(Math.min(card.platformFeeMaxPercent * driverFare, card.platformFeeMaxRupees));
    const fee = r2(Math.max(pc.minimumFee, Math.min(uncapped, cap)));
    const platformFeeGst = r2(fee * T.platformFeeGstRate);
    // ---- STAGE 9: the customer's total -------------------------------------------
    const exact = driverFare + fareGst + fee + platformFeeGst + passThrough + addOnPrice + addOnGst;
    const customerTotal = Math.round(exact);
    const roundingAdjustment = r2(customerTotal - exact);
    lines.push({ chargeId: 'CHG_PLATFORM_FEE', name: 'Platform fee', amount: fee,
        description: `Maps, live tracking, OTPs, servers, support and payments for this order${fee < uncapped ? ' (capped)' : ''}`, paidTo: 'VAAYU' });
    lines.push({ chargeId: 'CHG_GST_PLATFORM', name: `GST on platform fee (${Math.round(T.platformFeeGstRate * 100)}%)`, amount: platformFeeGst, description: '9% CGST + 9% SGST', paidTo: 'GOVERNMENT' });
    if (fareGst > 0) {
        lines.push({ chargeId: 'CHG_GST_TRANSPORT', name: `GST on transport (${Math.round(T.fareGstRate * 1000) / 10}%)`, amount: fareGst,
            description: fareGstTreatment === 'COLLECTED_BY_VAAYU' ? 'Billed and paid by Vaayu (driver not GST-registered)' : "Collected for the driver's GST registration",
            paidTo: fareGstTreatment === 'COLLECTED_BY_VAAYU' ? 'GOVERNMENT' : 'DRIVER' });
    }
    else {
        alerts.push(`REVERSE_CHARGE: GST on transport (₹${reverseChargeGst}) is payable by the booking business under reverse charge and is not on this bill.`);
    }
    if (parking > 0)
        lines.push({ chargeId: 'CHG_PARKING', name: 'Parking / entry', amount: parking, description: 'Paid back to the driver in full', paidTo: 'DRIVER' });
    if (tolls > 0)
        lines.push({ chargeId: 'CHG_TOLLS', name: 'Tolls', amount: tolls, description: 'Paid back to the driver in full', paidTo: 'DRIVER' });
    for (const x of addOns) {
        lines.push({ chargeId: `CHG_ADDON_${x.id}`, name: x.name, amount: x.price, description: x.driverShare > 0 ? `₹${x.driverShare} to the driver, ₹${x.platformShare} to Vaayu` : 'Paid feature', paidTo: x.driverShare >= x.price ? 'DRIVER' : 'VAAYU' });
        if (x.gst > 0)
            lines.push({ chargeId: `CHG_ADDON_GST_${x.id}`, name: `GST on ${x.name}`, amount: x.gst, description: 'GST', paidTo: 'GOVERNMENT' });
    }
    if (roundingAdjustment !== 0)
        lines.push({ chargeId: 'CHG_ROUNDING', name: 'Rounding', amount: roundingAdjustment, description: 'To the nearest rupee', paidTo: 'VAAYU' });
    // ---- STAGE 10: who pays whom ---------------------------------------------------
    const addOnDriver = r2(addOns.reduce((t, x) => t + x.driverShare, 0));
    const addOnPlatform = r2(addOns.reduce((t, x) => t + x.platformShare, 0));
    const driverEarns = driverFare + passThrough + addOnDriver + (fareGstTreatment === 'COLLECTED_FOR_DRIVER' ? fareGst : 0);
    const vaayuGstOnFare = fareGstTreatment === 'COLLECTED_BY_VAAYU' ? fareGst : 0;
    const tcs = collectionMode === 'VAAYU_COLLECTS' && gstStatus !== 'UNREGISTERED' ? r2(driverFare * T.tcsRate) : 0;
    const vaayuReceives = r2(fee + platformFeeGst + vaayuGstOnFare + roundingAdjustment + addOnPlatform + addOnGst);
    const settlement = {
        collectionMode,
        tcs,
        driverPayout: r2(driverEarns - tcs),
        driverOwesVaayu: collectionMode === 'CASH_TO_DRIVER' ? vaayuReceives : 0,
        vaayuReceives,
        vaayuPaysGovernment: r2(platformFeeGst + vaayuGstOnFare + tcs + addOnGst)
    };
    // ---- STAGE 11: fare escalation guard -----------------------------------------
    let requiresCustomerOtpReapproval = false;
    if (req.quotedFareToLock && customerTotal > req.quotedFareToLock * P.fareEscalationCap) {
        requiresCustomerOtpReapproval = true;
        alerts.push(`FARE_CAP_WARNING: The bill (₹${customerTotal}) is more than ${P.fareEscalationCap}x the quote (₹${req.quotedFareToLock}). The customer must approve it with an OTP.`);
    }
    const d = card.maxDimensions;
    return {
        success: true,
        quoteToken: `QTE_${card.code}_${Date.now()}_${Math.random().toString(36).slice(2, 8).toUpperCase()}`,
        quoteValidUntil: new Date(Date.now() + P.quoteValidMinutes * 60 * 1000).toISOString(),
        vehicle: { code: card.code, name: card.name, maxWeightKg: card.maxWeightKg, maxDimensions: `${d.length} x ${d.width} x ${d.height} ${card.dimensionUnit}`, powertrain: card.powertrain },
        metrics: {
            actualDistanceKm: km,
            billableDistanceKm: billableKm,
            durationWithTrafficMin: minutes,
            billableLoadingWaitMin: billableLoadingWait,
            billableTransitWaitMin: billableTransitWait,
            stopsCount: stops,
            helpersCount: helpers,
            pickupHourIst: hour
        },
        driverFare: {
            baseFare: card.baseFare,
            distanceFare: { slabs: slabFares, total: r2(distanceFare) },
            timeFare: r2(timeFare),
            waitingFare: r2(waitingFare),
            labour: { helperFee },
            farPickupCharge: r2(farPickupCharge),
            outstation: { driverAllowance, emptyReturnCharge: r2(emptyReturnCharge) },
            subtotalBeforeSurge: r2(subtotal),
            surge: { applied, effectiveMultiplier, amount: r2(surgeAmount) },
            minimumFareTopUp: r2(minimumFareTopUp),
            total: driverFare
        },
        platformFee: { costs, uncapped, cap, fee, capped: fee < uncapped },
        taxes: { fareGstTreatment, fareGst, reverseChargeGst, platformFeeGst, totalGstOnBill: r2(fareGst + platformFeeGst) },
        passThroughs: { tolls, parking },
        addOns,
        addOnsTotal: r2(addOnPrice + addOnGst),
        customerTotal,
        roundingAdjustment,
        settlement,
        lines,
        alerts: alerts.length ? alerts : undefined,
        requiresCustomerOtpReapproval
    };
}
/** Cancellation and no-show. The driver gets all of it; 18% GST is not added to compensation. */
function calculateCancellation(card, stage, driverWaitMinutesAtPickup = 0) {
    const c = card.cancellation;
    switch (stage) {
        case BookingCancellationStage.BEFORE_DRIVER_ASSIGNED:
            return { cancellationFee: 0, driverCompensation: 0, reason: 'Free: no driver was assigned yet.' };
        case BookingCancellationStage.DRIVER_ASSIGNED_WITHIN_GRACE:
            return { cancellationFee: 0, driverCompensation: 0, reason: 'Free: cancelled within 3 minutes of the driver accepting.' };
        case BookingCancellationStage.DRIVER_ASSIGNED_AFTER_GRACE:
            return { cancellationFee: c.afterGraceFee, driverCompensation: c.afterGraceFee, reason: 'The driver was already on the way.' };
        case BookingCancellationStage.DRIVER_ARRIVED_AT_PICKUP:
            return { cancellationFee: c.arrivedFee, driverCompensation: c.arrivedFee, reason: 'The driver had reached the pickup.' };
        case BookingCancellationStage.CUSTOMER_NO_SHOW: {
            const wait = Math.max(0, driverWaitMinutesAtPickup - card.freeLoadingMinutes) * card.loadingWaitRatePerMin;
            const total = r2(c.noShowBaseFee + wait);
            return { cancellationFee: total, driverCompensation: total, reason: `Nobody came after the driver waited the free ${card.freeLoadingMinutes} minutes.` };
        }
        default:
            return { cancellationFee: 0, driverCompensation: 0, reason: 'Standard policy.' };
    }
}
