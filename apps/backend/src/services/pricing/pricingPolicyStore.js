'use strict';
// The pricing policy that the admin panel edits: every number the fare, the surges, waiting, the platform fee,
// GST, paid features, cancellations and the other pricing rules use.
//
//   published   what every quote uses now (version, who published it, when, a note)
//   draft       what a super admin is working on; changes nothing until it is published
//   history     every published version, newest first, so any of them can be restored
//
// SPEC describes every field (label, help, unit, limits). The server checks a draft against it, and the admin
// panel draws its forms from it, so a new field is added in one place.
const vaayu = require('./vaayu');

const VEHICLES = Object.freeze([
  { code: 'V_2W', id: 'v_2w', name: 'Bike (2-wheeler)' },
  { code: 'V_3W_ELECTRIC', id: 'v_mini_3w', name: '3W Electric' },
  { code: 'V_AUTO_CNG', id: 'v_3w', name: 'Auto (CNG)' },
  { code: 'V_TATA_ACE', id: 'v_ace', name: 'Tata Ace 7ft' },
  { code: 'V_PICKUP_8FT', id: 'v_pickup_8ft', name: 'Pickup 8ft' },
  { code: 'V_PICKUP_9FT', id: 'v_pickup_9ft', name: 'Pickup 9ft' },
  { code: 'V_14FT', id: 'v_14ft', name: '14ft truck' },
  { code: 'V_17FT', id: 'v_17ft', name: '17ft truck' }
]);
const CODES = VEHICLES.map((v) => v.code);
const HISTORY_KEEP = 100;

// ---------------------------------------------------------------------------------------------
// Field descriptions. type: number | percent (stored 0.05, shown 5) | multiplier | bool | hour | hours (list of
// [from, to] windows) | text | select. Limits are in stored units.
// ---------------------------------------------------------------------------------------------
const n = (path, label, unit, min, max, help, step) => ({ path, label, type: 'number', unit, min, max, help, step });
const pct = (path, label, min, max, help) => ({ path, label, type: 'percent', unit: '%', min, max, help });
const mult = (path, label, min, max, help) => ({ path, label, type: 'multiplier', unit: 'x', min, max, help });
const bool = (path, label, help) => ({ path, label, type: 'bool', help });
const hour = (path, label, help) => ({ path, label, type: 'hour', min: 0, max: 23, help });

