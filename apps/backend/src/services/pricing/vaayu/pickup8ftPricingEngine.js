"use strict";
// ============================================================================
// VAAYU LOGISTICS — PICKUP 8FT (BOLERO / DOST) PRICING ENGINE
// Vehicle Code: V_PICKUP_8FT | Primary Cities: Hyderabad & Bengaluru
// ----------------------------------------------------------------------------
// The driver keeps 100% of the driver fare below. One helper at most (also covers stairs and long carries);
// stops have no fee, 3 free minutes of waiting each; tolls are quoted as not included. The platform fee, 18% GST on it, and
// 5% GST on the fare are added on top (see vaayuPricingCore.ts).
// Rate card vs. your previous version: Base ₹310 → ₹330 (short trips were far below Porter, so the driver gets more); slabs ₹23.5 / ₹19.5 / ₹17 → ₹22.25 / ₹16.75 / ₹13.25; ₹2/min → ₹1.8/min.
// Outstation: ₹500 driver allowance per 12 h, empty return ₹18/km beyond 50 km (one-way only), up to 400 km.
// ============================================================================
Object.defineProperty(exports, "__esModule", { value: true });
exports.Pickup8ftPricingEngine = exports.PICKUP_8FT_RATE_CARD = void 0;
const vaayuPricingCore_1 = require("./vaayuPricingCore");
exports.PICKUP_8FT_RATE_CARD = {
    code: 'V_PICKUP_8FT',
    name: 'Pickup 8ft (Bolero / Dost)',
    maxWeightKg: 1200,
    maxDimensions: { length: 8.0, width: 5.0, height: 5.0 },
    dimensionUnit: 'ft',
    powertrain: 'Diesel / CNG LCV',
    // Driver fare
    baseFare: 330,
    includedKm: 3,
    slabs: [
        { uptoKm: 15, ratePerKm: 22.25 },
        { uptoKm: 30, ratePerKm: 16.75 },
        { uptoKm: Infinity, ratePerKm: 13.25 }
    ],
    perMinRate: 1.8,
    freeLoadingMinutes: 45,
    loadingWaitRatePerMin: 3.5,
    transitWaitRatePerMin: 4,
    maxHelpers: 1,
    singleHelperFee: 200,
    rainSurge: 1.18,
    farPickupSurcharge: 0.1,
    maxTripKm: 100,
    outstation: {
        driverAllowancePer12h: 500,
        emptyReturnFreeKm: 50,
        emptyReturnRatePerKm: 18,
        maxOutstationKm: 400
    },
    cancellation: { afterGraceFee: 60, arrivedFee: 100, noShowBaseFee: 120 },
    // Platform fee: this order's own costs, capped at 7% of the driver fare or ₹150, whichever is lower
    supportCostPerOrder: 5,
    platformFeeMaxPercent: 0.07,
    platformFeeMaxRupees: 150,
    notices: (req) => [
        ...(req.isInBasement ? ['BASEMENT_NOT_ALLOWED: The pickup is about 2.7 m tall. Load and unload at ground level.'] : []),
        ...(req.isNarrowStreetAccess ? ['ROAD_WIDTH_NOTICE: Needs a road at least 15 ft wide to turn and park.'] : [])
    ]
};
class Pickup8ftPricingEngine {
    static calculate(req) {
        return (0, vaayuPricingCore_1.calculateFare)(exports.PICKUP_8FT_RATE_CARD, req);
    }
    static calculateCancellation(stage, driverWaitMinutesAtPickup = 0) {
        return (0, vaayuPricingCore_1.calculateCancellation)(exports.PICKUP_8FT_RATE_CARD, stage, driverWaitMinutesAtPickup);
    }
}
exports.Pickup8ftPricingEngine = Pickup8ftPricingEngine;
Pickup8ftPricingEngine.rateCard = exports.PICKUP_8FT_RATE_CARD;
