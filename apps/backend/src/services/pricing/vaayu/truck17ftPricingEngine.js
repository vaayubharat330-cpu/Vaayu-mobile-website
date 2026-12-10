"use strict";
// ============================================================================
// VAAYU LOGISTICS — 17FT TRUCK 6.0 TON (EICHER / TATA 1109) PRICING ENGINE
// Vehicle Code: V_17FT | Primary Cities: Hyderabad & Bengaluru
// ----------------------------------------------------------------------------
// The driver keeps 100% of the driver fare below. One helper at most (also covers stairs and long carries);
// stops have no fee, 3 free minutes of waiting each; tolls are quoted as not included. The platform fee, 18% GST on it, and
// 5% GST on the fare are added on top (see vaayuPricingCore.ts).
// Rate card vs. your previous version: Base ₹2850 → ₹2708; slabs ₹50 / ₹44 / ₹38 → ₹47.5 / ₹41.75 / ₹36; ₹5/min → ₹4.75/min.
// Outstation: ₹900 driver allowance per 12 h, empty return ₹35/km beyond 60 km (one-way only), up to 800 km.
// ============================================================================
Object.defineProperty(exports, "__esModule", { value: true });
exports.Truck17ftPricingEngine = exports.TRUCK_17FT_RATE_CARD = void 0;
const vaayuPricingCore_1 = require("./vaayuPricingCore");
exports.TRUCK_17FT_RATE_CARD = {
    code: 'V_17FT',
    name: '17ft Truck 6.0 Ton (Eicher / Tata 1109)',
    maxWeightKg: 6000,
    maxDimensions: { length: 17.0, width: 7.0, height: 7.0 },
    dimensionUnit: 'ft',
    powertrain: 'Diesel MCV',
    // Driver fare
    baseFare: 2708,
    includedKm: 5,
    slabs: [
        { uptoKm: 15, ratePerKm: 47.5 },
        { uptoKm: 30, ratePerKm: 41.75 },
        { uptoKm: Infinity, ratePerKm: 36 }
    ],
    perMinRate: 4.75,
    freeLoadingMinutes: 90,
    loadingWaitRatePerMin: 7,
    transitWaitRatePerMin: 5,
    maxHelpers: 1,
    singleHelperFee: 500,
    rainSurge: 1.18,
    farPickupSurcharge: 0.1,
    maxTripKm: 200,
    outstation: {
        driverAllowancePer12h: 900,
        emptyReturnFreeKm: 60,
        emptyReturnRatePerKm: 35,
        maxOutstationKm: 800
    },
    cancellation: { afterGraceFee: 150, arrivedFee: 300, noShowBaseFee: 400 },
    // Platform fee: this order's own costs, capped at 7% of the driver fare or ₹450, whichever is lower
    supportCostPerOrder: 14,
    platformFeeMaxPercent: 0.07,
    platformFeeMaxRupees: 450,
    notices: (req, hour) => [
        ...(req.isDaytimeCityRestrictedZone && ((hour >= 7 && hour < 12) || (hour >= 16 && hour < 23))
            ? ['NO_ENTRY_HOURS: 17ft trucks may not enter the city core 7 AM–12 PM and 4–11 PM. Route via the ORR or book for 10:30 PM–6:30 AM.'] : []),
        ...(req.isInBasement ? ['BASEMENT_NOT_ALLOWED: The truck is about 3.6 m tall. Use a ground-level bay or factory dock.'] : [])
    ]
};
class Truck17ftPricingEngine {
    static calculate(req) {
        return (0, vaayuPricingCore_1.calculateFare)(exports.TRUCK_17FT_RATE_CARD, req);
    }
    static calculateCancellation(stage, driverWaitMinutesAtPickup = 0) {
        return (0, vaayuPricingCore_1.calculateCancellation)(exports.TRUCK_17FT_RATE_CARD, stage, driverWaitMinutesAtPickup);
    }
}
exports.Truck17ftPricingEngine = Truck17ftPricingEngine;
Truck17ftPricingEngine.rateCard = exports.TRUCK_17FT_RATE_CARD;