const SECTIONS = [
  { id: 'surges', title: 'Surges', help: 'Extra charges at busy times. The driver gets all of a surge. Together they never go above the cap.', fields: [
    bool('surges.nightEnabled', 'Night charge on'),
    mult('surges.night', 'Night multiplier', 1, 2, '1.25 = 25% more at night'),
    hour('surges.nightFromHour', 'Night starts at (hour, IST)'),
    hour('surges.nightToHour', 'Night ends at (hour, IST)', 'Can be the next morning, e.g. 22 to 6'),
    bool('surges.peakEnabled', 'Peak charge on'),
    mult('surges.peak', 'Peak multiplier', 1, 2),
    { path: 'surges.peakHours', label: 'Peak hours (IST)', type: 'hours', help: 'From and to, 24-hour clock. Add a window for each busy period.' },
    bool('surges.demandEnabled', 'Also peak when busy', 'More open orders than free drivers near the pickup counts as peak'),
    bool('surges.rainEnabled', 'Rain charge on', 'The rain multiplier is set per vehicle'),
    mult('surges.maxCombined', 'Highest total multiplier', 1, 2, 'The Motor Vehicle Aggregator Guidelines allow at most 2x')
  ] },
  { id: 'trip', title: 'Waiting, pickup and quotes', fields: [
    n('waiting.freeWaitPerStopMinutes', 'Free waiting at each stop', 'min', 0, 60),
    bool('farPickup.enabled', 'Far pickup charge on', 'Only on vehicles with a far-pickup % (Vehicles tab)'),
    n('farPickup.km', 'Far pickup starts beyond', 'km', 0.5, 30, null, 0.5),
    mult('fareEscalationCap', 'Final bill at most', 1, 5, 'Times the quoted fare'),
    n('quoteValidMinutes', 'Price held for', 'min', 1, 60),
    bool('operations.priceLockEnabled', 'Hold the price', 'Same customer and route see the same price until it runs out')
  ] },
  { id: 'tax', title: 'GST and TCS', help: 'Change only when the law changes.', fields: [
    pct('tax.fareGstRate', 'GST on transport', 0, 0.28),
    pct('tax.platformFeeGstRate', 'GST on the platform fee', 0, 0.28),
    pct('tax.tcsRate', 'TCS when Vaayu collects for a GST-registered driver', 0, 0.05)
  ] },
  { id: 'platform', title: 'Platform fee', help: "The platform fee is this order's running costs (the list below), plus support and the payment gateway, capped per vehicle. GST is added on top.", fields: [
    pct('platform.gatewayPercent', 'Payment gateway', 0, 0.05, 'On what is collected online; cash orders pay none'),
    n('platform.minimumFee', 'Platform fee at least', '₹', 0, 100)
  ] },
  { id: 'operations', title: 'Other rules', fields: [
    n('operations.businessRegistrationFee', 'Business registration fee (GST included)', '₹', 0, 10000, 'Added once, to the first business booking'),
    n('operations.demandAreaKm', 'Busy area around the pickup', 'km', 1, 20),
    n('operations.openOrderMaxAgeMin', 'Open orders counted if newer than', 'min', 5, 240),
    n('operations.rainMmPerHour', 'Rain counts from', 'mm/h', 0.1, 20, null, 0.1),
    n('operations.nearestDriverSearchKm', 'Look for the nearest driver within', 'km', 3, 50),
    n('operations.stopArriveRadiusM', 'Driver is at a stop within', 'm', 30, 1000)
  ] },
  { id: 'cancellation', title: 'Cancellations and waiting', help: 'Per vehicle (table below): the customer\'s cancellation fee, and the free wait at the pickup or drop before waiting is charged or a no-show can be marked.', fields: [
    n('cancellation.freeCancelAfterAcceptSec', 'Free to cancel after a driver accepts, for', 'sec', 0, 1800),
    n('cancellation.driverLateGraceMin', 'Driver counts as late after', 'min', 0, 60),
    pct('cancellation.driverShareOfFee', "Driver's share of a cancellation fee", 0, 1),
    pct('cancellation.driverPenaltyRate', 'Driver penalty (share of the fare)', 0, 0.5),
    n('cancellation.driverPenaltyMin', 'Driver penalty at least', '₹', 0, 1000),
    n('cancellation.driverPenaltyCap', 'Driver penalty at most', '₹', 0, 5000)
  ] }
];

// Per-vehicle rate card fields (paths inside policy.vehicles[CODE]).
const VEHICLE_FIELDS = [
  n('baseFare', 'Base fare', '₹', 0, 20000),
  n('includedKm', 'Km in the base fare', 'km', 0, 50, null, 0.5),
  { path: 'slabs', label: 'Rate per km', type: 'slabs', help: 'Each row: up to this km, this rate. Leave the last row\'s km empty for "and beyond".' },
  n('perMinRate', 'Per minute of travel', '₹', 0, 50, null, 0.05),
  n('freeLoadingMinutes', 'Free loading / unloading', 'min', 0, 240),
  n('loadingWaitRatePerMin', 'Loading wait after that, per minute', '₹', 0, 100, null, 0.5),
  n('transitWaitRatePerMin', 'Stop wait after the free minutes, per minute', '₹', 0, 100, null, 0.5),
  { path: 'maxHelpers', label: 'Helper allowed', type: 'select', options: [{ value: 0, label: 'No' }, { value: 1, label: 'Yes, 1 person' }] },
  n('singleHelperFee', 'Helper fee', '₹', 0, 5000),
  mult('rainSurge', 'Rain multiplier', 1, 2),
  { path: 'farPickupSurcharge', label: 'Far pickup extra', type: 'percent', unit: '%', min: 0, max: 0.5, nullable: true, help: 'Empty = never' },
  n('maxTripKm', 'Longest city trip', 'km', 1, 500),
  n('supportCostPerOrder', 'Support cost per order (in platform fee)', '₹', 0, 500, null, 0.5),
  pct('platformFeeMaxPercent', 'Platform fee at most (share of driver fare)', 0, 0.5),
  n('platformFeeMaxRupees', 'Platform fee at most', '₹', 0, 5000),
  { path: 'outstation', label: 'Outstation', type: 'outstation', help: 'Off = city trips only', fields: [
    n('driverAllowancePer12h', 'Driver allowance per 12 h', '₹', 0, 10000),
    n('emptyReturnFreeKm', 'Empty return free up to', 'km', 0, 1000),
    n('emptyReturnRatePerKm', 'Empty return per km after that', '₹', 0, 200, null, 0.5),
    n('maxOutstationKm', 'Longest outstation trip', 'km', 1, 3000)
  ] }
];

