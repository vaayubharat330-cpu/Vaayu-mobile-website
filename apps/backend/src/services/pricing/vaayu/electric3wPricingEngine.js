"use strict";
// ============================================================================
// VAAYU LOGISTICS — 3-WHEELER ELECTRIC (E-LOADER) PRICING ENGINE
// Vehicle Code: V_3W_ELECTRIC | Primary Cities: Hyderabad & Bengaluru
// ----------------------------------------------------------------------------
// The driver keeps 100% of the driver fare below. One helper at most (also covers stairs and long carries);
// stops have no fee, 3 free minutes of waiting each; tolls are quoted as not included. The platform fee, 18% GST on it, and
// 5% GST on the fare are added on top (see vaayuPricingCore.ts).
// Rate card vs. your previous version: Replaces the Mini 3W Electric. Base ₹99 → ₹97; slabs ₹12.5 / ₹11.5 / ₹10.5 → ₹12.25 / ₹10 / ₹8. Long trips are tapered harder so the bill with GST stays below Porter.
// City trips only (no outstation).
// ============================================================================
Object.defineProperty(exports, "__esModule", { value: true });
exports.Electric3WPricingEngine = exports.ELECTRIC_3W_RATE_CARD = void 0;
const vaayuPricingCore_1 = require("./vaayuPricingCore");
exports.ELECTRIC_3W_RATE_CARD = {
    code: 'V_3W_ELECTRIC',
    name: '3-Wheeler Electric (E-Loader)',
    maxWeightKg: 350,
    maxDimensions: { length: 4.5, width: 3.5, height: 3.5 },
    dimensionUnit: 'ft',
    powertrain: 'Electric (EV)',
    // Driver fare
    baseFare: 97,
    includedKm: 2,
    slabs: [
        { uptoKm: 15, ratePerKm: 12.25 },
        { uptoKm: 30, ratePerKm: 10.0 },
        { uptoKm: Infinity, ratePerKm: 8.0 }
    ],
    perMinRate: 0.95,
    freeLoadingMinutes: 15,
    loadingWaitRatePerMin: 2,
    transitWaitRatePerMin: 3,
    maxHelpers: 1,
    singleHelperFee: 70,
    rainSurge: 1.18,
    farPickupSurcharge: null,
    maxTripKm: 50,
    outstation: null,
    cancellation: { afterGraceFee: 35, arrivedFee: 50, noShowBaseFee: 60 },
    // Platform fee: this order's own costs, capped at 7% of the driver fare or ₹60, whichever is lower
    supportCostPerOrder: 2,
    platformFeeMaxPercent: 0.07,
    platformFeeMaxRupees: 60,
    notices: (req) => [
        ...(req.actualDistanceKm > 35 ? [`EV_RANGE_NOTICE: ${req.actualDistanceKm} km is close to one battery charge. Offer it only to drivers with a high-range EV or charged above 80%.`] : []),
        ...(req.isExpresswayRestrictedRoute ? ['REROUTE_APPLIED: 3-wheelers are not allowed on the PVNR Expressway or ORR fast lanes. The route uses the service roads.'] : []),
        ...(req.isInBasement ? ['BASEMENT_OK: Fits basements with 2.0 m clearance.'] : [])
    ]
};
class Electric3WPricingEngine {
    static calculate(req) {
        return (0, vaayuPricingCore_1.calculateFare)(exports.ELECTRIC_3W_RATE_CARD, req);
    }
    static calculateCancellation(stage, driverWaitMinutesAtPickup = 0) {
        return (0, vaayuPricingCore_1.calculateCancellation)(exports.ELECTRIC_3W_RATE_CARD, stage, driverWaitMinutesAtPickup);
    }
}
exports.Electric3WPricingEngine = Electric3WPricingEngine;
Electric3WPricingEngine.rateCard = exports.ELECTRIC_3W_RATE_CARD;
