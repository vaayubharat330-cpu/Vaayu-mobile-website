'use strict';
// Business side rules that need no database: when a Business's own vehicle may take a Vaayu order, and the
// GST files for a month. Kept separate so the rules can be tested alone and changed in one place.
const { splitTripPaise } = require('./pricing/basicFareSplit');

const CLASH_BUFFER_MIN = 30;       // a vehicle must be free this long after the order's expected end
const GO_BASE_WITHIN_MIN = 180;    // look this far ahead for the owner's next planned job
const FAR_FROM_BASE_KM = 5;

function km(aLat, aLng, bLat, bLng) {
  const r = (x) => (x * Math.PI) / 180;
  const dLat = r(bLat - aLat), dLng = r(bLng - aLng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(r(aLat)) * Math.cos(r(bLat)) * Math.sin(dLng / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(h));
}

// vehicle: { status, keepForOwnUse, baseLat, baseLng }
// schedules: [{ start, end, label, lat, lng }] the owner's own planned jobs for this vehicle
// ask: { now, start, end, lat, lng }  (lat/lng = where the vehicle is now, if known)
function checkVehicleAvailability(vehicle, schedules = [], ask = {}) {
  const now = new Date(ask.now || Date.now()).getTime();
  const start = new Date(ask.start || now).getTime();
  const end = new Date(ask.end || start + 60 * 60000).getTime() + CLASH_BUFFER_MIN * 60000;
  if (!vehicle || vehicle.status !== 'ACTIVE') return { available: false, reason: 'NOT_APPROVED', message: 'This vehicle has not been approved yet.' };
  if (vehicle.keepForOwnUse) return { available: false, reason: 'KEPT_FOR_OWN_USE', message: 'The owner is keeping this vehicle for their own work.' };
  const own = (schedules || []).map((s) => ({ ...s, s0: new Date(s.start).getTime(), s1: new Date(s.end).getTime() })).filter((s) => Number.isFinite(s.s0) && Number.isFinite(s.s1) && s.s1 > now);
  const clash = own.find((s) => s.s0 < end && s.s1 > start);
  if (clash) return { available: false, reason: 'SCHEDULE_CLASH', message: 'The owner has planned work for this vehicle at that time.', clashWith: { start: clash.start, end: clash.end, label: clash.label || null } };
  // Not clashing: if the next planned job is soon and the vehicle is far from where it starts, tell the driver to head there.
  const next = own.filter((s) => s.s0 >= now).sort((a, b) => a.s0 - b.s0)[0];
  let goToBase = null;
  if (next && next.s0 - now <= GO_BASE_WITHIN_MIN * 60000) {
    const tLat = Number.isFinite(Number(next.lat)) ? Number(next.lat) : Number(vehicle.baseLat);
    const tLng = Number.isFinite(Number(next.lng)) ? Number(next.lng) : Number(vehicle.baseLng);
    if ([ask.lat, ask.lng, tLat, tLng].every((v) => Number.isFinite(Number(v)))) {
      const d = km(Number(ask.lat), Number(ask.lng), tLat, tLng);
      if (d > FAR_FROM_BASE_KM) goToBase = { distanceKm: Math.round(d * 10) / 10, by: next.start, label: next.label || null };
    }
  }
  return { available: true, reason: 'FREE', goToBase };
}

function monthOf(t) { return String(t.createdAt || '').slice(0, 7); }
const money = (paise) => Math.round(paise) / 100;

// One row per delivered/completed order of the month. GST here is what is inside the Vaayu fare, taken from the
// priced breakdown; rates are set in the admin pricing policy, so a change there changes these files.
// ITC (input tax credit) can be claimed on the GST shown only by a business that has a GSTIN.
function buildGstRows(trips, merchant, month) {
  const rows = [];
  (trips || []).forEach((t) => {
    if (month && monthOf(t) !== month) return;
    const st = String(t.status || '').toUpperCase();
    if (st !== 'DELIVERED' && st !== 'COMPLETED') return;
    const sp = splitTripPaise(t);
    const gstPaise = sp.gstPaise;
    rows.push({
      invoiceNo: `VBI-${String(t.id).replace(/[^A-Za-z0-9]/g, '').slice(-10).toUpperCase()}`,
      date: String(t.createdAt || '').slice(0, 10),
      orderId: t.id,
      businessOrderId: t.businessOrderId || '',
      pickup: t.pickupAddress || '', drop: t.dropAddress || '',
      buyerGstin: (merchant && merchant.gstin) || '',
      taxableValue: money(sp.farePaise - gstPaise),
      gst: money(gstPaise),
      total: money(sp.farePaise)
    });
  });
  return rows;
}

function summariseGst(rows, merchant, month) {
  const taxable = rows.reduce((s, r) => s + r.taxableValue, 0);
  const gst = rows.reduce((s, r) => s + r.gst, 0);
  const total = rows.reduce((s, r) => s + r.total, 0);
  const r2 = (n) => Math.round(n * 100) / 100;
  return {
    month: month || null,
    orders: rows.length,
    taxableValue: r2(taxable), gst: r2(gst), total: r2(total),
    itcEligible: !!(merchant && merchant.gstin),
    itcAmount: merchant && merchant.gstin ? r2(gst) : 0,
    note: merchant && merchant.gstin ? 'GST shown can be claimed as input tax credit, after your accountant checks it.' : 'Add your GSTIN to your business details to claim input tax credit.'
  };
}

function gstCsv(rows) {
  const cell = (v) => { const s = String(v ?? ''); return /[",\n]/.test(s) || /^[=+\-@]/.test(s) ? `"${(/^[=+\-@]/.test(s) ? "'" + s : s).replace(/"/g, '""')}"` : s; };
  const head = ['Invoice no', 'Date', 'Order', 'Your order ref', 'Pickup', 'Drop', 'Buyer GSTIN', 'Taxable value', 'GST', 'Total'];
  return [head.join(',')].concat(rows.map((r) => [r.invoiceNo, r.date, r.orderId, r.businessOrderId, r.pickup, r.drop, r.buyerGstin, r.taxableValue.toFixed(2), r.gst.toFixed(2), r.total.toFixed(2)].map(cell).join(','))).join('\n');
}

module.exports = { checkVehicleAvailability, buildGstRows, summariseGst, gstCsv, CLASH_BUFFER_MIN };
