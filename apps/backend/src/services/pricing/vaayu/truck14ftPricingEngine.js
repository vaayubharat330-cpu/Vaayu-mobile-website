"use strict";
// ============================================================================
// VAAYU LOGISTICS — 14FT TRUCK 3.5 TON (EICHER / TATA 407) PRICING ENGINE
// Vehicle Code: V_14FT | Primary Cities: Hyderabad & Bengaluru
// ----------------------------------------------------------------------------
// The driver keeps 100% of the driver fare below. One helper at most (also covers stairs and long carries);
// stops have no fee, 3 free minutes of waiting each; tolls are quoted as not included. The platform fee, 18% GST on it, and
// 5% GST on the fare are added on top (see vaayuPricingCore.ts).
// Rate card vs. your previous version: Base ₹1299 → ₹1234; slabs ₹38 / ₹34 / ₹30 → ₹36 / ₹32.25 / ₹27.75; ₹4/min → ₹3.8/min.
// Outstation: ₹700 driver allowance per 12 h, empty return ₹25/km beyond 60 km (one-way only), up to 600 km.
// ============================================================================
Object.defineProperty(exports, "__esModule", { value: true });
exports.Truck14ftPricingEngine = exports.TRUCK_14FT_RATE_CARD = void 0;
const vaayuPricingCore_1 = require("./vaayuPricingCore");
exports.TRUCK_14FT_RATE_CARD = {
    code: 'V_14FT',
    name: '14ft Truck 3.5 Ton (Eicher / Tata 407)',
    maxWeightKg: 3500,
    maxDimensions: { length: 14.0, width: 6.0, height: 6.0 },
    dimensionUnit: 'ft',
    powertrain: 'Diesel ICV',
    // Driver fare
    baseFare: 1234,
    includedKm: 5,
    slabs: [
        { uptoKm: 15, ratePerKm: 36 },
        { uptoKm: 30, ratePerKm: 32.25 },
        { uptoKm: Infinity, ratePerKm: 27.75 }
    ],
    perMinRate: 3.8,
    freeLoadingMinutes: 60,
    loadingWaitRatePerMin: 5,
    transitWaitRatePerMin: 5,
    maxHelpers: 1,
    singleHelperFee: 400,
    rainSurge: 1.18,
    farPickupSurcharge: 0.1,
    maxTripKm: 150,
    outstation: {
        driverAllowancePer12h: 700,
        emptyReturnFreeKm: 60,
        emptyReturnRatePerKm: 25,
        maxOutstationKm: 600
    },
    cancellation: { afterGraceFee: 100, arrivedFee: 200, noShowBaseFee: 250 },
    // Platform fee: this order's own costs, capped at 7% of the driver fare or ₹300, whichever is lower
    supportCostPerOrder: 10,
    platformFeeMaxPercent: 0.07,
    platformFeeMaxRupees: 300,
    notices: (req, hour) => [
        ...(req.isDaytimeCityRestrictedZone && ((hour >= 8 && hour < 12) || (hour >= 16 && hour < 22))
            ? ['NO_ENTRY_HOURS: 14ft trucks may not enter the city core 8 AM–12 PM and 4–10 PM. Route via the ORR or book for 10 PM–6 AM.'] : []),
        ...(req.isInBasement ? ['BASEMENT_NOT_ALLOWED: The truck is about 3.4 m tall. Use a ground-level bay or loading dock.'] : [])
    ]
};
class Truck14ftPricingEngine {
    static calculate(req) {
        return (0, vaayuPricingCore_1.calculateFare)(exports.TRUCK_14FT_RATE_CARD, req);
    }
    static calculateCancellation(stage, driverWaitMinutesAtPickup = 0) {
        return (0, vaayuPricingCore_1.calculateCancellation)(exports.TRUCK_14FT_RATE_CARD, stage, driverWaitMinutesAtPickup);
    }
}
exports.Truck14ftPricingEngine = Truck14ftPricingEngine;
Truck14ftPricingEngine.rateCard = exports.TRUCK_14FT_RATE_CARD;
