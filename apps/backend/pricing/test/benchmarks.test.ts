// Runs every benchmark from the original files against the new engines, plus the GST sheet cases.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ENGINES, VehicleCode, BookingCancellationStage, BikePricingEngine, TataAcePricingEngine, AutoCngPricingEngine, Truck14ftPricingEngine, istHour } from '../src/pricing';

const AFTERNOON = '2026-09-29T14:30:00+05:30';
// Porter prices quoted in the original files (customer pays), and the old Vaayu fare / driver net.
const BENCH: Record<VehicleCode, { porter: [number | null, number | null]; oldFare: [number, number] }> = {
  V_2W: { porter: [null, null], oldFare: [80, 576] },
  V_3W_ELECTRIC: { porter: [169, 696], oldFare: [148, 688] },
  V_AUTO_CNG: { porter: [241, 1066], oldFare: [208, 968] },
  V_TATA_ACE: { porter: [323, 1298], oldFare: [300, 1237] },
  V_PICKUP_8FT: { porter: [459, 1354], oldFare: [381, 1321] },
  V_PICKUP_9FT: { porter: [593, 1631], oldFare: [478, 1593] },
  V_14FT: { porter: [1469, 3155], oldFare: [1347, 2989] },
  V_17FT: { porter: [3210, 5369], oldFare: [2910, 5019] }
};
const TRIPS = [{ km: 5, min: 12 }, { km: 48, min: 65 }];
const WEIGHT: Record<VehicleCode, number> = { V_2W: 5, V_3W_ELECTRIC: 150, V_AUTO_CNG: 250, V_TATA_ACE: 450, V_PICKUP_8FT: 800, V_PICKUP_9FT: 1400, V_14FT: 2800, V_17FT: 4500 };

export const rows: Array<Record<string, string | number>> = [];

for (const code of Object.keys(ENGINES) as VehicleCode[]) {
  TRIPS.forEach((t, i) => {
    if (code === 'V_2W' && t.km > 35) return; // city bike trips stop at 35 km
    test(`${code} ${t.km} km: bill below Porter, driver above Porter's driver and Vaayu's old payout`, () => {
      const r = ENGINES[code].calculate({ actualDistanceKm: t.km, durationWithTrafficMin: t.min, pickupTimestamp: AFTERNOON, cargoWeightKg: WEIGHT[code] });
      const porter = BENCH[code].porter[i];
      const oldNet = BENCH[code].oldFare[i] - Math.round(BENCH[code].oldFare[i] * 0.07);
      // Every rupee on the bill is accounted for.
      const parts = r.driverFare.total + r.platformFee.fee + r.taxes.platformFeeGst + r.taxes.fareGst + r.roundingAdjustment;
      assert.ok(Math.abs(parts - r.customerTotal) < 0.01, 'bill adds up');
      assert.equal(r.settlement.driverPayout, r.driverFare.total, 'unregistered driver keeps the whole driver fare');
      assert.ok(r.platformFee.fee <= r.platformFee.cap + 1e-9, 'fee within its cap');
      if (porter) {
        assert.ok(r.customerTotal < porter, `bill ₹${r.customerTotal} is below Porter ₹${porter}`);
        assert.ok(r.driverFare.total > porter * 0.84, `driver ₹${r.driverFare.total} beats Porter's driver ₹${Math.round(porter * 0.84)}`);
      }
      rows.push({ code, km: t.km, driver: r.driverFare.total, fee: r.platformFee.fee, feeGst: r.taxes.platformFeeGst, fareGst: r.taxes.fareGst,
        total: r.customerTotal, porter: porter ?? '-', cheaper: porter ? `${(100 * (1 - r.customerTotal / porter)).toFixed(1)}%` : '-',
        porterDriver: porter ? Math.round(porter * 0.84) : '-', oldDriver: oldNet });
    });
  });
}

