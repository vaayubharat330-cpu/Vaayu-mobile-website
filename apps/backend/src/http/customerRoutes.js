const { normalizePhone } = require('../security/tripSecretRedaction');
// Customer profile, wallet top-up (not live), trip history, single trip detail, and trip chat. Branch logic is moved
// from server_production.js. Each matched route answers and returns true at once, so the router stops here, including
// when a guard has refused the request. A method that a route does not handle falls through (returns false) as before.

function createCustomerRoutes({
  db, metricsService, driverLocationService, mapEngine, logger, deliveryStateMachine, enforceSecurityChecks, parseJsonBody, walletService = null, driverRatingService = null
}) {
  const sendJson = (res, status, body) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(body)); };
  const walletErrorBody = (error) => ({ success: false, error: { code: error.code || 'WALLET_ERROR', message: error.message } });
  const PREFERENCE_LANGUAGES = ['en', 'te', 'hi'];
  const MAX_SAVED_ADDRESSES = 20;
  const MAX_RECENT_PLACES = 8;
  const preferencesOf = (user) => ({ language: 'en', notifySms: true, notifyWhatsapp: true, ...(user && user.preferences ? user.preferences : {}) });
  // The email is shown only when the customer has given one; no made-up placeholder.
  // Accounts created before this rule carry a placeholder "<phone>@vaayu.in"; that is not the customer's email.
  const realEmail = (user) => {
    const email = user && typeof user.email === 'string' ? user.email.trim() : '';
    const digits = String(user && user.phone || '').replace(/\D/g, '').slice(-10);
    return email && !(digits && email.toLowerCase() === `${digits}@vaayu.in`) ? email : null;
  };
  const profileView = (user, walletBalance) => ({
    id: user.id, name: user.name, phone: user.phone, email: realEmail(user), city: user.city || 'Hyderabad',
    walletBalance, role: user.role || 'CUSTOMER', createdAt: user.createdAt, preferences: preferencesOf(user)
  });
  const readBody = (req) => new Promise((resolve) => { let b = ''; req.on('data', c => { b += c; }); req.on('end', () => resolve(b)); });

  return async function handleCustomerRoute(req, res, { pathname, parsedUrl }) {
    // Recent places: the pickup and drop points of the customer's own latest orders, newest first, one entry
    // per spot (within about 50 m), so the address sheet can offer them before anything is typed.
    if (pathname === '/api/customer/addresses/recent' && req.method === 'GET') {
      if (!await enforceSecurityChecks(req, res, { routeName: 'customer:addresses', requiredRoles: ['CUSTOMER'] })) return true;
      const mine = (db.getTrips ? db.getTrips() : []).filter(t => t && t.customerId === req.user.id)
        .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
      const recent = [];
      const seen = new Set();
      for (const t of mine) {
        for (const [address, lat, lng] of [[t.dropAddress, t.dropLat, t.dropLng], [t.pickupAddress, t.pickupLat, t.pickupLng]]) {
          const la = Number(lat), ln = Number(lng);
          if (typeof address !== 'string' || !address.trim() || !Number.isFinite(la) || !Number.isFinite(ln) || (la === 0 && ln === 0)) continue;
          const key = `${la.toFixed(3)}|${ln.toFixed(3)}|${address.trim().toLowerCase()}`;
          if (seen.has(key)) continue;
          seen.add(key);
          recent.push({ address: address.trim(), lat: la, lng: ln, lastUsedAt: t.createdAt || null });
          if (recent.length >= MAX_RECENT_PLACES) break;
        }
        if (recent.length >= MAX_RECENT_PLACES) break;
      }
      sendJson(res, 200, { success: true, recent });
      return true;
    }

    // Saved addresses belong to the customer's account, so they follow the customer across devices.
    if (pathname === '/api/customer/addresses' || pathname === '/api/customer/addresses/delete') {
      if (!await enforceSecurityChecks(req, res, { routeName: 'customer:addresses', requiredRoles: ['CUSTOMER'] })) return true;
      let store = db.getDb();
      let userRec = (store.users || []).find(u => u.id === req.user.id);
      if (!userRec) { sendJson(res, 404, { success: false, error: 'Profile not found.' }); return true; }
      const list = () => (Array.isArray(userRec.savedAddresses) ? userRec.savedAddresses : []);
      if (pathname === '/api/customer/addresses' && req.method === 'GET') { sendJson(res, 200, { success: true, addresses: list() }); return true; }
      if (req.method !== 'POST') return false;
      const data = parseJsonBody(res, await readBody(req));
      if (!data) return true;
      // Re-read after the body arrives so a change made meanwhile (another tab) is not overwritten.
      store = db.getDb();
      userRec = (store.users || []).find(u => u.id === req.user.id);
      if (!userRec) { sendJson(res, 404, { success: false, error: 'Profile not found.' }); return true; }
      if (pathname === '/api/customer/addresses/delete') {
        if (typeof data.id !== 'string' || !list().some(a => a.id === data.id)) { sendJson(res, 404, { success: false, error: 'Saved address not found.' }); return true; }
        userRec.savedAddresses = list().filter(a => a.id !== data.id);
        db.saveDb(store);
        sendJson(res, 200, { success: true, addresses: userRec.savedAddresses });
        return true;
      }
      const lat = Number(data.lat), lng = Number(data.lng);
      const problems = [];
      if (typeof data.label !== 'string' || !data.label.trim() || data.label.trim().length > 40) problems.push('label must be 1 to 40 characters');
      if (typeof data.address !== 'string' || !data.address.trim() || data.address.trim().length > 300) problems.push('address must be 1 to 300 characters');
      if (!(Number.isFinite(lat) && lat >= -90 && lat <= 90 && Number.isFinite(lng) && lng >= -180 && lng <= 180)) problems.push('choose the address from the search so its map location is known');
      if (problems.length) { sendJson(res, 400, { success: false, error: problems.join('; ') }); return true; }
      if (list().length >= MAX_SAVED_ADDRESSES) { sendJson(res, 400, { success: false, error: `You can keep up to ${MAX_SAVED_ADDRESSES} saved addresses. Delete one first.` }); return true; }
      const entry = { id: `addr_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`, label: data.label.trim(), address: data.address.trim(), lat, lng, createdAt: new Date().toISOString() };
      userRec.savedAddresses = [...list(), entry];
      db.saveDb(store);
      sendJson(res, 201, { success: true, address: entry, addresses: userRec.savedAddresses });
      return true;
    }

    if (pathname === '/api/customer/profile') {
      const secPassed = await enforceSecurityChecks(req, res, { requiredRoles: ['CUSTOMER', 'ADMIN'] });
      if (!secPassed) return true;

      if (req.method === 'GET') {
        const store = db.getDb();
        const user = (store.users || []).find(record => record.id === req.user.id) || req.user;
        // The wallet balance comes from the ledger, the only source of truth for money.
        let ledgerWalletBalance = null;
        if (walletService) { try { ledgerWalletBalance = (await walletService.customerWallet(req.user.id, { limit: 1 })).balance; } catch (_) { ledgerWalletBalance = null; } }
        if (!user) {
          res.writeHead(404, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ success: false, error: 'Profile not found.' }));
          return true;
        }
        sendJson(res, 200, { success: true, profile: profileView(user, ledgerWalletBalance) });
        return true;
      }

      if (req.method === 'POST') {
        let body = '';
        req.on('data', chunk => { body += chunk; });
        req.on('end', () => {
          const data = parseJsonBody(res, body);
          if (!data) return;

          const text = (v, max) => v === undefined || (typeof v === 'string' && v.trim().length >= 1 && v.trim().length <= max);
          const prefs = data.preferences;
          const problems = [];
          if (!text(data.name, 80)) problems.push('name must be 1 to 80 characters');
          if (!(data.email === undefined || data.email === '' || (typeof data.email === 'string' && data.email.length <= 120 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(data.email.trim())))) problems.push('email must be a valid email address');
          if (!text(data.city, 60)) problems.push('city must be 1 to 60 characters');
          if (prefs !== undefined) {
            if (!prefs || typeof prefs !== 'object' || Array.isArray(prefs)) problems.push('preferences must be an object');
            else {
              if (prefs.language !== undefined && !PREFERENCE_LANGUAGES.includes(prefs.language)) problems.push(`preferences.language must be one of ${PREFERENCE_LANGUAGES.join(', ')}`);
              for (const k of ['notifySms', 'notifyWhatsapp']) if (prefs[k] !== undefined && typeof prefs[k] !== 'boolean') problems.push(`preferences.${k} must be true or false`);
            }
          }
          if (problems.length) return sendJson(res, 400, { success: false, error: problems.join('; ') });

          const store = db.getDb();
          const userRec = (store.users || []).find(u => u.id === req.user.id);
          if (!userRec) return sendJson(res, 404, { success: false, error: 'Profile not found.' });
          // Sign-in codes are emailed to this address; removing it would lock the customer out.
          if (data.email !== undefined && !String(data.email).trim() && realEmail(userRec)) {
            return sendJson(res, 400, { success: false, error: 'Your email address cannot be removed: your sign-in codes are sent there. You can change it to another address.' });
          }
          if (data.name !== undefined) userRec.name = data.name.trim();
          if (data.email !== undefined) userRec.email = data.email.trim() || null;
          if (data.city !== undefined) userRec.city = data.city.trim();
          if (prefs !== undefined) {
            userRec.preferences = { ...preferencesOf(userRec) };
            for (const k of ['language', 'notifySms', 'notifyWhatsapp']) if (prefs[k] !== undefined) userRec.preferences[k] = prefs[k];
          }
          userRec.updatedAt = new Date().toISOString();
          db.saveDb(store);
          sendJson(res, 200, { success: true, profile: profileView(userRec, null) });
        });
        return true;
      }
    }

    // In-app wallet: balance and statement straight from the ledger.
    if (pathname === '/api/customer/wallet' && req.method === 'GET') {
      if (!await enforceSecurityChecks(req, res, { routeName: 'customer:wallet', requiredRoles: ['CUSTOMER'] })) return true;
      if (!walletService) { sendJson(res, 503, { success: false, error: { code: 'WALLET_UNAVAILABLE', message: 'Wallet is not available on this server.' } }); return true; }
      try {
        sendJson(res, 200, { success: true, wallet: await walletService.customerWallet(req.user.id, { limit: Number(parsedUrl.query.limit) || 30 }) });
      } catch (error) { sendJson(res, error.status || 500, walletErrorBody(error)); }
      return true;
    }

    // Top-up through the simulated gateway (stand-in for the real payment provider).
    if (pathname === '/api/customer/wallet/top-up' && req.method === 'POST') {
      if (!await enforceSecurityChecks(req, res, { routeName: 'customer:wallet-top-up', requiredRoles: ['CUSTOMER'] })) return true;
      if (!walletService) { sendJson(res, 503, { success: false, error: { code: 'WALLET_UNAVAILABLE', message: 'Wallet is not available on this server.' } }); return true; }
      let body = '';
      req.on('data', chunk => { body += chunk; });
      req.on('end', async () => {
        const data = parseJsonBody(res, body);
        if (!data) return;
        try {
          const idempotencyKey = data.idempotencyKey || req.headers['x-idempotency-key'];
          const result = await walletService.topUp({ customerId: req.user.id, amount: data.amount, idempotencyKey });
          sendJson(res, 200, { success: true, ...result });
        } catch (error) { sendJson(res, error.status || 500, walletErrorBody(error)); }
      });
      return true;
    }

    // Tip the driver of a delivered trip from the wallet (the driver receives all of it).
    if (pathname === '/api/customer/trips/tip' && req.method === 'POST') {
      if (!await enforceSecurityChecks(req, res, { routeName: 'customer:trip-tip', requiredRoles: ['CUSTOMER'] })) return true;
      if (!walletService) { sendJson(res, 503, { success: false, error: { code: 'WALLET_UNAVAILABLE', message: 'Wallet is not available on this server.' } }); return true; }
      let body = '';
      req.on('data', chunk => { body += chunk; });
      req.on('end', async () => {
        const data = parseJsonBody(res, body);
        if (!data) return;
        try {
          const result = await walletService.tipDriver({ customerId: req.user.id, tripId: data.trip_id, amount: data.amount });
          sendJson(res, 200, { success: true, ...result });
        } catch (error) { sendJson(res, error.status || 500, walletErrorBody(error)); }
      });
      return true;
    }

    // Rate the driver of a delivered trip: 1 to 5 stars, quick tags, an optional comment. One rating per trip.
    if (pathname === '/api/customer/trips/rating' && req.method === 'POST') {
      if (!await enforceSecurityChecks(req, res, { routeName: 'customer:trip-rating', requiredRoles: ['CUSTOMER'] })) return true;
      if (!driverRatingService) { sendJson(res, 503, { success: false, error: { code: 'RATING_UNAVAILABLE', message: 'Ratings are not available on this server.' } }); return true; }
      let body = '';
      req.on('data', chunk => { body += chunk; });
      req.on('end', async () => {
        const data = parseJsonBody(res, body);
        if (!data) return;
        try {
          const result = await driverRatingService.rateDriver({ customerId: req.user.id, tripId: data.trip_id, rating: data.rating, tags: data.tags, comment: data.comment });
          sendJson(res, 200, { success: true, ...result });
        } catch (error) { sendJson(res, error.status || 500, walletErrorBody(error)); }
      });
      return true;
    }

    // Customer trip history, scoped to the signed-in customer.
    if (pathname === '/api/trips/history' && req.method === 'GET') {
      if (!await enforceSecurityChecks(req, res, { requiredRoles: ['CUSTOMER', 'ADMIN', 'SUPER_ADMIN'] })) return true;
      const currentUser = req.user;

      const targetCustomerId = parsedUrl.query.customerId || currentUser.id;
      const statusFilter = (parsedUrl.query.status || parsedUrl.query.category || '').toUpperCase();

      // BOLA check: a customer cannot query another customer's trip history.
      if (currentUser.role === 'CUSTOMER' && targetCustomerId && currentUser.id !== targetCustomerId) {
        metricsService.increment('bola_denied_total');
        res.writeHead(403, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({
          success: false,
          error: { code: 'FORBIDDEN_OBJECT_ACCESS', message: 'Unauthorized object-level access to customer trip history' }
        }));
        return true;
      }

      const allTrips = db.getTrips ? db.getTrips() : [];
      let userTrips = targetCustomerId ? allTrips.filter(t => t.customerId === targetCustomerId) : allTrips;

      const ACTIVE_STATES = ['CREATED', 'SEARCHING_DRIVER', 'DRIVER_ASSIGNED', 'DRIVER_ACCEPTED', 'DRIVER_ARRIVING', 'DRIVER_AT_PICKUP', 'PICKUP_CONFIRMED', 'IN_TRANSIT', 'DRIVER_AT_DROPOFF', 'RETURNING_TO_SENDER'];
      const activeTrips = userTrips.filter(t => ACTIVE_STATES.includes(t.status));
      const completedTrips = userTrips.filter(t => t.status === 'DELIVERED' || t.status === 'COMPLETED');
      const cancelledTrips = userTrips.filter(t => t.status === 'CANCELLED' || t.status === 'FAILED');

      let filteredTrips = userTrips;
      if (statusFilter === 'ACTIVE') filteredTrips = activeTrips;
      if (statusFilter === 'COMPLETED') filteredTrips = completedTrips;
      if (statusFilter === 'CANCELLED') filteredTrips = cancelledTrips;

      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        success: true,
        customerId: targetCustomerId,
        count: filteredTrips.length,
        activeCount: activeTrips.length,
        completedCount: completedTrips.length,
        cancelledCount: cancelledTrips.length,
        activeTrips,
        completedTrips,
        cancelledTrips,
        trips: filteredTrips
      }));
      return true;
    }

    // Parcels addressed to the signed-in customer's verified phone number, sent by someone else.
    // The receiver uses this to follow the delivery and read the delivery OTP to the driver at drop.
    if (pathname === '/api/customer/incoming-deliveries' && req.method === 'GET') {
      if (!await enforceSecurityChecks(req, res, { requiredRoles: ['CUSTOMER'] })) return true;
      const myPhone = normalizePhone(req.user.phone);
      const ACTIVE_STATES = ['CREATED', 'SEARCHING_DRIVER', 'DRIVER_ASSIGNED', 'DRIVER_ACCEPTED', 'DRIVER_ARRIVING', 'DRIVER_AT_PICKUP', 'PICKUP_CONFIRMED', 'IN_TRANSIT', 'DRIVER_AT_DROPOFF', 'RETURNING_TO_SENDER'];
      const statusFilter = String(parsedUrl.query.status || 'ACTIVE').toUpperCase();
      const incoming = !myPhone ? [] : (db.getTrips ? db.getTrips() : [])
        .filter(t => t && normalizePhone(t.receiverPhone) === myPhone && t.customerId !== req.user.id)
        .filter(t => statusFilter === 'ALL' || (statusFilter === 'ACTIVE' ? ACTIVE_STATES.includes(t.status) : !ACTIVE_STATES.includes(t.status)))
        .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')))
        .slice(0, 50)
        .map(t => ({
          id: t.id, status: t.status, senderName: t.customerName || t.senderName || null,
          pickupAddress: t.pickupAddress, dropAddress: t.dropAddress, dropLat: t.dropLat, dropLng: t.dropLng,
          goodsCategory: t.goodsCategory, vehicleName: t.vehicleName, receiverName: t.receiverName || null,
          receiverPhone: t.receiverPhone, customerPhone: t.customerPhone, customerId: t.customerId,
          driver: t.driver ? { name: t.driver.name || null, phone: t.driver.phone || null, vehicleNumber: t.driver.vehicleNumber || null } : null,
          deliveryOtp: t.deliveryOtp, trackingToken: t.trackingToken, createdAt: t.createdAt, updatedAt: t.updatedAt || null
        }));
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ success: true, count: incoming.length, deliveries: incoming }));
      return true;
    }

    // One trip with its live ETA and audit log.
    const singleTripMatch = pathname.match(/^\/api\/trips\/((?:TRIP_|ORD-)[^\/]+)$/);
    if (singleTripMatch && req.method === 'GET') {
      const orderId = singleTripMatch[1];
      if (!await enforceSecurityChecks(req, res, { requiredRoles: ['CUSTOMER', 'DRIVER', 'ADMIN', 'SUPER_ADMIN', 'FLEET_ADMIN'], targetOrderId: orderId, allowReceiver: true })) return true;
      const trip = db.getTripById(orderId);
      if (!trip) {
        res.writeHead(404, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: false, error: 'Trip not found' }));
        return true;
      }

      let telemetry = null;
      if (trip.driver && (trip.driver.id || trip.driver.userId)) {
        const driverId = trip.driver.id || trip.driver.userId;
        telemetry = await driverLocationService.getDriverState(driverId);
      }

      let liveEta = null;
      try {
        liveEta = await mapEngine.routing.calculateLiveEta(trip, telemetry);
      } catch (etaError) {
        logger.warn('live_eta_unavailable', `Live ETA unavailable for ${orderId}: ${etaError.message}`, { orderId });
      }
      const auditLogs = deliveryStateMachine.getAuditLogs(orderId);

      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        success: true,
        trip,
        liveEta,
        auditLogs
      }));
      return true;
    }

    // Trip chat between customer and driver: read messages.
    if (pathname === '/api/chat/messages' && req.method === 'GET') {
      const tripId = parsedUrl.query.tripId;
      if (!tripId) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: false, error: 'tripId is required.' }));
        return true;
      }
      if (!await enforceSecurityChecks(req, res, { requiredRoles: ['CUSTOMER', 'DRIVER', 'ADMIN', 'SUPER_ADMIN', 'FLEET_ADMIN'], targetOrderId: tripId })) return true;
      if (!db.getTripById(tripId)) {
        res.writeHead(404, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: false, error: 'Trip not found.' }));
        return true;
      }
      const messages = db.getTripMessages ? db.getTripMessages(tripId) : [];
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        success: true,
        messages
      }));
      return true;
    }

    // Trip chat: send a message.
    if (pathname === '/api/chat/send' && req.method === 'POST') {
      let body = '';
      req.on('data', chunk => { body += chunk; });
      req.on('end', async () => {
        const data = parseJsonBody(res, body);
        if (!data) return;
        const tripId = data.tripId || data.trip_id;
        if (!tripId) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({ success: false, error: 'tripId is required.' }));
        }
        if (!await enforceSecurityChecks(req, res, { requiredRoles: ['CUSTOMER', 'DRIVER', 'ADMIN', 'SUPER_ADMIN', 'FLEET_ADMIN'], targetOrderId: tripId })) return;
        const trip = db.getTripById(tripId);
        if (!trip) {
          res.writeHead(404, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({ success: false, error: 'Trip not found.' }));
        }
        const messageText = data.messageText || data.message || data.text;
        if (!messageText || !messageText.trim()) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({ success: false, error: 'Message cannot be empty.' }));
        }

        const userMsg = db.addTripMessage(
          tripId,
          req.user.role,
          req.user.name || req.user.username || req.user.role,
          messageText.trim()
        );

        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({
          success: true,
          message: userMsg
        }));
      });
      return true;
    }

    return false;
  };
}

module.exports = { createCustomerRoutes };