const COST_ITEM = { label: 'Running cost', fields: [
  { path: 'name', label: 'Name', type: 'text' },
  { path: 'unit', label: 'Counted', type: 'select', options: [
    { value: 'PER_ORDER', label: '₹ per order' }, { value: 'PER_KM', label: '₹ per km' },
    { value: 'PER_MINUTE', label: '₹ per minute' }, { value: 'PERCENT_OF_DRIVER_FARE', label: '% of driver fare' }] },
  { path: 'amount', label: 'Amount', type: 'amount', min: 0, max: 1000 },
  bool('enabled', 'On')
] };

const ADDON_ITEM = { label: 'Paid feature', fields: [
  { path: 'name', label: 'Name', type: 'text' },
  { path: 'description', label: 'What the customer is told', type: 'text', optional: true },
  { path: 'mode', label: 'How it is added', type: 'select', options: [{ value: 'OPTIONAL', label: 'Customer picks it' }, { value: 'AUTOMATIC', label: 'Always added' }] },
  { path: 'priceType', label: 'Price', type: 'select', options: [{ value: 'FLAT', label: '₹ per order' }, { value: 'PERCENT_OF_DRIVER_FARE', label: '% of driver fare' }] },
  { path: 'amount', label: 'Amount', type: 'amount', min: 0, max: 100000 },
  pct('driverShare', "Driver's share", 0, 1),
  pct('gstRate', 'GST on it', 0, 0.28),
  { path: 'vehicles', label: 'Vehicles', type: 'vehicles', help: 'None ticked = all' },
  { path: 'customerTypes', label: 'Offered to', type: 'select', multiple: true, options: [{ value: 'INDIVIDUAL', label: 'People' }, { value: 'GST_REGISTERED_BUSINESS', label: 'Businesses' }], help: 'None = everyone' },
  bool('outstationOnly', 'Outstation trips only'),
  bool('enabled', 'On')
] };

const CANCEL_VEHICLE_FIELDS = [
  n('baseRupees', 'Base fee', '₹', 0, 5000),
  n('perKm', 'Per km the driver already drove', '₹', 0, 500),
  n('capRupees', 'At most', '₹', 0, 10000),
  n('freeWaitMin', 'Free wait at pickup or drop', 'min', 0, 240),
  n('waitPerMin', 'Wait after that, per minute', '₹', 0, 100, null, 0.5),
  n('waitCapRupees', 'Waiting at most', '₹', 0, 10000)
];

// ---------------------------------------------------------------------------------------------
// Defaults: what the engines and order rules use with nothing published.
// ---------------------------------------------------------------------------------------------
const finite = (x) => (x === Infinity ? null : x);
function defaultVehicleCard(code) {
  const c = vaayu.ENGINES[code].rateCard;
  return {
    baseFare: c.baseFare, includedKm: c.includedKm,
    slabs: c.slabs.map((s) => ({ uptoKm: finite(s.uptoKm), ratePerKm: s.ratePerKm })),
    perMinRate: c.perMinRate, freeLoadingMinutes: c.freeLoadingMinutes, loadingWaitRatePerMin: c.loadingWaitRatePerMin,
    transitWaitRatePerMin: c.transitWaitRatePerMin, maxHelpers: c.maxHelpers, singleHelperFee: c.singleHelperFee,
    rainSurge: c.rainSurge, farPickupSurcharge: c.farPickupSurcharge, maxTripKm: c.maxTripKm,
    supportCostPerOrder: c.supportCostPerOrder, platformFeeMaxPercent: c.platformFeeMaxPercent, platformFeeMaxRupees: c.platformFeeMaxRupees,
    outstation: c.outstation ? { ...c.outstation } : null
  };
}

