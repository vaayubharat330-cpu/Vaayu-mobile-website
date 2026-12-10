// The admin-editable policy: every rule changes the fare the way the admin panel says it does.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_POLICY, PricingPolicy, calculateWithPolicy, effectiveRateCard, PricingRequest } from '../src/pricing';

const clone = (): PricingPolicy => JSON.parse(JSON.stringify(DEFAULT_POLICY, (_k, v) => (v === Infinity ? null : v)));
const AFTERNOON = '2026-09-29T14:30:00+05:30';
const req = (o: Partial<PricingRequest> = {}): PricingRequest => ({ actualDistanceKm: 10, durationWithTrafficMin: 30, pickupTimestamp: AFTERNOON, cargoWeightKg: 0, enforceLimits: false, ...o });

test('the default policy prices exactly as before', () => {
  const a = calculateWithPolicy('V_TATA_ACE', req());
  const b = calculateWithPolicy('V_TATA_ACE', req(), clone());
  assert.equal(a.customerTotal, b.customerTotal);
  assert.equal(a.platformFee.fee, b.platformFee.fee);
});

test('a vehicle override changes only that vehicle', () => {
  const p = clone();
  p.vehicles = { V_TATA_ACE: { baseFare: 300, slabs: [{ uptoKm: 20, ratePerKm: 25 }, { uptoKm: null as unknown as number, ratePerKm: 20 }] } };
  const ace = calculateWithPolicy('V_TATA_ACE', req(), p);
  assert.equal(ace.driverFare.baseFare, 300);
  assert.equal(effectiveRateCard('V_TATA_ACE', p).slabs[1].uptoKm, Infinity);
  assert.equal(calculateWithPolicy('V_AUTO_CNG', req(), p).customerTotal, calculateWithPolicy('V_AUTO_CNG', req()).customerTotal);
});

test('surges: switch off, change the night window, change multipliers', () => {
  const night = req({ pickupTimestamp: '2026-09-29T23:00:00+05:30' });
  assert.equal(calculateWithPolicy('V_TATA_ACE', night).driverFare.surge.applied[0].type, 'NIGHT');
  const off = clone(); off.surges.nightEnabled = false;
  assert.equal(calculateWithPolicy('V_TATA_ACE', night, off).driverFare.surge.applied.length, 0);
  const early = clone(); early.surges.nightFromHour = 14; early.surges.nightToHour = 16; early.surges.night = 1.5;
  const r = calculateWithPolicy('V_TATA_ACE', req(), early);
  assert.equal(r.driverFare.surge.effectiveMultiplier, 1.5);
  const capped = clone(); capped.surges.night = 1.9; capped.surges.peak = 1.9; capped.surges.peakHours = [[23, 24]];
  assert.equal(calculateWithPolicy('V_TATA_ACE', night, capped).driverFare.surge.effectiveMultiplier, 2, 'never above the cap');
});

test('a new platform cost item raises the platform fee (under the cap)', () => {
  const p = clone();
  p.platform.costs.push({ id: 'ai_kyc', name: 'AI document checks', unit: 'PER_ORDER', amount: 2, enabled: true });
  const before = calculateWithPolicy('V_14FT', req({ actualDistanceKm: 20 }));
  const after = calculateWithPolicy('V_14FT', req({ actualDistanceKm: 20 }), p);
  assert.equal(after.platformFee.costs.ai_kyc, 2);
  assert.ok(after.platformFee.fee > before.platformFee.fee);
  const off = clone(); off.platform.costs = off.platform.costs.map((c) => ({ ...c, enabled: false }));
  assert.ok(calculateWithPolicy('V_14FT', req({ actualDistanceKm: 20 }), off).platformFee.fee < before.platformFee.fee);
});

test('paid features: optional ones only when picked, automatic ones always; the split and GST are as set', () => {
  const p = clone();
  p.addOns = [
    { id: 'insurance', name: 'Goods insurance', enabled: true, mode: 'OPTIONAL', priceType: 'FLAT', amount: 49, driverShare: 0, gstRate: 0.18 },
    { id: 'fragile', name: 'Fragile handling', enabled: true, mode: 'AUTOMATIC', priceType: 'FLAT', amount: 30, perVehicle: { V_14FT: 80 }, vehicles: ['V_TATA_ACE', 'V_14FT'], driverShare: 1, gstRate: 0 }
  ];
  const plain = calculateWithPolicy('V_TATA_ACE', req());
  const auto = calculateWithPolicy('V_TATA_ACE', req(), p);
  assert.deepEqual(auto.addOns.map((x) => x.id), ['fragile']);
  assert.equal(auto.settlement.driverPayout - plain.settlement.driverPayout, 30, 'the driver gets all of fragile handling');
  const both = calculateWithPolicy('V_TATA_ACE', req({ addOnIds: ['insurance'] }), p);
  const ins = both.addOns.find((x) => x.id === 'insurance')!;
  assert.equal(ins.gst, 8.82);
  assert.equal(ins.platformShare, 49);
  assert.ok(Math.abs(both.customerTotal - (auto.customerTotal + 49 + 8.82)) <= 2);
  assert.equal(calculateWithPolicy('V_14FT', req(), p).addOns[0].price, 80, 'price per vehicle');
  assert.equal(calculateWithPolicy('V_AUTO_CNG', req(), p).addOns.length, 0, 'not offered on this vehicle');
});

test('taxes, waiting, far pickup and the quote window follow the policy', () => {
  const p = clone();
  p.tax.platformFeeGstRate = 0.12; p.tax.fareGstRate = 0.12;
  p.waiting.freeWaitPerStopMinutes = 5;
  p.farPickup.km = 6;
  p.quoteValidMinutes = 10;
  const r = calculateWithPolicy('V_TATA_ACE', req({ stopsCount: 2, transitWaypointsWaitMinutes: 10, nearestDriverKm: 5 }), p);
  assert.equal(r.taxes.platformFeeGst, Math.round(r.platformFee.fee * 12) / 100);
  assert.equal(r.driverFare.waitingFare, 0, '10 minutes at 2 stops is free at 5 per stop');
  assert.equal(r.driverFare.farPickupCharge, 0, 'within the far-pickup distance');
  assert.ok(Date.parse(r.quoteValidUntil) - Date.now() > 9 * 60 * 1000);
});
