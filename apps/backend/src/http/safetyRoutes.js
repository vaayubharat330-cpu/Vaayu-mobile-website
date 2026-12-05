// Waiting-time fee, SOS trigger, and SOS alert list routes. Branch logic is moved from server_production.js unchanged.
// The SOS trigger keeps its driver check ahead of the field checks. The alert list keeps its role gate. Each matched
// route answers and returns true at once, so the router stops here.

// Operators who answer SOS alerts in the admin panel.
const SOS_OPERATOR_ROLES = ['ADMIN', 'SUPER_ADMIN', 'FLEET_ADMIN', 'DISPATCH_OPERATOR', 'SUPPORT_AGENT'];

function createSafetyRoutes({ db, enforceSecurityChecks, enforceDriverAccess, parseJsonBody, validateFields, isLatitude, isLongitude, websocketService = null }) {
  return async function handleSafetyRoute(req, res, { pathname }) {
    if (pathname === '/api/trip/calculate-waiting-fee' && req.method === 'POST') {
      let body = '';
      req.on('data', chunk => { body += chunk; });
      req.on('end', () => {
        const data = parseJsonBody(res, body);
        if (!data) return;
        if (!validateFields(res, [
          [Number.isFinite(Number(data.waiting_minutes)) && Number(data.waiting_minutes) >= 0 && Number(data.waiting_minutes) <= 1440, 'waiting_minutes must be between 0 and 1440'],
        ])) return;
        const resData = db.calculateWaitingTimeFee ? db.calculateWaitingTimeFee(data.waiting_minutes, data.vehicle_category) : { success: false, error: { code: 'FEATURE_UNAVAILABLE', message: 'This feature is not available on this server.' } };
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(resData));
      });
      return true;
    }

    if (pathname === '/api/safety/sos-trigger' && req.method === 'POST') {
      let body = '';
      req.on('data', chunk => { body += chunk; });
      req.on('end', async () => {
        const data = parseJsonBody(res, body);
        if (!data) return;
        if (!await enforceDriverAccess(req, res, data.driver_id || null, 'driver:sos')) return;
        // Location helps the team reach the driver, but an SOS without a GPS fix must still go through.
        const blank = (v) => v === undefined || v === null || (typeof v === 'string' && v.trim() === '');
        const sosLat = blank(data.lat) ? null : Number(data.lat);
        const sosLng = blank(data.lng) ? null : Number(data.lng);
        if (!validateFields(res, [
          [sosLat === null || isLatitude(sosLat), 'lat must be a valid latitude'],
          [sosLng === null || isLongitude(sosLng), 'lng must be a valid longitude'],
          [(sosLat === null) === (sosLng === null), 'send both lat and lng, or neither'],
        ])) return;
        const resData = db.triggerSosEmergency ? db.triggerSosEmergency(req.authorizedDriverId, data.trip_id, sosLat, sosLng) : { success: false, error: { code: 'FEATURE_UNAVAILABLE', message: 'This feature is not available on this server.' } };
        if (resData && resData.success && resData.alert && websocketService && typeof websocketService.broadcastToRoom === 'function') {
          try { Promise.resolve(websocketService.broadcastToRoom('admin:support', 'driver_sos', resData.alert)).catch(() => {}); } catch (_) {}
        }
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(resData));
      });
      return true;
    }

    // SOS from the customer during their own order. Location is optional (the customer's phone may not share it).
    if (pathname === '/api/safety/customer-sos' && req.method === 'POST') {
      if (!await enforceSecurityChecks(req, res, { routeName: 'customer:sos', requiredRoles: ['CUSTOMER', 'MERCHANT'] })) return true;
      let body = '';
      req.on('data', chunk => { body += chunk; });
      req.on('end', () => {
        const data = parseJsonBody(res, body);
        if (!data) return;
        const lat = data.lat === undefined || data.lat === null || data.lat === '' ? null : Number(data.lat);
        const lng = data.lng === undefined || data.lng === null || data.lng === '' ? null : Number(data.lng);
        if (!validateFields(res, [
          [typeof data.trip_id === 'string' && data.trip_id.length > 0 && data.trip_id.length <= 128, 'trip_id is required'],
          [lat === null || isLatitude(lat), 'lat must be a valid latitude'],
          [lng === null || isLongitude(lng), 'lng must be a valid longitude'],
        ])) return;
        const trip = db.getTripById ? db.getTripById(data.trip_id) : null;
        if (!trip || trip.customerId !== req.user.id) {
          res.writeHead(404, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({ success: false, error: 'Order not found.' }));
        }
        if (['DELIVERED', 'CANCELLED', 'FAILED', 'COMPLETED'].includes(String(trip.status))) {
          res.writeHead(409, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({ success: false, error: 'This order has ended. For an emergency call 112.' }));
        }
        const resData = db.triggerCustomerSos ? db.triggerCustomerSos(req.user.id, trip, lat, lng) : { success: false, error: 'This feature is not available on this server.' };
        if (resData && resData.success && resData.alert && !resData.alreadyOpen && websocketService && typeof websocketService.broadcastToRoom === 'function') {
          try { Promise.resolve(websocketService.broadcastToRoom('admin:support', 'driver_sos', resData.alert)).catch(() => {}); } catch (_) {}
        }
        res.writeHead(resData && resData.success ? 200 : 503, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(resData));
      });
      return true;
    }

    if (pathname === '/api/safety/alerts' && req.method === 'GET') {
      if (!await enforceSecurityChecks(req, res, { requiredRoles: SOS_OPERATOR_ROLES })) return true;
      const alerts = (db.getSosAlerts ? db.getSosAlerts() : []).slice().sort((a, b) => String(b.triggeredAt).localeCompare(String(a.triggeredAt)));
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ success: true, alerts }));
      return true;
    }

    // An operator marks an SOS as handled once someone has reached the driver.
    if (pathname === '/api/safety/alerts/resolve' && req.method === 'POST') {
      if (!await enforceSecurityChecks(req, res, { requiredRoles: SOS_OPERATOR_ROLES })) return true;
      let body = '';
      req.on('data', chunk => { body += chunk; });
      req.on('end', () => {
        const data = parseJsonBody(res, body);
        if (!data) return;
        if (!validateFields(res, [
          [typeof data.id === 'string' && data.id.length > 0 && data.id.length <= 128, 'id is required'],
          [data.note === undefined || (typeof data.note === 'string' && data.note.length <= 500), 'note must be text up to 500 characters'],
        ])) return;
        const alert = db.resolveSosAlert ? db.resolveSosAlert(data.id, req.user.id, data.note || null) : null;
        if (!alert) { res.writeHead(404, { 'Content-Type': 'application/json' }); return res.end(JSON.stringify({ success: false, error: 'SOS alert not found.' })); }
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: true, alert }));
      });
      return true;
    }

    return false;
  };
}

module.exports = { createSafetyRoutes };