// Cancellation fee and waiting at the pickup / drop, per vehicle (as in orderPolicy).
const DEFAULT_CUSTOMER_CANCEL = {
  V_2W: { baseRupees: 10, perKm: 5, capRupees: 50, freeWaitMin: 5, waitPerMin: 1.5, waitCapRupees: 60 },
  V_3W_ELECTRIC: { baseRupees: 15, perKm: 7, capRupees: 75, freeWaitMin: 15, waitPerMin: 2, waitCapRupees: 150 },
  V_AUTO_CNG: { baseRupees: 15, perKm: 7, capRupees: 75, freeWaitMin: 15, waitPerMin: 2, waitCapRupees: 150 },
  V_TATA_ACE: { baseRupees: 25, perKm: 10, capRupees: 100, freeWaitMin: 20, waitPerMin: 2.5, waitCapRupees: 250 },
  V_PICKUP_8FT: { baseRupees: 30, perKm: 12, capRupees: 150, freeWaitMin: 25, waitPerMin: 3, waitCapRupees: 300 },
  V_PICKUP_9FT: { baseRupees: 30, perKm: 12, capRupees: 150, freeWaitMin: 25, waitPerMin: 3, waitCapRupees: 300 },
  V_14FT: { baseRupees: 50, perKm: 15, capRupees: 250, freeWaitMin: 40, waitPerMin: 4, waitCapRupees: 500 },
  V_17FT: { baseRupees: 60, perKm: 18, capRupees: 300, freeWaitMin: 45, waitPerMin: 4, waitCapRupees: 600 }
};

function defaultPolicy() {
  const d = JSON.parse(JSON.stringify(vaayu.DEFAULT_POLICY));
  d.vehicles = Object.fromEntries(CODES.map((c) => [c, defaultVehicleCard(c)]));
  d.operations = {
    businessRegistrationFee: 250, demandAreaKm: 5, openOrderMaxAgeMin: 30, rainMmPerHour: 0.5,
    nearestDriverSearchKm: 20, stopArriveRadiusM: 150, priceLockEnabled: true
  };
  d.cancellation = {
    freeCancelAfterAcceptSec: 180, driverLateGraceMin: 10, driverShareOfFee: 0.8,
    driverPenaltyRate: 0.10, driverPenaltyMin: 20, driverPenaltyCap: 100,
    customer: JSON.parse(JSON.stringify(DEFAULT_CUSTOMER_CANCEL))
  };
  delete d.version;
  return d;
}

// Fill in anything a stored policy lacks (a field added later) from the defaults.
function withDefaults(stored) {
  const base = defaultPolicy();
  if (!stored || typeof stored !== 'object') return base;
  const merge = (a, b) => {
    if (Array.isArray(a) || Array.isArray(b)) return b === undefined ? a : b;
    if (a && typeof a === 'object' && b && typeof b === 'object') {
      const out = { ...a };
      for (const k of Object.keys(b)) out[k] = merge(a[k], b[k]);
      return out;
    }
    return b === undefined ? a : b;
  };
  return merge(base, stored);
}

// ---------------------------------------------------------------------------------------------
// Checking a policy against SPEC
// ---------------------------------------------------------------------------------------------
const get = (o, path) => path.split('.').reduce((x, k) => (x == null ? undefined : x[k]), o);
const ID_RE = /^[a-z0-9_]{2,40}$/;