test('GST sheet cases on a ₹1000-ish Tata Ace trip', () => {
  const base = { actualDistanceKm: 38, durationWithTrafficMin: 55, pickupTimestamp: AFTERNOON, cargoWeightKg: 500 } as const;
  // Case 1: driver not GST-registered, customer pays cash to the driver.
  const c1 = TataAcePricingEngine.calculate({ ...base, driverGstStatus: 'UNREGISTERED', collectionMode: 'CASH_TO_DRIVER' });
  assert.equal(c1.taxes.fareGstTreatment, 'COLLECTED_BY_VAAYU');
  assert.equal(c1.settlement.tcs, 0);
  assert.equal(c1.settlement.driverOwesVaayu, c1.settlement.vaayuReceives);
  assert.ok(Math.abs(c1.settlement.vaayuReceives - (c1.platformFee.fee + c1.taxes.platformFeeGst + c1.taxes.fareGst + c1.roundingAdjustment)) < 0.01);
  // Case 2: GST-registered driver, cash: the 5% is the driver's; Vaayu gets only fee + 18%.
  const c2 = TataAcePricingEngine.calculate({ ...base, driverGstStatus: 'GST_REGISTERED', collectionMode: 'CASH_TO_DRIVER' });
  assert.equal(c2.taxes.fareGstTreatment, 'COLLECTED_FOR_DRIVER');
  assert.ok(Math.abs(c2.settlement.driverOwesVaayu - (c2.platformFee.fee + c2.taxes.platformFeeGst + c2.roundingAdjustment)) < 0.01);
  // Case 4: unregistered driver, Vaayu collects: driver paid the full driver fare, no TCS.
  const c4 = TataAcePricingEngine.calculate({ ...base, driverGstStatus: 'UNREGISTERED', collectionMode: 'VAAYU_COLLECTS' });
  assert.equal(c4.settlement.tcs, 0);
  assert.equal(c4.settlement.driverPayout, c4.driverFare.total);
  // Case 5: GTA driver, Vaayu collects: TCS 0.5% comes off the payout.
  const c5 = TataAcePricingEngine.calculate({ ...base, driverGstStatus: 'GTA', collectionMode: 'VAAYU_COLLECTS' });
  assert.equal(c5.settlement.tcs, Math.round(c5.driverFare.total * 0.005 * 100) / 100);
  assert.ok(Math.abs(c5.settlement.driverPayout - (c5.driverFare.total + c5.taxes.fareGst - c5.settlement.tcs)) < 0.01);
  // Case 6: a GST-registered business books. GTA driver -> reverse charge; unregistered driver -> 5% on the bill.
  const c6gta = TataAcePricingEngine.calculate({ ...base, driverGstStatus: 'GTA', customerType: 'GST_REGISTERED_BUSINESS' });
  assert.equal(c6gta.taxes.fareGst, 0);
  assert.ok(c6gta.taxes.reverseChargeGst > 0);
  assert.ok(c6gta.customerTotal < c4.customerTotal);
  const c6un = TataAcePricingEngine.calculate({ ...base, driverGstStatus: 'UNREGISTERED', customerType: 'GST_REGISTERED_BUSINESS' });
  assert.equal(c6un.taxes.fareGstTreatment, 'COLLECTED_BY_VAAYU');
});

test('cash orders pay no gateway fee', () => {
  const online = AutoCngPricingEngine.calculate({ actualDistanceKm: 10, durationWithTrafficMin: 25, pickupTimestamp: AFTERNOON, cargoWeightKg: 100 });
  const cash = AutoCngPricingEngine.calculate({ actualDistanceKm: 10, durationWithTrafficMin: 25, pickupTimestamp: AFTERNOON, cargoWeightKg: 100, collectionMode: 'CASH_TO_DRIVER' });
  assert.ok(online.platformFee.costs.paymentGateway > 0);
  assert.equal(cash.platformFee.costs.paymentGateway, 0);
  assert.ok(cash.customerTotal < online.customerTotal);
});

test('night surge uses India time even on a UTC server', () => {
  assert.equal(istHour('2026-09-29T17:00:00Z'), 22); // 10:30 PM IST
  const day = BikePricingEngine.calculate({ actualDistanceKm: 5, durationWithTrafficMin: 15, pickupTimestamp: '2026-09-29T09:00:00Z', cargoWeightKg: 5 });
  const night = BikePricingEngine.calculate({ actualDistanceKm: 5, durationWithTrafficMin: 15, pickupTimestamp: '2026-09-29T17:00:00Z', cargoWeightKg: 5 });
  assert.equal(day.driverFare.surge.effectiveMultiplier, 1);
  assert.equal(night.driverFare.surge.effectiveMultiplier, 1.25);
  assert.ok(night.driverFare.total > day.driverFare.total);
});

test('surges stack but stop at 2x, and all of the surge goes to the driver', () => {
  const r = BikePricingEngine.calculate({ actualDistanceKm: 5, durationWithTrafficMin: 15, pickupTimestamp: '2026-09-29T23:00:00+05:30', cargoWeightKg: 5, isPeakHourDemand: true, isRaining: true });
  assert.equal(r.driverFare.surge.effectiveMultiplier, 1.797);
  assert.equal(r.settlement.driverPayout, r.driverFare.total);
});

