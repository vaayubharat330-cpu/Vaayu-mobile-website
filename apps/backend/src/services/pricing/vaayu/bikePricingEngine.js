"use strict";
// ============================================================================
// VAAYU LOGISTICS — 2-WHEELER (BIKE COURIER) PRICING ENGINE
// Vehicle Code: V_2W | Primary Cities: Hyderabad & Bengaluru
// ----------------------------------------------------------------------------
// The driver keeps 100% of the driver fare below. One helper at most (also covers stairs and long carries);
// stops have no fee, 3 free minutes of waiting each; tolls are quoted as not included. The platform fee, 18% GST on it, and
// 5% GST on the fare are added on top (see vaayuPricingCore.ts).
// Rate card vs. your previous version: Base ₹40 → ₹38; slabs ₹8 / ₹9.5 / ₹11 → ₹7.5 / ₹9 / ₹10.5; ₹1/min → ₹0.95/min. Waiting: 5 + 5 free minutes (pickup + drop) are now 10 free minutes in total.
// City trips only (no outstation).
// ============================================================================
Object.defineProperty(exports, "__esModule", { value: true });
exports.BikePricingEngine = exports.BIKE_RATE_CARD = void 0;
const vaayuPricingCore_1 = require("./vaayuPricingCore");
exports.BIKE_RATE_CARD = {
    code: 'V_2W',
    name: '2-Wheeler (Bike Courier)',
    maxWeightKg: 20,
    maxDimensions: { length: 40, width: 40, height: 40 },
    dimensionUnit: 'cm',
    powertrain: 'Petrol / Electric 2-wheeler',
    // Driver fare
    baseFare: 38,
    includedKm: 1.5,
    slabs: [
        { uptoKm: 10, ratePerKm: 7.5 },
        { uptoKm: 20, ratePerKm: 9.0 },
        { uptoKm: Infinity, ratePerKm: 10.5 }
    ],
    perMinRate: 0.95,
    freeLoadingMinutes: 10,
    loadingWaitRatePerMin: 1.5,
    transitWaitRatePerMin: 3,
    maxHelpers: 0,
    singleHelperFee: 0,
    rainSurge: 1.25,
    farPickupSurcharge: null,
    maxTripKm: 35,
    outstation: null,
    cancellation: { afterGraceFee: 25, arrivedFee: 35, noShowBaseFee: 40 },
    // Platform fee: this order's own costs, capped at 7% of the driver fare or ₹40, whichever is lower
    supportCostPerOrder: 1,
    platformFeeMaxPercent: 0.07,
    platformFeeMaxRupees: 40,
    notices: (req) => [
        ...(req.isExpresswayRestrictedRoute ? ['REROUTE_APPLIED: 2-wheelers are not allowed on the PVNR Expressway or the ORR main carriageway. The route uses the service roads.'] : [])
    ]
};
class BikePricingEngine {
    static calculate(req) {
        return (0, vaayuPricingCore_1.calculateFare)(exports.BIKE_RATE_CARD, req);
    }
    static calculateCancellation(stage, driverWaitMinutesAtPickup = 0) {
        return (0, vaayuPricingCore_1.calculateCancellation)(exports.BIKE_RATE_CARD, stage, driverWaitMinutesAtPickup);
    }
}
exports.BikePricingEngine = BikePricingEngine;
BikePricingEngine.rateCard = exports.BIKE_RATE_CARD;