function checkField(errors, where, f, v) {
  const fail = (m) => errors.push({ path: where, message: `${f.label}: ${m}` });
  switch (f.type) {
    case 'bool': if (typeof v !== 'boolean') fail('must be on or off'); return;
    case 'text': if (f.optional && (v === undefined || v === null || v === '')) return;
      if (typeof v !== 'string' || !v.trim() || v.length > 120) fail('needs a name of up to 120 characters'); return;
    case 'select': {
      const ok = f.options.map((o) => o.value);
      if (f.multiple) { if (v !== undefined && (!Array.isArray(v) || v.some((x) => !ok.includes(x)))) fail('has an unknown choice'); return; }
      if (!ok.includes(v)) fail('choose one of the options'); return;
    }
    case 'hours':
      if (!Array.isArray(v) || v.length > 6 || v.some((w) => !Array.isArray(w) || w.length !== 2 || !Number.isInteger(w[0]) || !Number.isInteger(w[1]) || w[0] < 0 || w[1] > 24 || w[0] >= w[1])) fail('each window needs a start hour before its end hour (0 to 24), at most 6 windows');
      return;
    case 'slabs':
      if (!Array.isArray(v) || !v.length || v.length > 8) { fail('needs 1 to 8 rows'); return; }
      v.forEach((s, i) => {
        const last = i === v.length - 1;
        if (!(Number.isFinite(s.ratePerKm) && s.ratePerKm >= 0 && s.ratePerKm <= 500)) fail(`row ${i + 1} rate must be 0 to 500`);
        if (last) { if (!(s.uptoKm === null || s.uptoKm === undefined)) fail('the last row must have no km limit (and beyond)'); }
        else if (!(Number.isFinite(s.uptoKm) && s.uptoKm > 0 && (i === 0 || s.uptoKm > v[i - 1].uptoKm))) fail(`row ${i + 1} km must grow from row to row`);
      });
      return;
    case 'outstation':
      if (v === null) return;
      if (!v || typeof v !== 'object') { fail('is off or needs its values'); return; }
      for (const g of f.fields) checkField(errors, `${where}.${g.path}`, g, v[g.path]);
      return;
    case 'vehicles':
      if (v !== undefined && (!Array.isArray(v) || v.some((c) => !CODES.includes(c)))) fail('has an unknown vehicle'); return;
    default: {
      if (f.nullable && (v === null || v === undefined)) return;
      if (typeof v !== 'number' || !Number.isFinite(v)) { fail('must be a number'); return; }
      if (f.min !== undefined && v < f.min) fail(`must be at least ${f.type === 'percent' ? `${Math.round(f.min * 10000) / 100}%` : f.min}`);
      if (f.max !== undefined && v > f.max) fail(`must be at most ${f.type === 'percent' ? `${Math.round(f.max * 10000) / 100}%` : f.max}`);
    }
  }
}

function checkList(errors, where, list, spec, max) {
  if (!Array.isArray(list)) { errors.push({ path: where, message: `${spec.label}s: the list is missing` }); return; }
  if (list.length > max) errors.push({ path: where, message: `${spec.label}s: at most ${max}` });
  const seen = new Set();
  list.forEach((item, i) => {
    const w = `${where}.${i}`;
    if (!item || typeof item !== 'object') { errors.push({ path: w, message: `${spec.label} ${i + 1} is empty` }); return; }
    if (!ID_RE.test(item.id || '')) errors.push({ path: `${w}.id`, message: `${spec.label} ${i + 1}: its code must be 2-40 small letters, digits or _` });
    else if (seen.has(item.id)) errors.push({ path: `${w}.id`, message: `${spec.label} ${i + 1}: the code ${item.id} is used twice` });
    seen.add(item.id);
    for (const f of spec.fields) {
      let v = item[f.path];
      if (f.type === 'amount') {
        const pctUnit = item.unit === 'PERCENT_OF_DRIVER_FARE' || item.priceType === 'PERCENT_OF_DRIVER_FARE';
        checkField(errors, `${w}.amount`, { label: `${item.name || spec.label}: amount`, type: 'number', min: 0, max: pctUnit ? 1 : f.max }, v);
        for (const [code, pv] of Object.entries(item.perVehicle || {})) {
          if (!CODES.includes(code)) errors.push({ path: `${w}.perVehicle`, message: `${item.name}: unknown vehicle ${code}` });
          else checkField(errors, `${w}.perVehicle.${code}`, { label: `${item.name}: amount for ${code}`, type: 'number', min: 0, max: pctUnit ? 1 : f.max }, pv);
        }
        continue;
      }
      if (f.type === 'bool' && v === undefined && f.path === 'outstationOnly') v = false;
      checkField(errors, `${w}.${f.path}`, { ...f, label: `${item.name || `${spec.label} ${i + 1}`}: ${f.label}` }, v);
    }
  });
}

