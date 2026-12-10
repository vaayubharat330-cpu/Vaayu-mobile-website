'use strict';
// Fare preview for the admin portal: try a trip and see every charge line for every vehicle,
// with the platform commission, GST on it, and what the driver nets. Nothing is booked or stored.
// Access: the dispatcher's /api/admin/ default (ADMIN and SUPER_ADMIN only).

const { calculateFareEstimates } = require('../services/fareService');
const { computeVehicleFare, DEFAULT_FARE_RULES } = require('../services/pricing/fareRules');
const { splitTripPaise } = require('../services/pricing/basicFareSplit');
const { DEFAULT_COMMISSION_CONFIG } = require('../services/ledger/paymentStateMachine');
const { clampSurge } = require('../services/orderPolicy');

function num(v) { const n = Number(v); return Number.isFinite(n) ? n : NaN; }

function createAdminFareRoutes({ db, parseJsonBody, isLatitude, isLongitude }) {
  function send(res, status, body) {
    res.writeHead(status, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(body));
  }

  return async function handleAdminFareRoute(req, res, { pathname }) {
    if (pathname !== '/api/admin/fare/preview' || req.method !== 'POST') return false;

    let body = '';
    req.on('data', (chunk) => { body += chunk; });
    req.on('end', async () => {
      const data = parseJsonBody(res, body);
      if (!data) return;
      try {
        const helperCount = Math.max(0, Math.min(1, parseInt(data.helperCount || 0, 10) || 0));
        const extraDrops = Math.max(0, Math.min(20, parseInt(data.extraDrops || 0, 10) || 0));
        const waitingMinutes = Math.max(0, Math.min(600, parseInt(data.waitingMinutes || 0, 10) || 0));

        const manual = data.distanceKm !== undefined && data.distanceKm !== '' && data.durationMin !== undefined && data.durationMin !== '';
        let estimates;
        let trip;

        if (manual) {
          const distanceKm = num(data.distanceKm);
          const durationMin = num(data.durationMin);
          if (!(distanceKm >= 0 && distanceKm <= 2000) || !(durationMin >= 0 && durationMin <= 5000)) {
            return send(res, 400, { success: false, error: 'Distance must be 0 to 2000 km and time 0 to 5000 minutes.' });
          }
          const settings = db.getSystemSettings ? db.getSystemSettings() : {};
          const surgeMultiplier = clampSurge(data.surgeMultiplier !== undefined && data.surgeMultiplier !== '' ? num(data.surgeMultiplier) : settings.surgeMultiplier);
          const isOutstation = Boolean(data.isOutstation);
          const tollFee = Math.max(0, num(data.tollFee) || 0);
          estimates = db.getVehicles().map((v) => {
            const fare = computeVehicleFare(v, { distanceKm, durationMin }, { helperCount, stopsCount: extraDrops, waitingMinutes, isOutstation, surgeMultiplier });
            return { vehicleId: v.id, vehicleName: v.name, serviceable: true, totalFare: fare.totalFare, fareBreakdown: { ...fare, surgeMultiplier } };
          });
          trip = { mode: 'MANUAL', distanceKm, durationMin, isOutstation, surgeMultiplier };
        } else {
          const { pickupLat, pickupLng, dropLat, dropLng } = data;
          const okLat = (x) => (isLatitude ? isLatitude(x) : Math.abs(num(x)) <= 90);
          const okLng = (x) => (isLongitude ? isLongitude(x) : Math.abs(num(x)) <= 180);
          if (![pickupLat, dropLat].every((x) => Number.isFinite(num(x)) && okLat(num(x))) || ![pickupLng, dropLng].every((x) => Number.isFinite(num(x)) && okLng(num(x)))) {
            return send(res, 400, { success: false, error: 'Give pickup and drop coordinates, or a distance and time to price directly.' });
          }
          const r = await calculateFareEstimates(num(pickupLat), num(pickupLng), num(dropLat), num(dropLng), helperCount, extraDrops, false, [], waitingMinutes, undefined, false, { noLock: true });
          estimates = r.estimates;
          trip = { mode: 'ROUTE', distanceKm: r.distanceKm, durationMin: r.durationMin, isOutstation: r.isOutstation, routeProvider: r.routeProvider, routeQuality: r.routeQuality, pricingZone: r.pricingZone ? r.pricingZone.id || r.pricingZone.name || true : null };
        }

        const rows = estimates.map((e) => {
          const split = splitTripPaise({ totalFare: e.totalFare, fareBreakdown: e.fareBreakdown });
          return {
            vehicleId: e.vehicleId,
            vehicleName: e.vehicleName,
            serviceable: e.serviceable !== false,
            unavailableReason: e.unavailableReason || null,
            totalFare: e.totalFare,
            breakdown: e.fareBreakdown,
            // Keys kept for the admin screen: the platform fee (with rounding), all GST on the bill, the driver's share.
            commission: split.commissionPaise / 100,
            gstOnCommission: split.gstPaise / 100,
            driverNet: split.driverNetPaise / 100
          };
        });

        return send(res, 200, {
          success: true,
          trip,
          options: { helperCount, extraDrops, waitingMinutes },
          rows,
          rules: DEFAULT_FARE_RULES,
          // Kept for older screens; orders priced by the Vaayu engines are split by their own breakdown instead.
          commissionPolicy: { commissionPercent: DEFAULT_COMMISSION_CONFIG.commissionBps / 100, gstOnCommissionPercent: DEFAULT_COMMISSION_CONFIG.gstBps / 100 }
        });
      } catch (err) {
        return send(res, 500, { success: false, error: 'Could not work out the fare preview.' });
      }
    });
    return true;
  };
}

module.exports = { createAdminFareRoutes };