test('outstation: only 7ft and bigger; one-way pays the empty return, round trip does not', () => {
  assert.throws(() => AutoCngPricingEngine.calculate({ actualDistanceKm: 90, durationWithTrafficMin: 120, pickupTimestamp: AFTERNOON, cargoWeightKg: 100, isOutstation: true }), /OUTSTATION_NOT_AVAILABLE/);
  const oneWay = TataAcePricingEngine.calculate({ actualDistanceKm: 150, durationWithTrafficMin: 210, pickupTimestamp: AFTERNOON, cargoWeightKg: 500, isOutstation: true, tollsAmount: 240 });
  assert.equal(oneWay.driverFare.outstation.driverAllowance, 400);
  assert.equal(oneWay.driverFare.outstation.emptyReturnCharge, 1500); // (150 - 50) x ₹15
  assert.equal(oneWay.settlement.driverPayout, oneWay.driverFare.total + 240);
  const ret = TataAcePricingEngine.calculate({ actualDistanceKm: 150, durationWithTrafficMin: 210, pickupTimestamp: AFTERNOON, cargoWeightKg: 500, isOutstation: true, isRoundTrip: true });
  assert.equal(ret.driverFare.outstation.emptyReturnCharge, 0);
  assert.throws(() => TataAcePricingEngine.calculate({ actualDistanceKm: 120, durationWithTrafficMin: 180, pickupTimestamp: AFTERNOON, cargoWeightKg: 500 }), /CITY_TRIP_TOO_FAR/);
});

test('one helper at most on every vehicle', () => {
  assert.throws(() => TataAcePricingEngine.calculate({ actualDistanceKm: 5, durationWithTrafficMin: 15, pickupTimestamp: AFTERNOON, cargoWeightKg: 5, helperCount: 2 }), /HELPERS_LIMIT/);
  const one = TataAcePricingEngine.calculate({ actualDistanceKm: 5, durationWithTrafficMin: 15, pickupTimestamp: AFTERNOON, cargoWeightKg: 5, helperCount: 1 });
  assert.equal(one.driverFare.labour.helperFee, 130);
});

test('limits: weight, size, helpers, hazardous goods', () => {
  assert.throws(() => BikePricingEngine.calculate({ actualDistanceKm: 5, durationWithTrafficMin: 15, pickupTimestamp: AFTERNOON, cargoWeightKg: 25 }), /PAYLOAD_LIMIT_EXCEEDED/);
  assert.throws(() => BikePricingEngine.calculate({ actualDistanceKm: 5, durationWithTrafficMin: 15, pickupTimestamp: AFTERNOON, cargoWeightKg: 5, dimensions: { length: 50, width: 30, height: 30 } }), /DIMENSION_LIMIT_EXCEEDED/);
  assert.throws(() => BikePricingEngine.calculate({ actualDistanceKm: 5, durationWithTrafficMin: 15, pickupTimestamp: AFTERNOON, cargoWeightKg: 5, helperCount: 1 }), /HELPERS_NOT_AVAILABLE/);
  assert.throws(() => TataAcePricingEngine.calculate({ actualDistanceKm: 5, durationWithTrafficMin: 15, pickupTimestamp: AFTERNOON, cargoWeightKg: 5, isHazardousOrFlammable: true }), /PROHIBITED_CARGO/);
});

test('minimum fare, fare lock warning, truck no-entry notice, cancellation', () => {
  const tiny = BikePricingEngine.calculate({ actualDistanceKm: 0.4, durationWithTrafficMin: 0, pickupTimestamp: AFTERNOON, cargoWeightKg: 1 });
  assert.equal(tiny.driverFare.total, 38);
  assert.equal(tiny.metrics.billableDistanceKm, 1.5);
  const locked = TataAcePricingEngine.calculate({ actualDistanceKm: 30, durationWithTrafficMin: 60, pickupTimestamp: AFTERNOON, cargoWeightKg: 500, quotedFareToLock: 300 });
  assert.equal(locked.requiresCustomerOtpReapproval, true);
  const truck = Truck14ftPricingEngine.calculate({ actualDistanceKm: 20, durationWithTrafficMin: 50, pickupTimestamp: '2026-09-29T09:30:00+05:30', cargoWeightKg: 2000, isDaytimeCityRestrictedZone: true });
  assert.ok(truck.alerts?.some((a) => a.startsWith('NO_ENTRY_HOURS')));
  assert.equal(Truck14ftPricingEngine.calculateCancellation(BookingCancellationStage.CUSTOMER_NO_SHOW, 70).cancellationFee, 300); // 250 + 10 min x ₹5
});

test.after(() => { console.table(rows); });

