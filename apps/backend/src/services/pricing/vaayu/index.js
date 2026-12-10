"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __exportStar = (this && this.__exportStar) || function(m, exports) {
    for (var p in m) if (p !== "default" && !Object.prototype.hasOwnProperty.call(exports, p)) __createBinding(exports, m, p);
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.ENGINES = exports.Truck17ftPricingEngine = exports.Truck14ftPricingEngine = exports.Pickup9ftPricingEngine = exports.Pickup8ftPricingEngine = exports.TataAcePricingEngine = exports.AutoCngPricingEngine = exports.Electric3WPricingEngine = exports.BikePricingEngine = void 0;
exports.effectiveRateCard = effectiveRateCard;
exports.calculateWithPolicy = calculateWithPolicy;
// All eight Vaayu vehicle pricing engines, by vehicle code.
const bikePricingEngine_1 = require("./bikePricingEngine");
Object.defineProperty(exports, "BikePricingEngine", { enumerable: true, get: function () { return bikePricingEngine_1.BikePricingEngine; } });
const electric3wPricingEngine_1 = require("./electric3wPricingEngine");
Object.defineProperty(exports, "Electric3WPricingEngine", { enumerable: true, get: function () { return electric3wPricingEngine_1.Electric3WPricingEngine; } });
const autoCngPricingEngine_1 = require("./autoCngPricingEngine");
Object.defineProperty(exports, "AutoCngPricingEngine", { enumerable: true, get: function () { return autoCngPricingEngine_1.AutoCngPricingEngine; } });
const tataAcePricingEngine_1 = require("./tataAcePricingEngine");
Object.defineProperty(exports, "TataAcePricingEngine", { enumerable: true, get: function () { return tataAcePricingEngine_1.TataAcePricingEngine; } });
const pickup8ftPricingEngine_1 = require("./pickup8ftPricingEngine");
Object.defineProperty(exports, "Pickup8ftPricingEngine", { enumerable: true, get: function () { return pickup8ftPricingEngine_1.Pickup8ftPricingEngine; } });
const pickup9ftPricingEngine_1 = require("./pickup9ftPricingEngine");
Object.defineProperty(exports, "Pickup9ftPricingEngine", { enumerable: true, get: function () { return pickup9ftPricingEngine_1.Pickup9ftPricingEngine; } });
const truck14ftPricingEngine_1 = require("./truck14ftPricingEngine");
Object.defineProperty(exports, "Truck14ftPricingEngine", { enumerable: true, get: function () { return truck14ftPricingEngine_1.Truck14ftPricingEngine; } });
const truck17ftPricingEngine_1 = require("./truck17ftPricingEngine");
Object.defineProperty(exports, "Truck17ftPricingEngine", { enumerable: true, get: function () { return truck17ftPricingEngine_1.Truck17ftPricingEngine; } });
const vaayuPricingCore_1 = require("./vaayuPricingCore");
__exportStar(require("./vaayuPricingCore"), exports);
exports.ENGINES = {
    V_2W: bikePricingEngine_1.BikePricingEngine,
    V_3W_ELECTRIC: electric3wPricingEngine_1.Electric3WPricingEngine,
    V_AUTO_CNG: autoCngPricingEngine_1.AutoCngPricingEngine,
    V_TATA_ACE: tataAcePricingEngine_1.TataAcePricingEngine,
    V_PICKUP_8FT: pickup8ftPricingEngine_1.Pickup8ftPricingEngine,
    V_PICKUP_9FT: pickup9ftPricingEngine_1.Pickup9ftPricingEngine,
    V_14FT: truck14ftPricingEngine_1.Truck14ftPricingEngine,
    V_17FT: truck17ftPricingEngine_1.Truck17ftPricingEngine
};
/** The rate card a vehicle is priced on under a policy: the built-in card with the policy's changes. */
function effectiveRateCard(code, policy = vaayuPricingCore_1.DEFAULT_POLICY) {
    const engine = exports.ENGINES[code];
    if (!engine)
        throw new Error(`UNKNOWN_VEHICLE: ${code}`);
    return (0, vaayuPricingCore_1.applyVehicleOverrides)(engine.rateCard, policy.vehicles?.[code]);
}
/** Price one trip on one vehicle under a policy (the published one on the server). */
function calculateWithPolicy(code, req, policy = vaayuPricingCore_1.DEFAULT_POLICY) {
    return (0, vaayuPricingCore_1.calculateFare)(effectiveRateCard(code, policy), req, policy);
}
