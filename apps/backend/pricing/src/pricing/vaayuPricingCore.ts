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

export type VehicleCode =
  | 'V_2W'
  | 'V_3W_ELECTRIC'
  | 'V_AUTO_CNG'
  | 'V_TATA_ACE'
  | 'V_PICKUP_8FT'
  | 'V_PICKUP_9FT'
  | 'V_14FT'
  | 'V_17FT';

/** The driver's GST registration, as held in the driver's KYC. */
export type DriverGstStatus =
  | 'UNREGISTERED'   // sheet Case 1 / Case 4
  | 'GST_REGISTERED' // sheet Case 2
  | 'GTA';           // Goods Transport Agency — sheet Case 3 / Case 5

/** Who is booking. A GST-registered business can take the 5% under reverse charge (sheet Case 6). */
export type CustomerType = 'INDIVIDUAL' | 'GST_REGISTERED_BUSINESS';

/** Who takes the customer's money. */
export type CollectionMode =
  | 'VAAYU_COLLECTS'   // UPI / card / wallet through Vaayu
  | 'CASH_TO_DRIVER';  // the driver is paid in cash and settles with Vaayu later

export enum BookingCancellationStage {
  BEFORE_DRIVER_ASSIGNED = 'BEFORE_DRIVER_ASSIGNED',
  DRIVER_ASSIGNED_WITHIN_GRACE = 'DRIVER_ASSIGNED_WITHIN_GRACE', // < 3 mins
  DRIVER_ASSIGNED_AFTER_GRACE = 'DRIVER_ASSIGNED_AFTER_GRACE',   // > 3 mins en route
  DRIVER_ARRIVED_AT_PICKUP = 'DRIVER_ARRIVED_AT_PICKUP',
  CUSTOMER_NO_SHOW = 'CUSTOMER_NO_SHOW'
}

export interface CargoDimensions {
  length: number;
  width: number;
  height: number;
}

export interface PricingRequest {
  tripId?: string;
  actualDistanceKm: number;
  durationWithTrafficMin: number;
  /** ISO 8601. Surges and truck no-entry windows use India time (IST), whatever the server's clock. */
  pickupTimestamp: string;
  cargoWeightKg: number;
  /** In the rate card's unit: centimetres for the 2-wheeler, feet for everything else. */
  dimensions?: CargoDimensions;
  isHazardousOrFlammable?: boolean;

  // Access & route notices
  isExpresswayRestrictedRoute?: boolean;  // PVNR Expressway / ORR main carriageway
  isInBasement?: boolean;
  isNarrowStreetAccess?: boolean;
  isDaytimeCityRestrictedZone?: boolean;  // police no-entry zone for trucks

  // Helper & stops. The helper also covers carrying up stairs and long carries: no separate charge.
  helperCount?: number;           // 0 or 1 (one helper at most)
  /** Stops between pickup and drop. A stop has no fee (the route through it is priced); each gets 3 free minutes of waiting. */
  stopsCount?: number;

  // Waiting (measured at the end of the trip)
  loadingUnloadingWaitMinutes?: number;
  transitWaypointsWaitMinutes?: number;  // all the waiting at stops together
  driverCausedDelayMinutes?: number;  // taken off the customer's waiting

  // Demand & weather. Peak applies by the clock (8–11 AM, 5–9 PM IST) or when the caller reports
  // more open orders than free drivers in the area.
  isRaining?: boolean;
  isPeakHourDemand?: boolean;

  /** How far the nearest free driver of this vehicle is from the pickup (km). Over 3 km, bigger vehicles add 10% to the driver fare. */
  nearestDriverKm?: number;

  // Outstation (Tata Ace 7ft and bigger only)
  isOutstation?: boolean;   // the drop is outside the home city
  isRoundTrip?: boolean;    // the vehicle comes back loaded or with the customer: no empty return charge

  // Pass-throughs (paid back to the driver in full)
  tollsAmount?: number;
  parkingCharges?: number;

