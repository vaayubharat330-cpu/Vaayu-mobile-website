"use strict";
// ============================================================================
// VAAYU LOGISTICS — PICKUP 9FT / 1.7 TON (BOLERO XL / BADA DOST) PRICING ENGINE
// Vehicle Code: V_PICKUP_9FT | Primary Cities: Hyderabad & Bengaluru
// ----------------------------------------------------------------------------
// The driver keeps 100% of the driver fare below. One helper at most (also covers stairs and long carries);
// stops have no fee, 3 free minutes of waiting each; tolls are quoted as not included. The platform fee, 18% GST on it, and
// 5% GST on the fare are added on top (see vaayuPricingCore.ts).
// Rate card vs. your previous version: Base ₹420 → ₹452 (short trips were far below Porter, so the driver gets more); slabs ₹28 / ₹24 / ₹19 → ₹26.5 / ₹20 / ₹14.5; ₹2.5/min → ₹2.25/min.
// Outstation: ₹550 driver allowance per 12 h, empty return ₹20/km beyond 50 km (one-way only), up to 400 km.
// ============================================================================
Object.defineProperty(exports, "__esModule", { value: true });
exports.Pickup9ftPricingEngine = exports.PICKUP_9FT_RATE_CARD = void 0;
const vaayuPricingCore_1 = require("./vaayuPricingCore");
exports.PICKUP_9FT_RATE_CARD = {
    code: 'V_PICKUP_9FT',
    name: 'Pickup 9ft / 1.7 Ton (Bolero XL / Bada Dost)',
    maxWeightKg: 1700,
    maxDimensions: { length: 9.0, width: 5.5, height: 5.5 },
    dimensionUnit: 'ft',
    powertrain: 'Diesel / CNG LCV',
    // Driver fare
    baseFare: 452,
    includedKm: 4,
    slabs: [
        { uptoKm: 15, ratePerKm: 26.5 },
        { uptoKm: 30, ratePerKm: 20.0 },
        { uptoKm: Infinity, ratePerKm: 14.5 }
    ],
    perMinRate: 2.25,
    freeLoadingMinutes: 50,
    loadingWaitRatePerMin: 4,
    transitWaitRatePerMin: 4,
    maxHelpers: 1,
    singleHelperFee: 250,
    rainSurge: 1.18,
    farPickupSurcharge: 0.1,
    maxTripKm: 100,
    outstation: {
        driverAllowancePer12h: 550,
        emptyReturnFreeKm: 50,
        emptyReturnRatePerKm: 20,
        maxOutstationKm: 400
    },
    cancellation: { afterGraceFee: 70, arrivedFee: 120, noShowBaseFee: 150 },
    // Platform fee: this order's own costs, capped at 7% of the driver fare or ₹180, whichever is lower
    supportCostPerOrder: 6,
    platformFeeMaxPercent: 0.07,
    platformFeeMaxRupees: 180,
    notices: (req) => [
        ...(req.isInBasement ? ['BASEMENT_NOT_ALLOWED: The 1.7 ton pickup is about 2.9 m tall. Load and unload at ground level.'] : []),
        ...(req.isNarrowStreetAccess ? ['ROAD_WIDTH_NOTICE: Needs a road at least 20 ft wide to turn and park.'] : [])
    ]
};
class Pickup9ftPricingEngine {
    static calculate(req) {
        return (0, vaayuPricingCore_1.calculateFare)(exports.PICKUP_9FT_RATE_CARD, req);
    }
    static calculateCancellation(stage, driverWaitMinutesAtPickup = 0) {
        return (0, vaayuPricingCore_1.calculateCancellation)(exports.PICKUP_9FT_RATE_CARD, stage, driverWaitMinutesAtPickup);
    }
}
exports.Pickup9ftPricingEngine = Pickup9ftPricingEngine;
Pickup9ftPricingEngine.rateCard = exports.PICKUP_9FT_RATE_CARD;
