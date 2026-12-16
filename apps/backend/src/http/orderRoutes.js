const { splitTripPaise } = require('../services/pricing/basicFareSplit');
const orderPolicy = require('../services/orderPolicy');
const goodsPolicy = require('../services/goodsPolicy');
const { settleReturnedTrip } = require('../services/returnSettlement');
// Order lifecycle: the controlled transition route, the per-action helper routes, and the audit log. Branch logic
// is moved from server_production.js. Each matched route answers and returns true at once, so the router stops
// here, including when a guard has refused the request. Per-role permission is enforced by the delivery state
// machine's actor table, not by these routes.

function createOrderRoutes({
  db, deliveryStateMachine, redisLockManager, otpService, paymentProvider, idempotencyService, dispatchService,
  driverLocationService, DELIVERY_STATES, enforceSecurityChecks, parseJsonBody,
  paymentIntegrationService: injectedPaymentService
}) {
  // Resolve the production payment integration lazily. Unit tests frequently inject a
  // lightweight payment service; eagerly requiring the default PostgreSQL ledger here
  // would otherwise open a real DB pool before the injected dependency is considered,
  // leaving standalone Node test processes with a live handle after assertions finish.
  const paymentService = injectedPaymentService || require('../services/ledger/paymentIntegrationService').paymentIntegrationService;
  const hasLedgerPayment = (trip) => {
    const method = String(trip?.paymentInfo?.paymentMethod || '').trim().toUpperCase();
    return method === 'WALLET' || Boolean(trip?.paymentInfo?.provider === 'VAAYU_WALLET');
  };
  const handleCommandError = async (res, idempotencyService, effKey, error) => {
    if (effKey && idempotencyService && idempotencyService.abortResponse) {
      try { await idempotencyService.abortResponse(effKey); } catch (_) {}
    }
    if (res.writableEnded) return;
    res.writeHead(500, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ success: false, error: { code: 'INTERNAL_COMMAND_ERROR', message: error?.message || 'The order command could not be completed. Retry with the same idempotency key.' } }));
  };
  // Km the assigned driver has driven since accepting, from his GPS track. Steps under 20 m are GPS
  // jitter and are ignored. 0 when there is no track (the fee then falls back to the vehicle's base).
  const approachKmFor = async (trip) => {
    try {
      const acceptedAt = Date.parse(trip?.milestones?.DRIVER_ACCEPTED || '');
      if (!Number.isFinite(acceptedAt) || !trip?.driver || !driverLocationService?.getDriverHistory) return 0;
      const ids = [...new Set([trip.driver.id, trip.driver.profileId, trip.driver.userId].filter(Boolean))];
      let best = 0;
      for (const id of ids) {
        const points = (await driverLocationService.getDriverHistory(id) || [])
          .filter((p) => Number(p.timestampMs) >= acceptedAt && Number.isFinite(Number(p.lat)) && Number.isFinite(Number(p.lng)))
          .sort((a, b) => a.timestampMs - b.timestampMs);
        let km = 0; let last = null;
        for (const p of points) {
          if (last) {
            const step = orderPolicy.haversineKm(last.lat, last.lng, p.lat, p.lng);
            if (step < 0.02) continue;
            km += step;
          }
          last = p;
        }
        best = Math.max(best, km);
      }
      return Math.round(best * 10) / 10;
    } catch (_) {
      return 0;
    }
  };
  return async function handleOrderRoute(req, res, { pathname, parsedUrl }) {
    if (pathname === '/api/orders/transition' && req.method === 'POST') {
      let body = '';
      req.on('data', chunk => { body += chunk; });
      req.on('end', async () => {
        let effKey = null;
        try {
          const data = parseJsonBody(res, body);
          if (!data) return;
          const { orderId, nextState, idempotencyKey, reason, otp, expectedVersion, metadata } = data;
          if (!orderId || !nextState) {
            res.writeHead(400, { 'Content-Type': 'application/json' });
            return res.end(JSON.stringify({ success: false, error: { code: 'INVALID_REQUEST', message: 'orderId and nextState are required' } }));
          }
          const secPassed = await enforceSecurityChecks(req, res, { routeName: 'orders:transition', requiredRoles: ['DRIVER', 'CUSTOMER', 'ADMIN', 'SUPER_ADMIN', 'FLEET_ADMIN'], targetOrderId: orderId });
          if (!secPassed) return;
          const actor = { type: ['ADMIN', 'SUPER_ADMIN', 'FLEET_ADMIN'].includes(req.user.role) ? 'ADMIN' : req.user.role, id: req.user.id };
          effKey = idempotencyKey || (req.headers ? req.headers['x-idempotency-key'] : null);
          // Scoped to the caller, like bookings: someone else's key can never replay their command's result.
          if (effKey) effKey = `orders:${req.user.id}:${effKey}`;
          if (effKey) {
            const existing = await idempotencyService.findExistingResponse(effKey);
            if (existing.found) {
              res.writeHead(existing.statusCode, { 'Content-Type': 'application/json' });
              return res.end(typeof existing.body === 'string' ? existing.body : JSON.stringify(existing.body));
            }
          }
          if (!actor || actor.type === 'SYSTEM') {
            res.writeHead(403, { 'Content-Type': 'application/json' });
            return res.end(JSON.stringify({ success: false, error: { code: 'FORBIDDEN', message: 'Not permitted' } }));
          }
          const result = await deliveryStateMachine.transition(orderId, nextState, actor, { idempotencyKey: effKey, reason, otp, expectedVersion, metadata });

          if (result.success && nextState === DELIVERY_STATES.DELIVERED) {
            const completedTrip = db.getTripById ? db.getTripById(orderId) : null;
            const assignedDriverId = completedTrip?.driver?.id || completedTrip?.driver?.userId;
            const fare = completedTrip?.totalFare ?? completedTrip?.fareBreakdown?.total ?? 0;
            if (assignedDriverId && hasLedgerPayment(completedTrip)) {
              try {
                const split = splitTripPaise(completedTrip, Math.round(Number(fare) * 100));
                result.paymentSettlement = await paymentService.settleTrip({ tripId: orderId, driverId: assignedDriverId, amountPaise: split.farePaise, ...(split.byPricing ? { platformCommissionPaise: split.commissionPaise, driverEarningsPaise: split.driverNetPaise } : {}), idempotencyKey: `VAAYU:${orderId}:SETTLEMENT` });
              } catch (error) {
                result.paymentSettlement = { success: false, error: { code: 'SETTLEMENT_EXCEPTION', message: error.message || 'Settlement could not be completed.' } };
              }
            }
          } else if (result.success && nextState === DELIVERY_STATES.FAILED) {
            // Returned to sender: same money handling as the driver app and the admin portal.
            const returned = await settleReturnedTrip({ db, paymentService, orderId });
            if (returned.settled) { result.paymentSettlement = returned.paymentSettlement; result.driverEarnings = returned.driverEarnings; }
          } else if (result.success && nextState === DELIVERY_STATES.CANCELLED) {
            if (dispatchService && dispatchService.clearExistingOffer) { try { await dispatchService.clearExistingOffer(orderId); } catch (_) {} }
            const cancelledTrip = db.getTripById ? db.getTripById(orderId) : null;
            if (db.releaseMerchantCredit) { try { result.creditRestored = db.releaseMerchantCredit(orderId); } catch (_) {} }
            if (hasLedgerPayment(cancelledTrip)) {
              try {
                result.paymentRefund = await paymentService.refundTrip({ tripId: orderId, reason: reason || 'Order cancelled', idempotencyKey: `VAAYU:${orderId}:REFUND` });
              } catch (error) {
                result.paymentRefund = { success: false, error: { code: 'REFUND_EXCEPTION', message: error.message || 'Refund could not be completed.' } };
              }
            }
          }

          const statusCode = result.success ? 200 : 400;
          if (effKey && result.success) await idempotencyService.saveResponse(effKey, orderId, statusCode, result);
          // A rejected command (geofence, OTP, state) must release its idempotency lease so the driver can
          // retry with the same key after fixing the cause, instead of getting 409 until the lease expires.
          else if (effKey && idempotencyService.abortResponse) { try { await idempotencyService.abortResponse(effKey); } catch (_) {} }
          res.writeHead(statusCode, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify(result));
        } catch (error) {
          return handleCommandError(res, idempotencyService, effKey, error);
        }
      });
      return true;
    }


    // ---- Order rules: what cancelling costs, valid reasons, waiting time (services/orderPolicy.js) ----
    const sendJson = (status, payload) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(payload)); return true; };
    const driverProfileFor = (user) => (db.getDrivers?.() || []).find(d => d.userId === user.id || d.id === user.id) || null;

    if (pathname === '/api/orders/policy' && req.method === 'GET') {
      return sendJson(200, { success: true, returnReasons: orderPolicy.RETURN_REASONS, returnMinWaitSec: Math.round(orderPolicy.RETURN_MIN_WAIT_MS / 1000), prohibitedItems: goodsPolicy.publicList(), prohibitedDeclarationText: goodsPolicy.DECLARATION_TEXT, customerCancelReasons: orderPolicy.CUSTOMER_CANCEL_REASONS.map(({ code, label }) => ({ code, label })), customerCancelRules: orderPolicy.CUSTOMER_CANCEL_RULES, driverCancelReasons: orderPolicy.DRIVER_CANCEL_REASONS.map(({ code, label, valid }) => ({ code, label, valid })), waiting: orderPolicy.WAITING_RULES, cancelFeeCapRupees: orderPolicy.CANCEL_FEE_CAP, freeCancelMinutesAfterAccept: orderPolicy.FREE_CANCEL_AFTER_ACCEPT_MS / 60000 });
    }

    if (pathname === '/api/orders/cancel-quote' && req.method === 'GET') {
      const orderId = parsedUrl.query.orderId;
      if (!orderId) return sendJson(400, { success: false, error: { code: 'INVALID_REQUEST', message: 'orderId is required' } });
      const secPassed = await enforceSecurityChecks(req, res, { requiredRoles: ['CUSTOMER', 'ADMIN', 'SUPER_ADMIN'], targetOrderId: orderId });
      if (!secPassed) return true;
      const trip = db.getTripById(orderId);
      if (!trip) return sendJson(404, { success: false, error: { code: 'NOT_FOUND', message: 'Order not found' } });
      const quote = orderPolicy.customerCancellationQuote(trip, { reasonCode: parsedUrl.query.reasonCode || null, approachKm: await approachKmFor(trip) });
      return sendJson(200, { success: true, orderId, ...quote, reasons: orderPolicy.CUSTOMER_CANCEL_REASONS.map(({ code, label }) => ({ code, label })) });
    }

    if (pathname === '/api/orders/driver-cancel' && req.method === 'POST') {
      let body = '';
      req.on('data', chunk => { body += chunk; });
      req.on('end', async () => {
        try {
          const data = parseJsonBody(res, body);
          if (!data) return;
          const { orderId, reasonCode } = data;
          if (!orderId || !reasonCode) return sendJson(400, { success: false, error: { code: 'INVALID_REQUEST', message: 'orderId and reasonCode are required' } });
          const secPassed = await enforceSecurityChecks(req, res, { routeName: 'orders:driver-cancel', requiredRoles: ['DRIVER'], targetOrderId: orderId });
          if (!secPassed) return;
          const trip = db.getTripById(orderId);
          const profile = driverProfileFor(req.user);
          const tripDriverId = trip?.driver?.id || trip?.driver?.userId;
          if (!trip || !profile || ![profile.id, profile.userId].includes(tripDriverId)) return sendJson(403, { success: false, error: { code: 'NOT_YOUR_ORDER', message: 'This order is not assigned to you.' } });
          const outcome = orderPolicy.driverCancellationOutcome(trip, reasonCode, { approachKm: await approachKmFor(trip) });
          if (!outcome.allowed) return sendJson(400, { success: false, error: { code: 'DRIVER_CANCEL_NOT_ALLOWED', message: outcome.why } });
          const reasonText = (orderPolicy.DRIVER_CANCEL_REASONS.find(r => r.code === outcome.reasonCode) || {}).label || 'Driver cancelled';
          const actor = { type: 'DRIVER', id: req.user.id };
          const result = outcome.redispatch
            ? await deliveryStateMachine.transition(orderId, DELIVERY_STATES.SEARCHING_DRIVER, actor, { reason: `Driver handed back the order: ${reasonText}` })
            : await deliveryStateMachine.transition(orderId, DELIVERY_STATES.CANCELLED, actor, { reason: `Cancelled by driver: ${reasonText}` });
          if (!result.success) return sendJson(400, result);

          // Free the driver for new work.
          const lockInfo = await redisLockManager.getDriverLock(profile.id);
          if (lockInfo && lockInfo.orderId === orderId) await redisLockManager.releaseDriverLock(profile.id, lockInfo.reservationId);
          if (db.updateDriverProfile) db.updateDriverProfile(profile.id, { status: 'ONLINE' });
          if (driverLocationService.setDriverAvailability) await driverLocationService.setDriverAvailability(profile.id, true);

          const saved = db.getTripById(orderId);
          const record = { by: 'DRIVER', driverId: profile.id, reasonCode: outcome.reasonCode, reason: reasonText, valid: outcome.valid, driverPenaltyRupees: outcome.driverPenaltyRupees, customerFeeRupees: outcome.customerFeeRupees, at: new Date().toISOString() };
          if (saved) { saved.driverCancellations = [...(saved.driverCancellations || []), record]; if (!outcome.redispatch) saved.cancellation = record; db.saveTrip?.(saved); }

          if (outcome.driverPenaltyRupees > 0) {
            db.addDriverAdjustment?.(profile.id, { orderId, rupees: -outcome.driverPenaltyRupees, kind: 'CANCELLATION_PENALTY' });
            try { await paymentService.creditCustomerGoodwill({ customerId: trip.customerId, amountPaise: outcome.driverPenaltyRupees * 100, reason: `Your driver cancelled order ${orderId}`, adminId: 'SYSTEM', idempotencyKey: `VAAYU:${orderId}:DRIVER_CANCEL_CREDIT:${profile.id}` }); } catch (_) {}
          }
          if (outcome.customerFeeRupees > 0) {
            db.addCustomerDue?.(trip.customerId, { orderId, rupees: outcome.customerFeeRupees, reason: reasonText });
            db.addDriverAdjustment?.(profile.id, { orderId, rupees: Math.round(outcome.customerFeeRupees * orderPolicy.DRIVER_SHARE_OF_FEE), kind: 'CANCELLATION_COMPENSATION' });
          }
          if (!outcome.redispatch && db.releaseMerchantCredit) { try { db.releaseMerchantCredit(orderId); } catch (_) {} }
          if (!outcome.redispatch && hasLedgerPayment(trip)) {
            try { result.paymentRefund = await paymentService.refundTrip({ tripId: orderId, reason: reasonText, idempotencyKey: `VAAYU:${orderId}:REFUND` }); } catch (_) {}
          }
          if (outcome.redispatch && dispatchService) {
            if (dispatchService.declinedDrivers) { if (!dispatchService.declinedDrivers.has(orderId)) dispatchService.declinedDrivers.set(orderId, new Set()); dispatchService.declinedDrivers.get(orderId).add(profile.id); }
            try { result.redispatch = await dispatchService.findAndOfferDriver(orderId); } catch (_) {}
          }
          return sendJson(200, { ...result, outcome });
        } catch (error) {
          return sendJson(500, { success: false, error: { code: 'DRIVER_CANCEL_FAILED', message: error.message } });
        }
      });
      return true;
    }

    if (pathname.startsWith('/api/orders/') && req.method === 'POST') {
      const action = pathname.replace('/api/orders/', '');
      let body = '';
      req.on('data', chunk => { body += chunk; });
      req.on('end', async () => {
        let effKey = null;
        try {
          const data = parseJsonBody(res, body);
          if (!data) return;
          const { orderId, idempotencyKey, reason, otp, expectedVersion, metadata } = data;
          const proof = action === 'complete' && data.proof && typeof data.proof === 'object' ? data.proof : null;
          if (proof) {
            const photoRef = typeof proof.podPhotoUrl === 'string' ? proof.podPhotoUrl.trim() : '';
            if (photoRef && !/^\/private-proof-photos\/pod_[a-f0-9]{32}\.(jpg|png|webp)$/.test(photoRef)) {
              res.writeHead(400, { 'Content-Type': 'application/json' });
              return res.end(JSON.stringify({ success: false, error: { code: 'INVALID_PROOF_REFERENCE', message: 'Proof photo must be a reference returned by the proof upload.' } }));
            }
          }
          if (!orderId) {
            res.writeHead(400, { 'Content-Type': 'application/json' });
            return res.end(JSON.stringify({ success: false, error: { code: 'INVALID_REQUEST', message: 'orderId is required' } }));
          }
          const secPassed = await enforceSecurityChecks(req, res, { routeName: 'orders:transition', requiredRoles: ['DRIVER', 'CUSTOMER', 'ADMIN', 'SUPER_ADMIN', 'FLEET_ADMIN'], targetOrderId: orderId });
          if (!secPassed) return;
          const authenticatedActor = { type: ['ADMIN', 'SUPER_ADMIN', 'FLEET_ADMIN'].includes(req.user.role) ? 'ADMIN' : req.user.role, id: req.user.id };
          effKey = idempotencyKey || (req.headers ? req.headers['x-idempotency-key'] : null);
          // Scoped to the caller, like bookings: someone else's key can never replay their command's result.
          if (effKey) effKey = `orders:${req.user.id}:${effKey}`;
          if (effKey) {
            const existing = await idempotencyService.findExistingResponse(effKey);
            if (existing.found) {
              res.writeHead(existing.statusCode, { 'Content-Type': 'application/json' });
              return res.end(typeof existing.body === 'string' ? existing.body : JSON.stringify(existing.body));
            }
          }

          if (action === 'stop-done') {
            const done = await deliveryStateMachine.completeStop(orderId, String(data.stopId || (metadata && metadata.stopId) || ''), authenticatedActor, metadata || {}, otp);
            if (!done.success) {
              if (effKey && idempotencyService.abortResponse) { try { await idempotencyService.abortResponse(effKey); } catch (_) {} }
              const status = done.error.code === 'ORDER_NOT_FOUND' || done.error.code === 'STOP_NOT_FOUND' ? 404 : (done.error.code === 'UNAUTHORIZED_TRANSITION' ? 403 : 400);
              return sendJson(status, done);
            }
            if (effKey) { try { await idempotencyService.saveResponse(effKey, orderId, 200, done); } catch (_) {} }
            return sendJson(200, done);
          }
          let targetState = null;
          let defaultActor = authenticatedActor;
          if (action === 'accept') targetState = DELIVERY_STATES.DRIVER_ACCEPTED;
          else if (action === 'start-arriving') targetState = DELIVERY_STATES.DRIVER_ARRIVING;
          else if (action === 'arrived-pickup') targetState = DELIVERY_STATES.DRIVER_AT_PICKUP;
          else if (action === 'confirm-pickup') targetState = DELIVERY_STATES.PICKUP_CONFIRMED;
          else if (action === 'start-transit') targetState = DELIVERY_STATES.IN_TRANSIT;
          else if (action === 'arrived-dropoff') targetState = DELIVERY_STATES.DRIVER_AT_DROPOFF;
          else if (action === 'complete') targetState = DELIVERY_STATES.DELIVERED;
          // Receiver not there: take the parcel back; the sender's pickup code closes it as returned.
          else if (action === 'return-to-sender') targetState = DELIVERY_STATES.RETURNING_TO_SENDER;
          else if (action === 'returned') targetState = DELIVERY_STATES.FAILED;
          else if (action === 'cancel') targetState = DELIVERY_STATES.CANCELLED;
          if (!targetState) {
            res.writeHead(404, { 'Content-Type': 'application/json' });
            return res.end(JSON.stringify({ success: false, error: { code: 'UNKNOWN_ACTION', message: `Unknown order lifecycle action: ${action}` } }));
          }

          // A driver who already owes Vaayu the most allowed service fee cannot take a cash order. The check is on what he owes
          // now, not what this order adds, so a driver just under the limit may still accept an order that takes him over it.
          if (action === 'accept' && req.user && req.user.role === 'DRIVER') {
            const feeSvc = require('../services/driverServiceFee');
            const offered = db.getTripById ? db.getTripById(orderId) : null;
            const me = (db.getDrivers() || []).find(d => d.id === (authenticatedActor && authenticatedActor.id) || d.userId === req.user.id || d.id === req.user.id);
            if (offered && me && feeSvc.isCashTrip(offered)) {
              const fee = feeSvc.summarize(me, db.getTrips ? db.getTrips() : []);
              if (fee.atLimit) {
                if (effKey && idempotencyService.abortResponse) { try { await idempotencyService.abortResponse(effKey); } catch (_) {} }
                return sendJson(403, { success: false, error: { code: 'SERVICE_FEE_LIMIT', message: 'You owe Vaayu ₹' + fee.owed + ' in service fee, the most allowed (₹' + fee.limit + '). Pay it to take cash orders again.' }, service_fee_owed: fee.owed, service_fee_limit: fee.limit });
              }
            }
          }
          let cancelQuote = null;
          const tripBefore = (action === 'cancel' || action === 'confirm-pickup' || action === 'complete') ? db.getTripById(orderId) : null;
          if (action === 'cancel' && authenticatedActor.type === 'CUSTOMER' && tripBefore) {
            cancelQuote = orderPolicy.customerCancellationQuote(tripBefore, { reasonCode: data.reasonCode || null, approachKm: await approachKmFor(tripBefore) });
            if (!cancelQuote.allowed) {
              if (effKey && idempotencyService.abortResponse) { try { await idempotencyService.abortResponse(effKey); } catch (_) {} }
              return sendJson(400, { success: false, error: { code: 'CANCEL_NOT_ALLOWED', message: cancelQuote.why } });
            }
          }
          const reasonLabel = data.reasonCode ? (orderPolicy.CUSTOMER_CANCEL_REASONS.find(r => r.code === data.reasonCode) || {}).label : null;
          const result = await deliveryStateMachine.transition(orderId, targetState, defaultActor, { idempotencyKey: effKey, reason: action === 'return-to-sender' ? (data.reasonCode || reason) : (reason || reasonLabel || undefined), otp, expectedVersion, metadata, proof });
          if (result.success && (action === 'confirm-pickup' || action === 'complete') && tripBefore) {
            // Loading / unloading time beyond the free allowance for this vehicle.
            const saved = db.getTripById(orderId);
            const arrivedState = action === 'complete' ? 'DRIVER_AT_DROPOFF' : 'DRIVER_AT_PICKUP';
            const arrivedAt = Date.parse(saved?.milestones?.[arrivedState] || '');
            const w = orderPolicy.waitingCharge(saved?.vehicleId, Number.isFinite(arrivedAt) ? arrivedAt : null, Date.now());
            if (saved) {
              saved.waitingCharges = { ...(saved.waitingCharges || {}), [action === 'complete' ? 'drop' : 'pickup']: w };
              saved.waitingCharges.totalRupees = Number(saved.waitingCharges.pickup?.rupees || 0) + Number(saved.waitingCharges.drop?.rupees || 0);
              db.saveTrip?.(saved);
              result.waitingCharges = saved.waitingCharges;
            }
            // Final bill: real waiting (pickup, drop, stops) and, if the stops changed, the real route.
            // Never below the quote, never above 1.75x it. Cash: the driver collects the final amount.
            // Wallet: the quote is settled as paid; the extra becomes a due on the customer's next booking
            // and the driver's share of it is credited to him now.
            if (action === 'complete' && saved && !result.duplicate && !(saved.fareBreakdown && saved.fareBreakdown.finalBill)) {
              try {
                const { computeFinalBill } = require('../services/pricing/finalBill');
                const { calculateRoute } = require('../services/routingService');
                const drvId = saved.driver?.id || saved.driver?.userId;
                let history = [];
                if (drvId && driverLocationService.getDriverHistory) { try { history = await driverLocationService.getDriverHistory(drvId, orderId) || []; } catch (_) { history = []; } }
                const bill = await computeFinalBill(saved, { history, calculateRoute });
                if (bill.applied) {
                  const extraTip = Number(saved.fareBreakdown.driverTip || 0) + Number(saved.fareBreakdown.previousCancellationFee || 0);
                  const wallet = hasLedgerPayment(saved);
                  if (wallet) {
                    saved.fareBreakdown = { ...saved.fareBreakdown, finalBill: { ...bill.breakdown.finalBill, collectedAs: 'NEXT_BOOKING_DUE' } };
                    if (saved.customerId) db.addCustomerDue?.(saved.customerId, { orderId, rupees: bill.extra, reason: 'Extra waiting or route on your last order' });
                    if (drvId && bill.extraDriverFare > 0) db.addDriverAdjustment?.(drvId, { orderId, rupees: bill.extraDriverFare, kind: 'FINAL_BILL_EXTRA' });
                  } else {
                    saved.fareBreakdown = { ...bill.breakdown, finalBill: { ...bill.breakdown.finalBill, collectedAs: 'CASH' } };
                    saved.totalFare = Math.round((bill.finalFare + extraTip) * 100) / 100;
                  }
                  db.saveTrip?.(saved);
                  result.finalBill = saved.fareBreakdown.finalBill;
                  for (const k of ['trip', 'order']) { if (result[k] && typeof result[k] === 'object') { result[k].fareBreakdown = saved.fareBreakdown; result[k].totalFare = saved.totalFare; } }
                }
              } catch (_) { /* the quoted fare stands */ }
            }
          }
          if (result.success && action === 'cancel' && cancelQuote) {
            const saved = db.getTripById(orderId);
            const record = { by: 'CUSTOMER', reasonCode: data.reasonCode || null, reason: reason || reasonLabel || null, feeRupees: cancelQuote.feeRupees, free: cancelQuote.free, approachKm: cancelQuote.approachKm ?? null, why: cancelQuote.why, at: new Date().toISOString() };
            if (saved) { saved.cancellation = record; db.saveTrip?.(saved); }
            result.cancellation = record;
            for (const k of ['trip', 'order']) { if (result[k] && typeof result[k] === 'object') result[k].cancellation = record; }
            const tripDriverId = tripBefore.driver?.id || tripBefore.driver?.userId;
            // A free cancellation that blames the driver (not responding, asked for more money, asked
            // the customer to cancel) opens a ticket so the operations team can check it with him.
            const reasonRule = orderPolicy.CUSTOMER_CANCEL_REASONS.find((r) => r.code === data.reasonCode);
            if (reasonRule && reasonRule.review && db.createSupportTicket) {
              try {
                const driverName = tripBefore.driver?.name || 'the driver';
                db.createSupportTicket({ customerId: tripBefore.customerId || req.user?.id || null, customerName: tripBefore.customerName, customerPhone: tripBefore.customerPhone, tripId: orderId, category: 'Driver complaint', subject: `Customer cancelled free: ${reasonRule.label} (${driverName})` });
              } catch (_) {}
            }
            if (cancelQuote.feeRupees > 0) {
              db.addCustomerDue?.(tripBefore.customerId || req.user.id, { orderId, rupees: cancelQuote.feeRupees, reason: 'Cancellation fee' });
              if (tripDriverId) db.addDriverAdjustment?.(tripDriverId, { orderId, rupees: Math.round(cancelQuote.feeRupees * orderPolicy.DRIVER_SHARE_OF_FEE), kind: 'CANCELLATION_COMPENSATION' });
            }
            if (tripDriverId && !['CREATED', 'SEARCHING_DRIVER', 'DRIVER_ASSIGNED'].includes(tripBefore.status)) {
              if (db.updateDriverProfile) db.updateDriverProfile(tripDriverId, { status: 'ONLINE' });
              if (driverLocationService.setDriverAvailability) { try { await driverLocationService.setDriverAvailability(tripDriverId, true); } catch (_) {} }
            }
          }
          if (result.success && (action === 'complete' || action === 'confirm-pickup') && otp) {
            try { otpService.markTripOtpVerified(orderId, otp); } catch (_) {}
          }
          if (result.success && action === 'accept' && req.user.role === 'DRIVER' && dispatchService.handleDriverAccept) {
            const profile = (db.getDrivers?.() || []).find(driver => driver.userId === req.user.id || driver.id === req.user.id);
            if (profile) await dispatchService.handleDriverAccept(orderId, profile.id);
          }

          if (result.success && action === 'returned') {
            const returned = await settleReturnedTrip({ db, paymentService, orderId });
            if (returned.settled) {
              result.paymentSettlement = returned.paymentSettlement;
              result.driverEarnings = returned.driverEarnings;
              for (const k of ['trip', 'order']) { if (result[k] && typeof result[k] === 'object') result[k].driverEarnings = returned.driverEarnings; }
            }
            // The state machine frees the driver; a late repeat of this request must not touch his status.
            if (!result.duplicate) {
              const drvId = (db.getTripById?.(orderId) || {}).driver?.id;
              if (drvId && driverLocationService.setDriverAvailability) { try { await driverLocationService.setDriverAvailability(drvId, true); } catch (_) {} }
            }
          }

          if (result.success && action === 'complete') {
            const completedTrip = db.getTripById ? db.getTripById(orderId) : null;
            const assignedDriverId = completedTrip?.driver?.id || completedTrip?.driver?.userId;
            if (assignedDriverId && hasLedgerPayment(completedTrip)) {
              try {
                const fare = completedTrip?.totalFare ?? completedTrip?.fareBreakdown?.total ?? 0;
                const split = splitTripPaise(completedTrip, Math.round(Number(fare) * 100));
                result.paymentSettlement = await paymentService.settleTrip({ tripId: orderId, driverId: assignedDriverId, amountPaise: split.farePaise, ...(split.byPricing ? { platformCommissionPaise: split.commissionPaise, driverEarningsPaise: split.driverNetPaise } : {}), idempotencyKey: `VAAYU:${orderId}:SETTLEMENT` });
              } catch (error) {
                result.paymentSettlement = { success: false, error: { code: 'SETTLEMENT_EXCEPTION', message: error.message || 'Settlement could not be completed.' } };
              }
            }
            if (req.user.role === 'DRIVER' && db.recordDriverTripCompletion) {
              const profile = (db.getDrivers?.() || []).find(driver => driver.id === assignedDriverId || driver.userId === assignedDriverId);
              if (profile) {
                // Net earnings: what the ledger paid for wallet trips; for cash trips the same split
                // (fare minus platform commission and GST on it) so both are reported alike.
                const settled = result.paymentSettlement && result.paymentSettlement.success ? result.paymentSettlement : null;
                const farePaiseForSplit = Math.round(Number(completedTrip.totalFare ?? completedTrip.fareBreakdown?.total ?? 0) * 100);
                const netPaise = settled && Number.isFinite(Number(settled.driverEarningsPaise)) ? Number(settled.driverEarningsPaise) : splitTripPaise(completedTrip, farePaiseForSplit).driverNetPaise;
                const rec = db.recordDriverTripCompletion(profile.id, orderId, Math.max(0, netPaise) / 100);
                // A repeat keeps the figure recorded the first time.
                const earnings = rec && rec.duplicate && rec.entry ? Number(rec.entry.amount) : Math.max(0, netPaise) / 100;
                // Kept on the order so the driver's completion screen shows the same net figure the offer promised.
                try { if (completedTrip.driverEarnings !== earnings) { completedTrip.driverEarnings = earnings; db.saveTrip?.(completedTrip); } } catch (_) { /* display only */ }
                result.driverEarnings = earnings;
                for (const k of ['trip', 'order']) { if (result[k] && typeof result[k] === 'object') result[k].driverEarnings = earnings; }
                // A Business's own vehicle: the earnings go straight to the Business wallet (once per order).
                if (profile.merchantId && earnings > 0 && db.creditMerchantWallet) { try { db.creditMerchantWallet(profile.merchantId, earnings, { type: 'EARNING', referenceId: orderId, note: profile.vehicleNumber || null }); } catch (_) { /* statement only */ } }
                // The state machine frees the driver; a late repeat of this request must not touch his status
                // (he may already be on his next order).
                if (!result.duplicate) {
                  if (db.updateDriverProfile) db.updateDriverProfile(profile.id, { status: 'ONLINE' });
                  if (driverLocationService.setDriverAvailability) await driverLocationService.setDriverAvailability(profile.id, true);
                }
              }
            }
          }

          if (result.success && action === 'cancel') {
            // An offer still waiting on a driver's screen ends with the order.
            if (dispatchService && dispatchService.clearExistingOffer) { try { await dispatchService.clearExistingOffer(orderId); } catch (_) {} }
            const currentTrip = db.getTripById ? db.getTripById(orderId) : null;
            if (currentTrip && currentTrip.driver && currentTrip.driver.id) {
              const lockInfo = await redisLockManager.getDriverLock(currentTrip.driver.id);
              if (lockInfo && lockInfo.orderId === orderId) await redisLockManager.releaseDriverLock(currentTrip.driver.id, lockInfo.reservationId);
            }
            if (db.releaseMerchantCredit) { try { result.creditRestored = db.releaseMerchantCredit(orderId); } catch (_) {} }
            if (hasLedgerPayment(currentTrip)) {
              try {
                result.paymentRefund = await paymentService.refundTrip({ tripId: orderId, reason: reason || 'Customer Order Cancellation', idempotencyKey: `VAAYU:${orderId}:REFUND` });
              } catch (error) {
                result.paymentRefund = { success: false, error: { code: 'REFUND_EXCEPTION', message: error.message || 'Refund could not be completed.' } };
              }
            }

            const paidTransaction = db.getPaymentForBooking ? db.getPaymentForBooking(orderId) : null;
            let refundRes = { success: false, refundIssued: false, status: 'NOT_APPLICABLE', reason: 'No captured online payment is linked to this booking.' };
            if (paidTransaction?.razorpayPaymentId) {
              try {
                refundRes = await paymentProvider.refundPayment(paidTransaction.razorpayPaymentId, paidTransaction.amount, reason || 'Customer Order Cancellation');
                if (refundRes.refundIssued && db.recordPaymentRefund) db.recordPaymentRefund(paidTransaction.razorpayPaymentId, refundRes);
              } catch (error) {
                refundRes = { success: false, refundIssued: false, status: 'REFUND_FAILED', error: error.message };
              }
            }
            result.refundInfo = refundRes;
            if (paidTransaction?.razorpayPaymentId && refundRes.success === false) result.paymentRefund = { success: false, error: { code: 'PROVIDER_REFUND_FAILED', message: refundRes.error || refundRes.status || 'Provider refund failed.' } };
          }

          const statusCode = result.success ? 200 : 400;
          if (effKey && result.success) await idempotencyService.saveResponse(effKey, orderId, statusCode, result);
          // A rejected command (geofence, OTP, state) must release its idempotency lease so the driver can
          // retry with the same key after fixing the cause, instead of getting 409 until the lease expires.
          else if (effKey && idempotencyService.abortResponse) { try { await idempotencyService.abortResponse(effKey); } catch (_) {} }
          res.writeHead(statusCode, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify(result));
        } catch (error) {
          return handleCommandError(res, idempotencyService, effKey, error);
        }
      });
      return true;
    }

    if (pathname === '/api/orders/audit' && req.method === 'GET') {
      const orderId = parsedUrl.query.orderId;
      if (!orderId) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: false, error: 'orderId query parameter is required' }));
        return true;
      }
      const secPassed = await enforceSecurityChecks(req, res, { requiredRoles: ['CUSTOMER', 'DRIVER', 'ADMIN', 'SUPER_ADMIN', 'FLEET_ADMIN'], targetOrderId: orderId });
      if (!secPassed) return true;
      const logs = deliveryStateMachine.getAuditLogs(orderId);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ success: true, orderId, count: logs.length, auditLogs: logs }));
      return true;
    }

    // While a booking waits for a driver: how many could take it, how many are busy, which other
    // vehicle types have a free driver close by, and how long the search has left.
    if (pathname === '/api/orders/search-status' && req.method === 'GET') {
      const orderId = parsedUrl.query.orderId;
      if (!orderId) { res.writeHead(400, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ success: false, error: 'orderId query parameter is required' })); return true; }
      const secPassed = await enforceSecurityChecks(req, res, { routeName: 'orders:search-status', requiredRoles: ['CUSTOMER', 'ADMIN', 'SUPER_ADMIN', 'DISPATCH_OPERATOR', 'SUPPORT_AGENT'], targetOrderId: orderId });
      if (!secPassed) return true;
      const trip = (db.getTrips() || []).find(t => t.id === orderId);
      if (!trip) { res.writeHead(404, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ success: false, error: 'Order not found.' })); return true; }
      if (trip.status !== DELIVERY_STATES.SEARCHING_DRIVER || !dispatchService || !dispatchService.getSearchStatus) {
        res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
        res.end(JSON.stringify({ success: true, orderId, searching: false, status: trip.status }));
        return true;
      }
      const status = await dispatchService.getSearchStatus(trip);
      res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify({ success: true, searching: true, status: trip.status, ...status }));
      return true;
    }
    return false;
  };
}

module.exports = { createOrderRoutes };