function validatePolicy(p) {
  const errors = [];
  if (!p || typeof p !== 'object') return [{ path: '', message: 'The policy is empty.' }];
  for (const s of SECTIONS) for (const f of s.fields) checkField(errors, f.path, f, get(p, f.path));
  if (p.surges && p.surges.nightFromHour === p.surges.nightToHour && p.surges.nightEnabled) errors.push({ path: 'surges.nightToHour', message: 'Night starts and ends at the same hour.' });
  for (const code of CODES) {
    const card = p.vehicles && p.vehicles[code];
    if (!card) { errors.push({ path: `vehicles.${code}`, message: `${code}: the rate card is missing` }); continue; }
    const vname = (VEHICLES.find((v) => v.code === code) || {}).name || code;
    for (const f of VEHICLE_FIELDS) checkField(errors, `vehicles.${code}.${f.path}`, { ...f, label: `${vname}: ${f.label}` }, card[f.path]);
    if (card.maxHelpers === 0 && card.singleHelperFee > 0) { /* allowed: fee kept for later */ }
    const cc = p.cancellation && p.cancellation.customer && p.cancellation.customer[code];
    if (!cc) errors.push({ path: `cancellation.customer.${code}`, message: `${vname}: the cancellation fee is missing` });
    else for (const f of CANCEL_VEHICLE_FIELDS) checkField(errors, `cancellation.customer.${code}.${f.path}`, { ...f, label: `${vname} cancellation: ${f.label}` }, cc[f.path]);
  }
  checkList(errors, 'platform.costs', p.platform && p.platform.costs, COST_ITEM, 40);
  checkList(errors, 'addOns', p.addOns, ADDON_ITEM, 40);
  if (p.cancellation && p.cancellation.driverPenaltyMin > p.cancellation.driverPenaltyCap) errors.push({ path: 'cancellation.driverPenaltyMin', message: 'Driver penalty: the least is more than the most.' });
  return errors;
}

// Only the known keys are kept, so nothing unexpected is stored.
function clean(p) {
  const out = withDefaults(p);
  const keep = ['surges', 'waiting', 'farPickup', 'fareEscalationCap', 'quoteValidMinutes', 'tax', 'platform', 'addOns', 'vehicles', 'operations', 'cancellation'];
  for (const k of Object.keys(out)) if (!keep.includes(k)) delete out[k];
  out.vehicles = Object.fromEntries(CODES.map((c) => [c, out.vehicles[c]]));
  out.cancellation.customer = Object.fromEntries(CODES.map((c) => [c, out.cancellation.customer[c]]));
  return JSON.parse(JSON.stringify(out));
}

// ---------------------------------------------------------------------------------------------
// Storage (the server's JSON store, key pricing_policy) and the published policy in memory.
// ---------------------------------------------------------------------------------------------
let cache = null; // { version, policy, engine }

function db() { return require('../../db/database'); }
function readState() {
  try { const s = db().getPricingPolicyState ? db().getPricingPolicyState() : null; return s && typeof s === 'object' ? s : {}; } catch (_) { return {}; }
}
function writeState(state) { db().savePricingPolicyState(state); cache = null; }

function toEngine(policy) {
  const e = JSON.parse(JSON.stringify(policy));
  delete e.operations; delete e.cancellation;
  for (const code of CODES) {
    const card = e.vehicles[code];
    if (card && Array.isArray(card.slabs)) card.slabs = card.slabs.map((s) => ({ uptoKm: s.uptoKm === null || s.uptoKm === undefined ? Infinity : s.uptoKm, ratePerKm: s.ratePerKm }));
  }
  return e;
}