  // Tax & payment
  driverGstStatus?: DriverGstStatus;  // default UNREGISTERED
  customerType?: CustomerType;        // default INDIVIDUAL
  collectionMode?: CollectionMode;    // default VAAYU_COLLECTS

  /** Extra demand multiplier from an admin or a pricing zone; stacks with the others under the 2x cap. */
  extraSurgeMultiplier?: number;

  /**
   * false when the caller checks trip length, outstation and helper limits itself (the Vaayu server does):
   * the fare is then worked out without throwing for them. Load, size and hazardous goods are always checked.
   */
  enforceLimits?: boolean;

  /** Fare quoted at booking. A final bill above 1.75x of it needs the customer's OTP approval. */
  quotedFareToLock?: number;
}

export interface DistanceSlab {
  /** Upper end of the slab in km; use Infinity for the last slab. */
  uptoKm: number;
  ratePerKm: number;
}

export interface OutstationRules {
  /** Daily allowance paid to the driver for each started 12 hours on the road. */
  driverAllowancePer12h: number;
  /** One-way trips: empty-return charge per km beyond this many km. */
  emptyReturnFreeKm: number;
  emptyReturnRatePerKm: number;
  /** Longest outstation trip this vehicle takes. */
  maxOutstationKm: number;
}

export interface CancellationRules {
  afterGraceFee: number;
  arrivedFee: number;
  noShowBaseFee: number;
}

export interface VehicleRateCard {
  code: VehicleCode;
  name: string;
  maxWeightKg: number;
  maxDimensions: CargoDimensions;
  dimensionUnit: 'cm' | 'ft';
  powertrain: string;

  // Driver fare
  baseFare: number;
  includedKm: number;          // covered by the base fare; also the minimum billable km
  slabs: DistanceSlab[];       // progressive, after includedKm
  perMinRate: number;          // time in traffic
  freeLoadingMinutes: number;
  loadingWaitRatePerMin: number;
  /** Waiting at stops beyond 3 free minutes per stop (₹3, ₹4 or ₹5 a minute by vehicle size). */
  transitWaitRatePerMin: number;
  maxHelpers: number;          // 0 = no helpers on this vehicle; at most 1 (one person) everywhere
  singleHelperFee: number;
  rainSurge: number;
  /** Share added to the driver fare when the nearest driver is far from the pickup (Tata Ace and bigger); null = never. */
  farPickupSurcharge: number | null;           // multiplier when raining
  maxTripKm: number;           // longest in-city trip

  outstation: OutstationRules | null;   // null = this vehicle does not do outstation trips
  cancellation: CancellationRules;

  /** Support cost Vaayu expects per order of this vehicle (bigger loads, more calls and disputes). */
  supportCostPerOrder: number;
  /** Platform fee ceiling: whichever is lower of this % of the driver fare and the rupee cap. */
  platformFeeMaxPercent: number;
  platformFeeMaxRupees: number;

  /** Vehicle-specific notices (basement height, EV range, no-entry windows, ...). */
  notices?: (req: PricingRequest, istHour: number) => string[];
}

// ----------------------------------------------------------------------------
// Shared policy numbers
// ----------------------------------------------------------------------------

/**
 * What one order costs Vaayu to run, before support. These are maximum (worst-case) values:
 * the real cost per order goes down as volumes and contracts improve; lower them here.
 */
export const PLATFORM_COST_MODEL = Object.freeze({
  mapsPerOrder: 1.0,          // route, ETA, place search for the booking
  mapsPerKm: 0.04,            // ETA refreshes and re-routes along the way
  trackingPerMinute: 0.02,    // live GPS pings and the customer's tracking socket
  messagingPerOrder: 1.2,     // pickup and delivery OTPs, notifications
  hostingPerOrder: 0.5,       // servers, database, storage, proof-of-delivery photos
  gatewayPercent: 0.02,       // payment gateway on what is collected online (0 for cash)
  marginPercent: 0.012,       // Vaayu's own margin on the driver fare (target 1%–2%)
  minimumFee: 3.0             // never below this
});

