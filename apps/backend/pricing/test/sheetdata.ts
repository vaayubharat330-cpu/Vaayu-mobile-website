import { ENGINES, VehicleCode, PLATFORM_COST_MODEL, TataAcePricingEngine } from '../src/pricing';
const AFT = '2026-09-29T14:30:00+05:30';
const porter: Record<VehicleCode, [number|null, number|null]> = { V_2W:[null,null], V_3W_ELECTRIC:[169,696], V_AUTO_CNG:[241,1066], V_TATA_ACE:[323,1298], V_PICKUP_8FT:[459,1354], V_PICKUP_9FT:[593,1631], V_14FT:[1469,3155], V_17FT:[3210,5369] };
const oldFare: Record<VehicleCode,[number,number]> = { V_2W:[80,576], V_3W_ELECTRIC:[148,688], V_AUTO_CNG:[208,968], V_TATA_ACE:[300,1237], V_PICKUP_8FT:[381,1321], V_PICKUP_9FT:[478,1593], V_14FT:[1347,2989], V_17FT:[2910,5019] };
const W: Record<VehicleCode, number> = { V_2W:5, V_3W_ELECTRIC:150, V_AUTO_CNG:250, V_TATA_ACE:450, V_PICKUP_8FT:800, V_PICKUP_9FT:1400, V_14FT:2800, V_17FT:4500 };
const rate: any[][] = [["Vehicle","Code","Max load (kg)","Base fare (₹)","Km in base","₹/km up to slab 1","Slab 1 ends (km)","₹/km slab 2","Slab 2 ends (km)","₹/km after","₹/min","Free loading (min)","Waiting ₹/min","1 helper (₹)","Stop waiting ₹/min (3 min free per stop)","Far pickup over 3 km","City trip max (km)","Outstation allowance per 12 h (₹)","Empty return ₹/km","Empty return free (km)","Platform fee cap (₹)"]];
for (const code of Object.keys(ENGINES) as VehicleCode[]) {
  const c = ENGINES[code].rateCard;
  rate.push([c.name, c.code, c.maxWeightKg, c.baseFare, c.includedKm, c.slabs[0].ratePerKm, c.slabs[0].uptoKm, c.slabs[1].ratePerKm, c.slabs[1].uptoKm, c.slabs[2].ratePerKm, c.perMinRate, c.freeLoadingMinutes, c.loadingWaitRatePerMin, c.maxHelpers ? c.singleHelperFee : "No helpers", c.transitWaitRatePerMin, c.farPickupSurcharge ? `+${c.farPickupSurcharge*100}%` : "-", c.maxTripKm, c.outstation?.driverAllowancePer12h ?? "City only", c.outstation?.emptyReturnRatePerKm ?? "-", c.outstation?.emptyReturnFreeKm ?? "-", c.platformFeeMaxRupees]);
}
const bench: any[][] = [["Vehicle","Trip","Driver fare (driver keeps)","Platform fee","GST 18% on fee","GST 5% on fare","Customer pays","Porter","Cheaper than Porter","Porter driver gets (84%)","Old Vaayu driver payout"]];
let row = 2;
for (const code of Object.keys(ENGINES) as VehicleCode[]) {
  [[5,12],[48,65]].forEach(([km,min],i) => {
    if (code==='V_2W' && km>35) return;
    const r = ENGINES[code].calculate({ actualDistanceKm: km, durationWithTrafficMin: min, pickupTimestamp: AFT, cargoWeightKg: W[code] });
    const p = porter[code][i]; const o = oldFare[code][i];
    bench.push([ENGINES[code].rateCard.name, `${km} km, ${min} min`, r.driverFare.total, r.platformFee.fee, r.taxes.platformFeeGst, r.taxes.fareGst, `=ROUND(C${row}+D${row}+E${row}+F${row},0)`, p ?? "-", p ? `=1-G${row}/H${row}` : "-", p ? `=ROUND(H${row}*0.84,0)` : "-", o - Math.round(o*0.07)]);
    row++;
  });
}
const base = { actualDistanceKm: 38, durationWithTrafficMin: 55, pickupTimestamp: AFT, cargoWeightKg: 500 } as const;
const cases: Array<[string, any]> = [
  ["Case 1: driver has no GST, customer pays cash to driver", { driverGstStatus:'UNREGISTERED', collectionMode:'CASH_TO_DRIVER' }],
  ["Case 2: driver has GST, customer pays cash to driver", { driverGstStatus:'GST_REGISTERED', collectionMode:'CASH_TO_DRIVER' }],
  ["Case 3: driver is GTA, customer pays cash to driver", { driverGstStatus:'GTA', collectionMode:'CASH_TO_DRIVER' }],
  ["Case 4: driver has no GST, Vaayu collects", { driverGstStatus:'UNREGISTERED', collectionMode:'VAAYU_COLLECTS' }],
  ["Case 5: driver is GTA, Vaayu collects (TCS)", { driverGstStatus:'GTA', collectionMode:'VAAYU_COLLECTS' }],
  ["Case 6a: GST business books, driver is GTA", { driverGstStatus:'GTA', customerType:'GST_REGISTERED_BUSINESS', collectionMode:'VAAYU_COLLECTS' }],
  ["Case 6b: GST business books, driver has GST (not GTA)", { driverGstStatus:'GST_REGISTERED', customerType:'GST_REGISTERED_BUSINESS', collectionMode:'VAAYU_COLLECTS' }],
  ["Case 6c: GST business books, driver has no GST", { driverGstStatus:'UNREGISTERED', customerType:'GST_REGISTERED_BUSINESS', collectionMode:'VAAYU_COLLECTS' }],
];
const label: Record<string,string> = { COLLECTED_BY_VAAYU:'On bill, Vaayu pays it', COLLECTED_FOR_DRIVER:'On bill, goes to driver', REVERSE_CHARGE:'Reverse charge (business pays)' };
const gst: any[][] = [["Case","5% GST on fare","Driver fare","Platform fee","GST 18% on fee","GST 5% on bill","Customer pays","5% business pays itself","TCS 0.5% (from driver)","Driver gets","Driver owes Vaayu (cash)","Vaayu pays government"]];
for (const [name, opt] of cases) {
  const r = TataAcePricingEngine.calculate({ ...base, ...opt });
  gst.push([name, label[r.taxes.fareGstTreatment], r.driverFare.total, r.platformFee.fee, r.taxes.platformFeeGst, r.taxes.fareGst, r.customerTotal, r.taxes.reverseChargeGst, r.settlement.tcs, r.settlement.driverPayout, r.settlement.driverOwesVaayu, r.settlement.vaayuPaysGovernment]);
}
const cm = PLATFORM_COST_MODEL;
const cost: any[][] = [["Cost per order","Amount","How it is counted"],
 ["Maps (booking)", cm.mapsPerOrder, "₹ per order: route, ETA and place search"],
 ["Maps (along the way)", cm.mapsPerKm, "₹ per km: ETA refreshes and re-routes"],
 ["Live tracking", cm.trackingPerMinute, "₹ per minute of trip and loading"],
 ["OTPs and notifications", cm.messagingPerOrder, "₹ per order"],
 ["Servers and storage", cm.hostingPerOrder, "₹ per order"],
 ["Support", "Per vehicle", "₹1 bike, ₹2 three-wheelers, ₹4 Ace, ₹5 / ₹6 pickups, ₹10 14ft, ₹14 17ft"],
 ["Payment gateway", cm.gatewayPercent, "Share of what is collected online; ₹0 for cash"],
 ["Vaayu margin", cm.marginPercent, "Share of the driver fare"],
 ["Minimum fee", cm.minimumFee, "₹ per order"],
 ["Cap", "7% of driver fare or the vehicle's ₹ cap", "Whichever is lower; the rest is absorbed by Vaayu"]];
console.log(JSON.stringify({ rate, bench, gst, cost }));
