"use strict";
// ============================================================================
// VAAYU LOGISTICS — 3-WHEELER AUTO (CNG) PRICING ENGINE
// Vehicle Code: V_AUTO_CNG | Primary Cities: Hyderabad & Bengaluru
// ----------------------------------------------------------------------------
// The driver keeps 100% of the driver fare below. One helper at most (also covers stairs and long carries);
// stops have no fee, 3 free minutes of waiting each; tolls are quoted as not included. The platform fee, 18% GST on it, and
// 5% GST on the fare are added on top (see vaayuPricingCore.ts).
// Rate card vs. your previous version: Replaces the 3W Auto Cargo. Base ₹139 → ₹137; slabs ₹17 / ₹16 / ₹15 → ₹16.25 / ₹15.25 / ₹14.25; ₹1.5/min → ₹1.4/min.
// City trips only (no outstation).
// ============================================================================
Object.defineProperty(exports, "__esModule", { value: true });
exports.AutoCngPricingEngine = exports.AUTO_CNG_RATE_CARD = void 0;
const vaayuPricingCore_1 = require("./vaayuPricingCore");
exports.AUTO_CNG_RATE_CARD = {
    code: 'V_AUTO_CNG',
    name: '3-Wheeler Auto (CNG)',
    maxWeightKg: 500,
    maxDimensions: { length: 5.5, width: 4.0, height: 4.0 },
    dimensionUnit: 'ft',
    powertrain: 'CNG',
    // Driver fare
    baseFare: 137,
    includedKm: 2,
    slabs: [
        { uptoKm: 15, ratePerKm: 16.25 },
        { uptoKm: 30, ratePerKm: 15.25 },
        { uptoKm: Infinity, ratePerKm: 14.25 }
    ],
    perMinRate: 1.4,
    freeLoadingMinutes: 25,
    loadingWaitRatePerMin: 2.5,
    transitWaitRatePerMin: 3,
    maxHelpers: 1,
    singleHelperFee: 90,
    rainSurge: 1.18,
    farPickupSurcharge: null,
    maxTripKm: 60,
    outstation: null,
    cancellation: { afterGraceFee: 40, arrivedFee: 60, noShowBaseFee: 80 },
    // Platform fee: this order's own costs, capped at 7% of the driver fare or ₹80, whichever is lower
    supportCostPerOrder: 2,
    platformFeeMaxPercent: 0.07,
    platformFeeMaxRupees: 80,
    notices: (req) => [
        ...(req.isExpresswayRestrictedRoute ? ['REROUTE_APPLIED: 3-wheelers are not allowed on the PVNR Expressway or ORR fast lanes. The route uses the service roads.'] : []),
        ...(req.isInBasement ? ['CLEARANCE_WARNING: The auto is about 2.1 m tall. The basement needs at least 2.2 m clearance.'] : [])
    ]
};
class AutoCngPricingEngine {
    static calculate(req) {
        return (0, vaayuPricingCore_1.calculateFare)(exports.AUTO_CNG_RATE_CARD, req);
    }
    static calculateCancellation(stage, driverWaitMinutesAtPickup = 0) {
        return (0, vaayuPricingCore_1.calculateCancellation)(exports.AUTO_CNG_RATE_CARD, stage, driverWaitMinutesAtPickup);
    }
}
exports.AutoCngPricingEngine = AutoCngPricingEngine;
AutoCngPricingEngine.rateCard = exports.AUTO_CNG_RATE_CARD;