export const TAX = Object.freeze({
  fareGstRate: 0.05,          // GST on goods transport
  platformFeeGstRate: 0.18,   // GST on the platform (technology) fee
  tcsRate: 0.005              // TCS when Vaayu collects for a GST-registered / GTA driver (0.25% CGST + 0.25% SGST)
});

export const SURGES = Object.freeze({
  night: 1.25,                // 10:00 PM – 06:00 AM IST
  peak: 1.15,                 // peak hours, or more open orders than free drivers
  maxCombined: 2.0
});

/** Peak hours in IST, as [from, to) hours of the day. */
export const PEAK_HOURS: ReadonlyArray<readonly [number, number]> = Object.freeze([[8, 11], [17, 21]] as const);
export const FREE_WAIT_PER_STOP_MINUTES = 3;
export const FAR_PICKUP_KM = 3;

export const isPeakHour = (hourIst: number): boolean => PEAK_HOURS.some(([from, to]) => hourIst >= from && hourIst < to);

export const FARE_ESCALATION_CAP = 1.75;
/** A quote holds its price for this long, for the same customer and trip. */
export const QUOTE_VALID_MINUTES = 5;

// ----------------------------------------------------------------------------
// Result
// ----------------------------------------------------------------------------

export interface ChargeLine {
  chargeId: string;
  name: string;
  amount: number;
  description: string;
  /** Who keeps this money. */
  paidTo: 'DRIVER' | 'VAAYU' | 'GOVERNMENT';
}

export type FareGstTreatment =
  | 'COLLECTED_BY_VAAYU'      // unregistered driver: Vaayu bills and pays the 5%
  | 'COLLECTED_FOR_DRIVER'    // GST-registered or GTA driver billing an individual: 5% goes to the driver, who files it
  | 'REVERSE_CHARGE';         // GTA driver and a GST-registered business: the business pays the 5% itself

export interface PricingResult {
  success: true;
  quoteToken: string;
  quoteValidUntil: string;
  vehicle: { code: VehicleCode; name: string; maxWeightKg: number; maxDimensions: string; powertrain: string };
  metrics: {
    actualDistanceKm: number;
    billableDistanceKm: number;
    durationWithTrafficMin: number;
    billableLoadingWaitMin: number;
    billableTransitWaitMin: number;
    stopsCount: number;
    helpersCount: number;
    pickupHourIst: number;
  };
  driverFare: {
    baseFare: number;
    distanceFare: { slabs: number[]; total: number };
    timeFare: number;
    waitingFare: number;
    labour: { helperFee: number };
    farPickupCharge: number;
    outstation: { driverAllowance: number; emptyReturnCharge: number };
    subtotalBeforeSurge: number;
    surge: { applied: Array<{ type: string; multiplier: number }>; effectiveMultiplier: number; amount: number };
    minimumFareTopUp: number;
    total: number;            // the driver keeps all of this
  };
  platformFee: {
    costs: { maps: number; tracking: number; messaging: number; hosting: number; support: number; paymentGateway: number; margin: number };
    uncapped: number;
    cap: number;
    fee: number;              // what the customer is charged
    capped: boolean;
  };
  taxes: {
    fareGstTreatment: FareGstTreatment;
    fareGst: number;          // 5% on the driver fare, on the bill (0 under reverse charge)
    reverseChargeGst: number; // 5% the business pays itself under reverse charge (not on the bill)
    platformFeeGst: number;   // 18% on the platform fee
    totalGstOnBill: number;
  };
  passThroughs: { tolls: number; parking: number };
  customerTotal: number;      // rounded to the rupee
  roundingAdjustment: number; // kept by Vaayu (never taken from the driver)
  settlement: {
    collectionMode: CollectionMode;
    tcs: number;                  // deducted from the driver's payout
    driverPayout: number;         // what the driver ends up with for this order
    driverOwesVaayu: number;      // cash orders: what the driver settles with Vaayu
    vaayuReceives: number;        // platform fee + its GST + rounding (+ 5% when Vaayu bills it)
    vaayuPaysGovernment: number;  // GST and TCS that Vaayu files
  };
  lines: ChargeLine[];
  alerts?: string[];
  requiresCustomerOtpReapproval: boolean;
}