function published() {
  if (cache) return cache;
  const st = readState();
  const pub = st.published && st.published.policy ? st.published : null;
  const policy = withDefaults(pub ? pub.policy : null);
  cache = { version: pub ? pub.version : 0, publishedAt: pub ? pub.publishedAt : null, publishedBy: pub ? pub.publishedBy : null, note: pub ? pub.note : 'Built-in defaults', policy, engine: toEngine(policy) };
  return cache;
}

const getPolicy = () => published().policy;
const getEnginePolicy = () => published().engine;
const getOperations = () => published().policy.operations;
const getCancellation = () => published().policy.cancellation;

function getState() {
  const st = readState();
  const pub = published();
  return {
    published: { version: pub.version, publishedAt: pub.publishedAt, publishedBy: pub.publishedBy, note: pub.note, policy: pub.policy },
    draft: st.draft ? { ...st.draft, policy: withDefaults(st.draft.policy) } : null,
    defaults: defaultPolicy(),
    history: (st.history || []).map(({ policy, ...meta }) => meta),
    spec: { sections: SECTIONS, vehicleFields: VEHICLE_FIELDS, costItem: COST_ITEM, addOnItem: ADDON_ITEM, cancelVehicleFields: CANCEL_VEHICLE_FIELDS, vehicles: VEHICLES }
  };
}

function saveDraft(policy, by) {
  const p = clean(policy);
  const errors = validatePolicy(p);
  const st = readState();
  st.draft = { policy: p, updatedAt: new Date().toISOString(), updatedBy: by || null, basedOnVersion: published().version };
  writeState(st);
  return { success: true, errors, draft: st.draft };
}

function discardDraft() {
  const st = readState();
  delete st.draft;
  writeState(st);
  return { success: true };
}

function publishPolicy(policy, by, note) {
  const p = clean(policy);
  const errors = validatePolicy(p);
  if (errors.length) return { success: false, errors };
  const st = readState();
  const version = Math.max(published().version, ...(st.history || []).map((h) => h.version || 0)) + 1;
  const entry = { version, policy: p, publishedAt: new Date().toISOString(), publishedBy: by || null, note: String(note || '').slice(0, 300) || null };
  st.published = entry;
  st.history = [entry, ...(st.history || [])].slice(0, HISTORY_KEEP);
  delete st.draft;
  writeState(st);
  try { require('../lruCacheService').fareCache.clear(); } catch (_) {}
  return { success: true, version };
}

function publishDraft(by, note) {
  const st = readState();
  if (!st.draft) return { success: false, errors: [{ path: '', message: 'There is no draft to publish.' }] };
  return publishPolicy(st.draft.policy, by, note);
}

function rollback(version, by) {
  const st = readState();
  if (Number(version) === 0) return publishPolicy(defaultPolicy(), by, 'Back to the built-in defaults');
  const h = (st.history || []).find((x) => x.version === Number(version));
  if (!h) return { success: false, errors: [{ path: '', message: `Version ${version} is not in the history.` }] };
  return publishPolicy(h.policy, by, `Restored version ${version}`);
}

function getVersion(version) {
  if (Number(version) === 0) return defaultPolicy();
  const h = (readState().history || []).find((x) => x.version === Number(version));
  return h ? withDefaults(h.policy) : null;
}

// ---------------------------------------------------------------------------------------------
// Preview: sample trips priced under the live policy and under a candidate.
// ---------------------------------------------------------------------------------------------
const SAMPLE_TRIPS = [
  { id: 'short_afternoon', label: '5 km, afternoon', distanceKm: 5, durationMin: 20, at: '14:30' },
  { id: 'city_evening_helper', label: '15 km, 6 PM rush, 1 helper', distanceKm: 15, durationMin: 45, at: '18:00', helperCount: 1 },
  { id: 'night_rain', label: '10 km, 11 PM, raining', distanceKm: 10, durationMin: 25, at: '23:00', isRaining: true },
  { id: 'outstation', label: '120 km outstation', distanceKm: 120, durationMin: 180, at: '10:30', isOutstation: true }
];

