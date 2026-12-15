// Merchant (B2B) registration, batch booking, CSV import, schedules, orders, savings, export, and SLA routes. Branch
// logic is moved from server_production.js. Registration no longer fabricates a merchant when the store is missing: it
// refuses with FEATURE_UNAVAILABLE. Access to /api/merchant/* is checked by the dispatcher before these run.
// Each matched route answers and returns true at once, so the router stops here.
const { csvCell, isLatitude, isLongitude } = require('./helpers');
const { idempotencyService } = require('../services/idempotencyService');
const { otpService } = require('../services/otpService');
const { metricsService } = require('../services/metricsService');
const fleetGst = require('../services/businessFleetGst');

function createMerchantBatchRoutes({ db, authService, fareQuoteProvider, dispatchService, slaService, parseJsonBody, validateFields }) {
  return async function handleMerchantBatchRoute(req, res, { pathname, parsedUrl }) {
    if (pathname === '/api/merchant/register' && req.method === 'POST') {
      let body = '';
      req.on('data', chunk => { body += chunk; });
      req.on('end', () => {
        const data = parseJsonBody(res, body);
        if (!data) return;
        const tokenPhone = String(req.user.phone || '').replace(/\D/g, '').slice(-10);
        const inputPhone = String(data.phone || '').replace(/\D/g, '').slice(-10);
        if (req.user.role === 'CUSTOMER' && (!tokenPhone || tokenPhone !== inputPhone)) {
          res.writeHead(403, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({ success: false, error: 'Business registration phone must match the verified account.' }));
        }
        if (!db.createMerchant) {
          res.writeHead(503, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({ success: false, error: { code: 'FEATURE_UNAVAILABLE', message: 'Merchant registration is not available on this server.' } }));
        }
        const merchant = db.createMerchant({ ...data, phone: req.user.role === 'CUSTOMER' ? req.user.phone : data.phone });
        const merchantUser = { id: merchant.id, phone: merchant.phone, name: merchant.contactName || merchant.businessName, role: 'MERCHANT' };
        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ success: true, merchant, token: authService.generateToken(merchantUser) }));
      });
      return true;
    }

    if (pathname === '/api/merchant/batch-booking' && req.method === 'POST') {
      let body = '';
      req.on('data', chunk => { body += chunk; });
      req.on('end', async () => {
        const data = parseJsonBody(res, body);
        if (!data) return;

        // Batch booking is a financial/dispatch command: callers may retry after a network
        // timeout, so accept the same idempotency contract as customer trip creation.
        const rawKey = data.idempotencyKey || (req.headers ? req.headers['x-idempotency-key'] : null);
        // Scope the key to the calling merchant and bind it to the payload, as customer booking does.
        const scopeId = req.authorizedMerchantId || (req.user && req.user.id) || 'anonymous';
        const effKey = rawKey ? `merchant:batch:${scopeId}:${rawKey}` : null;
        const { idempotencyKey: _ignoredKey, ...fingerprintSource } = data;
        const batchFingerprint = rawKey ? require('crypto').createHash('sha256').update(JSON.stringify(fingerprintSource)).digest('hex') : null;
        if (effKey) {
          const existing = await idempotencyService.findExistingResponse(effKey, { fingerprint: batchFingerprint });
          if (existing.found) {
            res.writeHead(existing.statusCode, { 'Content-Type': 'application/json' });
            return res.end(typeof existing.body === 'string' ? existing.body : JSON.stringify(existing.body));
          }
        } else {
          metricsService.increment('merchant_batch_booking_without_idempotency_key_total');
        }

        const hasCoordinates = b => [b.pickupLat, b.dropLat].every(v => typeof v === 'number' && isLatitude(v)) && [b.pickupLng, b.dropLng].every(v => typeof v === 'number' && isLongitude(v));
        if (!Array.isArray(data.bookings) || data.bookings.length === 0 || !data.bookings.every(hasCoordinates)) {
          if (effKey) await idempotencyService.abortResponse(effKey);
          res.writeHead(400, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({ success: false, error: 'Every booking needs pickup and drop coordinates. Geocode each address before booking.' }));
        }
        let resData;
        try {
          const bookings = await Promise.all((data.bookings || []).map(async booking => {
            const pickupLat = Number(booking.pickupLat);
            const pickupLng = Number(booking.pickupLng);
            const dropLat = Number(booking.dropLat);
            const dropLng = Number(booking.dropLng);
            const helperCount = Math.max(0, Math.min(1, parseInt(booking.helperCount || 0, 10) || 0));
            const quote = await fareQuoteProvider.getFareQuote(pickupLat, pickupLng, dropLat, dropLng, { vehicleId: booking.vehicleId || 'v_ace', helperCount, customerKey: scopeId, addOnIds: Array.isArray(booking.addOnIds) ? booking.addOnIds : [] });
            if (!quote.success || !quote.selectedEstimate || quote.selectedEstimate.vehicleId !== (booking.vehicleId || 'v_ace')) {
              throw new Error(quote.error || `A current fare quote is unavailable for ${booking.vehicleName || booking.vehicleId || 'the selected vehicle'}.`);
            }
            return {
              ...booking,
              pickupLat, pickupLng, dropLat, dropLng,
              helperCount,
              fare: quote.selectedEstimate.totalFare,
              fareBreakdown: quote.selectedEstimate.fareBreakdown,
              distanceKm: quote.distanceKm,
              durationMin: quote.durationMin,
              businessOrderId: booking.businessOrderId || data.businessOrderId,
              poReference: booking.poReference || data.poReference,
              requiredSlaTime: booking.requiredSlaTime || data.requiredSlaTime
            };
          }));
          resData = db.createBatchBookings ? db.createBatchBookings(req.authorizedMerchantId || data.merchant_id || data.merchantId, bookings) : { success: false, error: 'Batch booking service is unavailable.' };
        } catch (error) {
          resData = { success: false, error: error.message || 'Batch booking could not be created.' };
        }
        if (resData.success) {
          // Each receiver gets their own delivery OTP on their phone (OTP console until SMS is live).
          for (const trip of resData.trips || []) {
            if (!trip.receiverPhone || !trip.deliveryOtp) continue;
            try { otpService.recordDeliveryOtp(trip.receiverPhone, trip.deliveryOtp, trip.id, 'TRIP_DELIVERY'); } catch (_) {}
          }
          resData.dispatch = await Promise.all((resData.trips || []).map(async trip => {
            try { return await dispatchService.findAndOfferDriver(trip.id); }
            catch (error) { return { success: false, orderId: trip.id, error: error.message || 'Dispatch could not start.' }; }
          }));
        } else if (effKey) {
          await idempotencyService.abortResponse(effKey);
        }

        const responsePayload = resData;
        if (resData.success && effKey) {
          await idempotencyService.saveResponse(effKey, resData.trips?.[0]?.id || null, 200, responsePayload, { fingerprint: batchFingerprint });
        }

        res.writeHead(resData.success ? 200 : 400, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify(responsePayload));
      });
      return true;
    }

    if (pathname === '/api/merchant/parse-csv' && req.method === 'POST') {
      let body = '';
      req.on('data', chunk => { body += chunk; });
      req.on('end', () => {
        const data = parseJsonBody(res, body);
        if (!data) return;
        const csvContent = data.csvContent || data.rows || body;
        if (!validateFields(res, [
          [typeof csvContent === 'string' && csvContent.length <= 200000, 'csvContent must be text up to 200 KB'],
        ])) return;
        const resData = db.parseCsvOrders ? db.parseCsvOrders(csvContent) : { success: false, error: { code: 'FEATURE_UNAVAILABLE', message: 'CSV import is not available on this server.' } };
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(resData));
      });
      return true;
    }

    if (pathname === '/api/merchant/schedules' && req.method === 'GET') {
      const merchantId = req.authorizedMerchantId || parsedUrl.query.merchant_id || parsedUrl.query.merchantId;
      const schedules = db.getMerchantSchedules ? db.getMerchantSchedules(merchantId) : [];
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ success: true, schedules }));
      return true;
    }

    if (pathname === '/api/merchant/schedules' && req.method === 'POST') {
      let body = '';
      req.on('data', chunk => { body += chunk; });
      req.on('end', () => {
        const data = parseJsonBody(res, body);
        if (!data) return;
        const resData = db.createSchedule ? db.createSchedule(req.authorizedMerchantId || data.merchant_id || data.merchantId, data) : { success: false, error: { code: 'FEATURE_UNAVAILABLE', message: 'This feature is not available on this server.' } };
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(resData));
      });
      return true;
    }

    if (pathname === '/api/merchant/schedules/cancel' && req.method === 'POST') {
      let body = '';
      req.on('data', chunk => { body += chunk; });
      req.on('end', () => {
        const data = parseJsonBody(res, body);
        if (!data) return;
        if (!validateFields(res, [
          [typeof (data.schedule_id || data.scheduleId) === 'string' && (data.schedule_id || data.scheduleId).length >= 1 && (data.schedule_id || data.scheduleId).length <= 128, 'schedule_id is required, up to 128 characters'],
        ])) return;
        const resData = db.cancelSchedule ? db.cancelSchedule(req.authorizedMerchantId || data.merchant_id || data.merchantId, data.schedule_id || data.scheduleId) : { success: false, error: { code: 'FEATURE_UNAVAILABLE', message: 'This feature is not available on this server.' } };
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(resData));
      });
      return true;
    }

    if (pathname === '/api/merchant/orders' && req.method === 'GET') {
      const merchantId = req.authorizedMerchantId || parsedUrl.query.merchant_id || parsedUrl.query.merchantId;
      const month = parsedUrl.query.month || null;
      const resData = db.getMerchantOrders ? db.getMerchantOrders(merchantId, month) : { count: 0, orders: [] };
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ success: true, ...resData }));
      return true;
    }

    if (pathname === '/api/merchant/wallet' && req.method === 'GET') {
      const merchantId = req.authorizedMerchantId || parsedUrl.query.merchant_id || parsedUrl.query.merchantId;
      const wallet = db.getMerchantWallet ? db.getMerchantWallet(merchantId, parsedUrl.query.limit) : null;
      if (!wallet) { res.writeHead(404, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ success: false, error: 'Business not found.' })); return true; }
      const gw = String(process.env.WALLET_GATEWAY || 'SIMULATED').toUpperCase();
      const simulated = gw === 'SIMULATED' && (process.env.NODE_ENV !== 'production' || process.env.ALLOW_SIMULATED_WALLET_IN_PRODUCTION === 'true');
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ success: true, ...wallet, topUpAvailable: simulated, limits: { topUpMin: 100, topUpMax: 100000 } }));
      return true;
    }

    if (pathname === '/api/merchant/wallet/top-up' && req.method === 'POST') {
      let body = '';
      req.on('data', chunk => { body += chunk; });
      req.on('end', () => {
        const data = parseJsonBody(res, body);
        if (!data) return;
        const send = (code, obj) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(obj)); };
        const gw = String(process.env.WALLET_GATEWAY || 'SIMULATED').toUpperCase();
        const simulated = gw === 'SIMULATED' && (process.env.NODE_ENV !== 'production' || process.env.ALLOW_SIMULATED_WALLET_IN_PRODUCTION === 'true');
        if (!simulated) return send(503, { success: false, error: 'Adding money is not available on this server yet.' });
        const merchantId = req.authorizedMerchantId || data.merchantId;
        const key = String(data.idempotencyKey || '');
        if (!/^[\w:.-]{8,128}$/.test(key)) return send(400, { success: false, error: 'idempotencyKey (8-128 characters) is required.' });
        const amount = Math.round(Number(data.amount) * 100) / 100;
        if (!Number.isFinite(amount) || amount < 100 || amount > 100000) return send(400, { success: false, error: 'Add between ₹100 and ₹1,00,000 at a time.' });
        const r = db.creditMerchantWallet(merchantId, amount, { type: 'TOP_UP', referenceId: `TOPUP:${merchantId}:${key}` });
        if (!r.success) return send(404, r);
        return send(200, { success: true, balance: r.balance, replay: !!r.replay, gateway: 'SIMULATED' });
      });
      return true;
    }

    // ---- Own vehicles ----
    const sendJ = (code, obj) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(obj)); return true; };
    const readBody = (cb) => { let b = ''; req.on('data', c => { b += c; }); req.on('end', () => { const d = parseJsonBody(res, b); if (d) cb(d); }); return true; };
    const ownMerchantId = () => req.authorizedMerchantId || parsedUrl.query.merchant_id || parsedUrl.query.merchantId;

    if (pathname === '/api/merchant/vehicles' && req.method === 'GET') {
      return sendJ(200, { success: true, vehicles: db.listMerchantVehicles(ownMerchantId()) });
    }
    if (pathname === '/api/merchant/vehicles' && req.method === 'POST') {
      return readBody((d) => { const r = db.createMerchantVehicle(req.authorizedMerchantId || d.merchantId, d); sendJ(r.success ? 200 : 400, r); });
    }
    if (pathname === '/api/merchant/vehicles/own-use' && req.method === 'POST') {
      return readBody((d) => { const r = db.setMerchantVehicleOwnUse(req.authorizedMerchantId || d.merchantId, d.vehicleId, d.keepForOwnUse); sendJ(r.success ? 200 : 404, r); });
    }
    if (pathname === '/api/merchant/vehicles/schedule' && req.method === 'POST') {
      return readBody((d) => { const r = db.addMerchantVehicleSchedule(req.authorizedMerchantId || d.merchantId, d.vehicleId, d); sendJ(r.success ? 200 : 400, r); });
    }
    if (pathname === '/api/merchant/vehicles/schedule/remove' && req.method === 'POST') {
      return readBody((d) => { const r = db.removeMerchantVehicleSchedule(req.authorizedMerchantId || d.merchantId, d.scheduleId); sendJ(r.success ? 200 : 404, r); });
    }
    if (pathname === '/api/merchant/vehicles/check' && req.method === 'GET') {
      const q = parsedUrl.query;
      const v = db.getMerchantVehicle(q.vehicleId);
      if (!v || v.merchantId !== ownMerchantId()) return sendJ(404, { success: false, error: 'Vehicle not found.' });
      return sendJ(200, { success: true, ...fleetGst.checkVehicleAvailability(v, v.schedules, { start: q.start, end: q.end, lat: q.lat, lng: q.lng }) });
    }
    if (pathname === '/api/admin/merchant-vehicles' && req.method === 'GET') {
      const names = new Map((db.getMerchants() || []).map(m => [m.id, m.businessName]));
      const rows = (db.listAllMerchantVehicles ? db.listAllMerchantVehicles() : []).map(v => ({ ...v, businessName: names.get(v.merchantId) || null }));
      return sendJ(200, { success: true, vehicles: rows });
    }
    if (pathname === '/api/admin/merchant-vehicles/review' && req.method === 'POST') {
      return readBody((d) => { const r = db.reviewMerchantVehicle(d.vehicleId, d.decision, req.user && req.user.id); sendJ(r.success ? 200 : 400, r); });
    }

    // ---- GST files ----
    if (pathname === '/api/merchant/gst/summary' && req.method === 'GET') {
      const id = ownMerchantId(); const month = parsedUrl.query.month || new Date().toISOString().slice(0, 7);
      const merchant = (db.getMerchants() || []).find(m => m.id === id);
      if (!merchant) return sendJ(404, { success: false, error: 'Business not found.' });
      const rows = fleetGst.buildGstRows(db.getMerchantTrips(id), merchant, month);
      return sendJ(200, { success: true, summary: fleetGst.summariseGst(rows, merchant, month), invoices: rows });
    }
    if (pathname === '/api/merchant/gst/export' && req.method === 'GET') {
      const id = ownMerchantId(); const month = parsedUrl.query.month || new Date().toISOString().slice(0, 7);
      const merchant = (db.getMerchants() || []).find(m => m.id === id);
      if (!merchant) return sendJ(404, { success: false, error: 'Business not found.' });
      const csv = fleetGst.gstCsv(fleetGst.buildGstRows(db.getMerchantTrips(id), merchant, month));
      res.writeHead(200, { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="vaayu-gst-${String(month).replace(/[^0-9-]/g, '')}.csv"` });
      res.end(csv);
      return true;
    }

    if (pathname === '/api/merchant/export/orders' && req.method === 'GET') {
      const merchantId = req.authorizedMerchantId || parsedUrl.query.merchant_id || parsedUrl.query.merchantId;
      const month = parsedUrl.query.month || null;
      const resData = db.getMerchantOrders ? db.getMerchantOrders(merchantId, month) : { orders: [] };

      let csv = 'Trip ID,Sender Name,Pickup Address,Drop Address,Vehicle,Total Fare (INR),Status,Date\n';
      (resData.orders || []).forEach(o => {
        csv += [o.id, o.senderName || 'B2B Client', o.pickupAddress || '', o.dropAddress || '', o.vehicleName || '', o.totalFare || 0, o.status || 'DELIVERED', o.createdAt || ''].map(csvCell).join(',') + '\n';
      });

      res.writeHead(200, {
        'Content-Type': 'text/csv',
        'Content-Disposition': 'attachment; filename="vaayu_b2b_monthly_orders.csv"'
      });
      res.end(csv);
      return true;
    }

    if (pathname === '/api/merchant/sla-metrics' && req.method === 'GET') {
      const merchantId = req.authorizedMerchantId || parsedUrl.query.merchant_id || parsedUrl.query.merchantId;
      const metrics = slaService.getMerchantSlaMetrics(merchantId);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ success: true, metrics }));
      return true;
    }

    if (pathname === '/api/admin/sla-analytics' && req.method === 'GET') {
      const analytics = slaService.getGlobalSlaAnalytics();
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ success: true, analytics }));
      return true;
    }

    if (pathname === '/api/admin/sla-breaches' && req.method === 'GET') {
      const analytics = slaService.getGlobalSlaAnalytics();
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ success: true, activeBreaches: analytics.activeBreachAlerts, totalBreaches: analytics.activeBreachAlerts.length }));
      return true;
    }

    return false;
  };
}

module.exports = { createMerchantBatchRoutes };