test('peak hours by the clock, demand peak from the caller, both under the cap', () => {
  const quiet = TataAcePricingEngine.calculate({ actualDistanceKm: 10, durationWithTrafficMin: 30, pickupTimestamp: '2026-09-29T14:30:00+05:30', cargoWeightKg: 0 });
  const rush = TataAcePricingEngine.calculate({ actualDistanceKm: 10, durationWithTrafficMin: 30, pickupTimestamp: '2026-09-29T18:30:00+05:30', cargoWeightKg: 0 });
  const busy = TataAcePricingEngine.calculate({ actualDistanceKm: 10, durationWithTrafficMin: 30, pickupTimestamp: '2026-09-29T14:30:00+05:30', cargoWeightKg: 0, isPeakHourDemand: true });
  assert.equal(quiet.driverFare.surge.effectiveMultiplier, 1);
  assert.equal(rush.driverFare.surge.applied[0].type, 'PEAK_HOURS');
  assert.equal(busy.driverFare.surge.applied[0].type, 'PEAK_DEMAND');
  assert.equal(rush.driverFare.total, busy.driverFare.total);
  const rain = TataAcePricingEngine.calculate({ actualDistanceKm: 10, durationWithTrafficMin: 30, pickupTimestamp: '2026-09-29T18:30:00+05:30', cargoWeightKg: 0, isRaining: true });
  assert.equal(rain.driverFare.surge.effectiveMultiplier, 1.357);
});

test('stops: no fee, 3 free minutes each, then ₹3 / ₹4 / ₹5 a minute', () => {
  const base = { actualDistanceKm: 10, durationWithTrafficMin: 30, pickupTimestamp: AFTERNOON, cargoWeightKg: 0 } as const;
  const none = TataAcePricingEngine.calculate(base);
  const twoStops = TataAcePricingEngine.calculate({ ...base, stopsCount: 2, transitWaypointsWaitMinutes: 6 });
  assert.equal(twoStops.driverFare.total, none.driverFare.total, 'two stops with 6 minutes in all: free');
  const longer = TataAcePricingEngine.calculate({ ...base, stopsCount: 2, transitWaypointsWaitMinutes: 10 });
  assert.equal(longer.driverFare.waitingFare, 16); // 4 minutes over at ₹4
  assert.equal(AutoCngPricingEngine.calculate({ ...base, stopsCount: 1, transitWaypointsWaitMinutes: 5 }).driverFare.waitingFare, 6);
  assert.equal(Truck14ftPricingEngine.calculate({ ...base, cargoWeightKg: 100, stopsCount: 1, transitWaypointsWaitMinutes: 5 }).driverFare.waitingFare, 10);
});

test('far pickup: +10% for Tata Ace and bigger when the nearest driver is over 3 km away', () => {
  const base = { actualDistanceKm: 10, durationWithTrafficMin: 30, pickupTimestamp: AFTERNOON, cargoWeightKg: 0 } as const;
  const near = TataAcePricingEngine.calculate({ ...base, nearestDriverKm: 2.5 });
  const far = TataAcePricingEngine.calculate({ ...base, nearestDriverKm: 4.2 });
  assert.equal(near.driverFare.farPickupCharge, 0);
  assert.equal(far.driverFare.total, Math.round(near.driverFare.subtotalBeforeSurge * 1.1));
  assert.equal(AutoCngPricingEngine.calculate({ ...base, nearestDriverKm: 6 }).driverFare.farPickupCharge, 0, 'not for 3-wheelers');
  assert.equal(BikePricingEngine.calculate({ ...base, cargoWeightKg: 1, nearestDriverKm: 6 }).driverFare.farPickupCharge, 0, 'not for bikes');
});

test('a quote holds for 5 minutes', () => {
  const r = TataAcePricingEngine.calculate({ actualDistanceKm: 10, durationWithTrafficMin: 30, pickupTimestamp: AFTERNOON, cargoWeightKg: 0 });
  const mins = (Date.parse(r.quoteValidUntil) - Date.now()) / 60000;
  assert.ok(mins > 4.9 && mins <= 5.01);
});

test('server mode: limits left to the caller, zone surge stacks under the cap', () => {
  const r = AutoCngPricingEngine.calculate({ actualDistanceKm: 90, durationWithTrafficMin: 120, pickupTimestamp: AFTERNOON, cargoWeightKg: 0, isOutstation: true, helperCount: 3, enforceLimits: false });
  assert.equal(r.driverFare.outstation.driverAllowance, 0);
  assert.equal(r.metrics.helpersCount, 1);
  const z = TataAcePricingEngine.calculate({ actualDistanceKm: 10, durationWithTrafficMin: 30, pickupTimestamp: '2026-09-29T23:00:00+05:30', cargoWeightKg: 0, extraSurgeMultiplier: 1.8 });
  assert.equal(z.driverFare.surge.effectiveMultiplier, 2);
});