function previewRow(code, trip, enginePolicy) {
  const today = new Date().toISOString().slice(0, 10);
  const r = vaayu.calculateWithPolicy(code, {
    actualDistanceKm: trip.distanceKm, durationWithTrafficMin: trip.durationMin,
    pickupTimestamp: `${today}T${trip.at}:00+05:30`, cargoWeightKg: 0,
    helperCount: trip.helperCount || 0, isRaining: Boolean(trip.isRaining), isOutstation: Boolean(trip.isOutstation),
    stopsCount: trip.stopsCount || 0, nearestDriverKm: trip.nearestDriverKm, addOnIds: trip.addOnIds || [],
    enforceLimits: false
  }, enginePolicy);
  return { total: r.customerTotal, driverFare: r.driverFare.total, platformFee: r.platformFee.fee, gst: r.taxes.totalGstOnBill, addOns: r.addOnsTotal, driverPayout: r.settlement.driverPayout };
}

function preview(candidate, extraTrip) {
  const p = clean(candidate);
  const errors = validatePolicy(p);
  const trips = [...SAMPLE_TRIPS];
  if (extraTrip && Number(extraTrip.distanceKm) > 0) {
    trips.unshift({ id: 'custom', label: `${extraTrip.distanceKm} km, your trip`, distanceKm: Number(extraTrip.distanceKm), durationMin: Number(extraTrip.durationMin) || Math.round(Number(extraTrip.distanceKm) * 3), at: /^\d{2}:\d{2}$/.test(extraTrip.at || '') ? extraTrip.at : '14:30', helperCount: Number(extraTrip.helperCount) ? 1 : 0, isRaining: Boolean(extraTrip.isRaining), isOutstation: Boolean(extraTrip.isOutstation), stopsCount: Number(extraTrip.stopsCount) || 0, nearestDriverKm: extraTrip.nearestDriverKm !== undefined && extraTrip.nearestDriverKm !== '' ? Number(extraTrip.nearestDriverKm) : undefined, addOnIds: Array.isArray(extraTrip.addOnIds) ? extraTrip.addOnIds : [] });
  }
  if (errors.length) return { success: false, errors, trips };
  const live = getEnginePolicy();
  const cand = toEngine(p);
  const rows = [];
  for (const trip of trips) {
    for (const v of VEHICLES) {
      if (trip.isOutstation && !(cand.vehicles[v.code] && cand.vehicles[v.code].outstation) && !(live.vehicles[v.code] && live.vehicles[v.code].outstation)) continue;
      const now = previewRow(v.code, trip, live);
      const next = previewRow(v.code, trip, cand);
      rows.push({ trip: trip.id, tripLabel: trip.label, vehicle: v.code, vehicleName: v.name, now, next, change: Math.round((next.total - now.total) * 100) / 100 });
    }
  }
  return { success: true, errors: [], trips: trips.map((t) => ({ id: t.id, label: t.label })), rows };
}

// Changes between two policies, in words, for the history and the publish screen.
function diff(a, b, prefix = '') {
  const out = [];
  const keys = new Set([...Object.keys(a || {}), ...Object.keys(b || {})]);
  for (const k of keys) {
    const p = prefix ? `${prefix}.${k}` : k;
    const x = a ? a[k] : undefined; const y = b ? b[k] : undefined;
    if (x && y && typeof x === 'object' && typeof y === 'object' && !Array.isArray(x) && !Array.isArray(y)) out.push(...diff(x, y, p));
    else if (JSON.stringify(x) !== JSON.stringify(y)) out.push({ path: p, from: x === undefined ? null : x, to: y === undefined ? null : y });
  }
  return out;
}

function _resetForTests() { cache = null; }

module.exports = {
  VEHICLES, SECTIONS, VEHICLE_FIELDS, COST_ITEM, ADDON_ITEM, SAMPLE_TRIPS,
  defaultPolicy, withDefaults, validatePolicy, clean, toEngine,
  getPolicy, getEnginePolicy, getOperations, getCancellation, getState, getVersion,
  saveDraft, discardDraft, publishPolicy, publishDraft, rollback, preview, diff, _resetForTests
};