// ----------------------------------------------------------------------------
// Helpers
// ----------------------------------------------------------------------------

const r2 = (n: number): number => Math.round(n * 100) / 100;

/** Hour of day in India (UTC+05:30), so a server running in UTC still applies night surge correctly. */
export function istHour(iso: string): number {
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) throw new Error(`INVALID_PICKUP_TIME: "${iso}" is not an ISO 8601 date and time.`);
  const ist = new Date(ms + 330 * 60 * 1000);
  return ist.getUTCHours();
}

function nonNegative(name: string, value: number | undefined): number {
  const v = value ?? 0;
  if (!Number.isFinite(v) || v < 0) throw new Error(`INVALID_INPUT: ${name} must be zero or more (got ${value}).`);
  return v;
}

// ----------------------------------------------------------------------------
// The calculator
// ----------------------------------------------------------------------------

export function calculateFare(card: VehicleRateCard, req: PricingRequest): PricingResult {
  const lines: ChargeLine[] = [];
  const alerts: string[] = [];
  const driverLine = (chargeId: string, name: string, amount: number, description: string) =>
    lines.push({ chargeId, name, amount: r2(amount), description, paidTo: 'DRIVER' });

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
      throw new Error(
        `DIMENSION_LIMIT_EXCEEDED: The load (${length} x ${width} x ${height} ${card.dimensionUnit}) does not fit ${card.name} (${max.length} x ${max.width} x ${max.height} ${card.dimensionUnit}).`
      );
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

  const slabFares: number[] = [];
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
  const freeAtStops = stops * FREE_WAIT_PER_STOP_MINUTES;
  const billableTransitWait = Math.max(0, nonNegative('transitWaypointsWaitMinutes', req.transitWaypointsWaitMinutes) - freeAtStops);
  const waitingFare = billableLoadingWait * card.loadingWaitRatePerMin + billableTransitWait * card.transitWaitRatePerMin;
  if (waitingFare > 0) {
    driverLine('CHG_WAITING', 'Waiting', waitingFare,
      `${billableLoadingWait} min loading after ${card.freeLoadingMinutes} free, ${billableTransitWait} min at stops after ${freeAtStops} free (${FREE_WAIT_PER_STOP_MINUTES} per stop) at ₹${card.transitWaitRatePerMin}/min`);
  }

  // ---- STAGE 4: one helper (covers stairs and long carries too) -------------------
  const helperFee = helpers === 0 ? 0 : card.singleHelperFee;
  if (helperFee > 0) driverLine('CHG_HELPER', 'Loading helper (1 person)', helperFee, 'Loading, unloading, stairs and long carries');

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
  const applied: Array<{ type: string; multiplier: number }> = [];
  let multiplier = 1;
  if (hour >= 22 || hour < 6) { multiplier *= SURGES.night; applied.push({ type: 'NIGHT', multiplier: SURGES.night }); }
  if (req.isPeakHourDemand === true || isPeakHour(hour)) {
    multiplier *= SURGES.peak;
    applied.push({ type: req.isPeakHourDemand === true ? 'PEAK_DEMAND' : 'PEAK_HOURS', multiplier: SURGES.peak });
  }
  if (req.isRaining) { multiplier *= card.rainSurge; applied.push({ type: 'RAIN', multiplier: card.rainSurge }); }
  const extra = req.extraSurgeMultiplier ?? 1;
  if (!Number.isFinite(extra) || extra < 1) throw new Error(`INVALID_INPUT: extraSurgeMultiplier must be 1 or more (got ${req.extraSurgeMultiplier}).`);
  if (extra > 1) { multiplier *= extra; applied.push({ type: 'ZONE_DEMAND', multiplier: extra }); }
  const effectiveMultiplier = Math.min(SURGES.maxCombined, Math.round(multiplier * 1000) / 1000);
  const surgeAmount = subtotal * (effectiveMultiplier - 1);
  if (surgeAmount > 0) driverLine('CHG_SURGE', 'Surge', surgeAmount, `${effectiveMultiplier}x (${applied.map((a) => a.type).join(', ')}) — all of it goes to the driver`);

  // Far pickup (Tata Ace and bigger): the nearest driver is more than 3 km away, so the driver fare goes up 10%.
  const nearest = req.nearestDriverKm;
  const farPickupCharge = card.farPickupSurcharge && nearest !== undefined && Number.isFinite(nearest) && nearest > FAR_PICKUP_KM
    ? (subtotal + surgeAmount) * card.farPickupSurcharge : 0;
  if (farPickupCharge > 0) driverLine('CHG_FAR_PICKUP', `Far pickup (+${Math.round((card.farPickupSurcharge ?? 0) * 100)}%)`, farPickupCharge, `Nearest driver ${nearest!.toFixed(1)} km from the pickup`);

  // Minimum fare = the base fare; the driver fare is a whole rupee.
  const beforeMinimum = subtotal + surgeAmount + farPickupCharge + driverAllowance;
  const minimumFareTopUp = Math.max(0, card.baseFare - beforeMinimum);
  const driverFare = Math.round(beforeMinimum + minimumFareTopUp);

  // ---- STAGE 7: GST on the transport fare --------------------------------------
  const gstStatus: DriverGstStatus = req.driverGstStatus ?? 'UNREGISTERED';
  const customerType: CustomerType = req.customerType ?? 'INDIVIDUAL';
  const collectionMode: CollectionMode = req.collectionMode ?? 'VAAYU_COLLECTS';
  const fareGstTreatment: FareGstTreatment =
    gstStatus === 'UNREGISTERED' ? 'COLLECTED_BY_VAAYU'
      : gstStatus === 'GTA' && customerType === 'GST_REGISTERED_BUSINESS' ? 'REVERSE_CHARGE'
        : 'COLLECTED_FOR_DRIVER';
  const fiveP = r2(driverFare * TAX.fareGstRate);
  const fareGst = fareGstTreatment === 'REVERSE_CHARGE' ? 0 : fiveP;
  const reverseChargeGst = fareGstTreatment === 'REVERSE_CHARGE' ? fiveP : 0;

  // ---- STAGE 8: platform fee from this order's own costs -----------------------
  const parking = nonNegative('parkingCharges', req.parkingCharges);
  const tolls = nonNegative('tollsAmount', req.tollsAmount);
  const passThrough = parking + tolls;
  const cm = PLATFORM_COST_MODEL;
  const costs = {
    maps: r2(cm.mapsPerOrder + cm.mapsPerKm * billableKm),
    tracking: r2(cm.trackingPerMinute * (minutes + loadingWait)),
    messaging: cm.messagingPerOrder,
    hosting: cm.hostingPerOrder,
    support: card.supportCostPerOrder,
    paymentGateway: 0,
    margin: r2(cm.marginPercent * driverFare)
  };
  const beforeGateway = costs.maps + costs.tracking + costs.messaging + costs.hosting + costs.support + costs.margin;
  if (collectionMode === 'VAAYU_COLLECTS') {
    // The gateway charges on everything collected, its own share included: solve fee = r x (bill).
    const g = cm.gatewayPercent;
    const billWithoutGateway = driverFare + fareGst + passThrough + beforeGateway * (1 + TAX.platformFeeGstRate);
    costs.paymentGateway = r2((g * billWithoutGateway) / (1 - g * (1 + TAX.platformFeeGstRate)));
  }
  const uncapped = r2(beforeGateway + costs.paymentGateway);
  const cap = r2(Math.min(card.platformFeeMaxPercent * driverFare, card.platformFeeMaxRupees));
  const fee = r2(Math.max(cm.minimumFee, Math.min(uncapped, cap)));
  const platformFeeGst = r2(fee * TAX.platformFeeGstRate);

  // ---- STAGE 9: the customer's total -------------------------------------------
  const exact = driverFare + fareGst + fee + platformFeeGst + passThrough;
  const customerTotal = Math.round(exact);
  const roundingAdjustment = r2(customerTotal - exact);

  lines.push({ chargeId: 'CHG_PLATFORM_FEE', name: 'Platform fee', amount: fee,
    description: `Maps, live tracking, OTPs, servers, support and payments for this order${fee < uncapped ? ' (capped)' : ''}`, paidTo: 'VAAYU' });
  lines.push({ chargeId: 'CHG_GST_PLATFORM', name: 'GST on platform fee (18%)', amount: platformFeeGst, description: '9% CGST + 9% SGST', paidTo: 'GOVERNMENT' });
  if (fareGst > 0) {
    lines.push({ chargeId: 'CHG_GST_TRANSPORT', name: 'GST on transport (5%)', amount: fareGst,
      description: fareGstTreatment === 'COLLECTED_BY_VAAYU' ? 'Billed and paid by Vaayu (driver not GST-registered)' : "Collected for the driver's GST registration",
      paidTo: fareGstTreatment === 'COLLECTED_BY_VAAYU' ? 'GOVERNMENT' : 'DRIVER' });
  } else {
    alerts.push(`REVERSE_CHARGE: GST on transport (₹${reverseChargeGst}) is payable by the booking business under reverse charge and is not on this bill.`);
  }
  if (parking > 0) lines.push({ chargeId: 'CHG_PARKING', name: 'Parking / entry', amount: parking, description: 'Paid back to the driver in full', paidTo: 'DRIVER' });
  if (tolls > 0) lines.push({ chargeId: 'CHG_TOLLS', name: 'Tolls', amount: tolls, description: 'Paid back to the driver in full', paidTo: 'DRIVER' });
  if (roundingAdjustment !== 0) lines.push({ chargeId: 'CHG_ROUNDING', name: 'Rounding', amount: roundingAdjustment, description: 'To the nearest rupee', paidTo: 'VAAYU' });

  // ---- STAGE 10: who pays whom ---------------------------------------------------
  const driverEarns = driverFare + passThrough + (fareGstTreatment === 'COLLECTED_FOR_DRIVER' ? fareGst : 0);
  const vaayuGstOnFare = fareGstTreatment === 'COLLECTED_BY_VAAYU' ? fareGst : 0;
  const tcs = collectionMode === 'VAAYU_COLLECTS' && gstStatus !== 'UNREGISTERED' ? r2(driverFare * TAX.tcsRate) : 0;
  const vaayuReceives = r2(fee + platformFeeGst + vaayuGstOnFare + roundingAdjustment);
  const settlement = {
    collectionMode,
    tcs,
    driverPayout: r2(driverEarns - tcs),
    driverOwesVaayu: collectionMode === 'CASH_TO_DRIVER' ? vaayuReceives : 0,
    vaayuReceives,
    vaayuPaysGovernment: r2(platformFeeGst + vaayuGstOnFare + tcs)
  };

  // ---- STAGE 11: fare escalation guard -----------------------------------------
  let requiresCustomerOtpReapproval = false;
  if (req.quotedFareToLock && customerTotal > req.quotedFareToLock * FARE_ESCALATION_CAP) {
    requiresCustomerOtpReapproval = true;
    alerts.push(`FARE_CAP_WARNING: The bill (₹${customerTotal}) is more than ${FARE_ESCALATION_CAP}x the quote (₹${req.quotedFareToLock}). The customer must approve it with an OTP.`);
  }

  const d = card.maxDimensions;
  return {
    success: true,
    quoteToken: `QTE_${card.code}_${Date.now()}_${Math.random().toString(36).slice(2, 8).toUpperCase()}`,
    quoteValidUntil: new Date(Date.now() + QUOTE_VALID_MINUTES * 60 * 1000).toISOString(),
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
    customerTotal,
    roundingAdjustment,
    settlement,
    lines,
    alerts: alerts.length ? alerts : undefined,
    requiresCustomerOtpReapproval
  };
}

/** Cancellation and no-show. The driver gets all of it; 18% GST is not added to compensation. */
export function calculateCancellation(
  card: VehicleRateCard,
  stage: BookingCancellationStage,
  driverWaitMinutesAtPickup = 0
): { cancellationFee: number; driverCompensation: number; reason: string } {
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
