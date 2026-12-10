"use strict";
// ============================================================================
// VAAYU LOGISTICS — TATA ACE 7FT (CHOTA HATHI) PRICING ENGINE
// Vehicle Code: V_TATA_ACE | Primary Cities: Hyderabad & Bengaluru
// ----------------------------------------------------------------------------
// The driver keeps 100% of the driver fare below. One helper at most (also covers stairs and long carries);
// stops have no fee, 3 free minutes of waiting each; tolls are quoted as not included. The platform fee, 18% GST on it, and
// 5% GST on the fare are added on top (see vaayuPricingCore.ts).
// Rate card vs. your previous version: Base ₹235 → ₹221; slabs ₹20.5 / ₹19.5 / ₹18.5 → ₹19.25 / ₹18.25 / ₹17.25; ₹2/min → ₹1.8/min. Outstation added: ₹400 per 12 h allowance, empty return ₹15/km beyond 50 km.
// Outstation: ₹400 driver allowance per 12 h, empty return ₹15/km beyond 50 km (one-way only), up to 300 km.
// ============================================================================
Object.defineProperty(exports, "__esModule", { value: true });
exports.TataAcePricingEngine = exports.TATA_ACE_RATE_CARD = void 0;
const vaayuPricingCore_1 = require("./vaayuPricingCore");
exports.TATA_ACE_RATE_CARD = {
    code: 'V_TATA_ACE',
    name: 'Tata Ace 7ft (Chota Hathi)',
    maxWeightKg: 750,
    maxDimensions: { length: 7.0, width: 4.8, height: 4.8 },
    dimensionUnit: 'ft',
    powertrain: 'Diesel / CNG / Electric LCV',
    // Driver fare
    baseFare: 221,
    includedKm: 3,
    slabs: [
        { uptoKm: 15, ratePerKm: 19.25 },
        { uptoKm: 30, ratePerKm: 18.25 },
        { uptoKm: Infinity, ratePerKm: 17.25 }
    ],
    perMinRate: 1.8,
    freeLoadingMinutes: 30,
    loadingWaitRatePerMin: 3,
    transitWaitRatePerMin: 4,
    maxHelpers: 1,
    singleHelperFee: 130,
    rainSurge: 1.18,
    farPickupSurcharge: 0.1,
    maxTripKm: 80,
    outstation: {
        driverAllowancePer12h: 400,
        emptyReturnFreeKm: 50,
        emptyReturnRatePerKm: 15,
        maxOutstationKm: 300
    },
    cancellation: { afterGraceFee: 50, arrivedFee: 80, noShowBaseFee: 100 },
    // Platform fee: this order's own costs, capped at 7% of the driver fare or ₹120, whichever is lower
    supportCostPerOrder: 4,
    platformFeeMaxPercent: 0.07,
    platformFeeMaxRupees: 120,
    notices: (req) => [
        ...(req.isInBasement ? ['BASEMENT_HEIGHT_WARNING: The Tata Ace is about 2.5 m tall; most basements have a 2.1 m barrier. Load and unload at ground level.'] : [])
    ]
};
class TataAcePricingEngine {
    static calculate(req) {
        return (0, vaayuPricingCore_1.calculateFare)(exports.TATA_ACE_RATE_CARD, req);
    }
    static calculateCancellation(stage, driverWaitMinutesAtPickup = 0) {
        return (0, vaayuPricingCore_1.calculateCancellation)(exports.TATA_ACE_RATE_CARD, stage, driverWaitMinutesAtPickup);
    }
}
exports.TataAcePricingEngine = TataAcePricingEngine;
TataAcePricingEngine.rateCard = exports.TATA_ACE_RATE_CARD;
