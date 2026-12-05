// Operator dispatch overrides: manual driver assignment, force re-dispatch with decline reset, and operational
// cancellation. Branch logic is moved from server_production.js. Each matched route answers and returns true at once, so
// the router stops here, including when a guard has refused the request. The /api/admin/ prefix is also gated upstream.

const { logger } = require('../services/logger');

function createAdminDispatchRoutes({ db, redisLockManager, dispatchService, websocketService, deliveryStateMachine, enforceSecurityChecks, parseJsonBody, tripCancellationService = null }) {
  const cancellations = tripCancellationService || require('../services/tripCancellationService').createTripCancellationService({ db, deliveryStateMachine, redisLockManager, websocketService });
  return async function handleAdminDispatchRoute(req, res, { pathname }) {
    if (pathname === '/api/admin/dispatch/assign' && req.method === 'POST') {
      const secPassed = await enforceSecurityChecks(req, res, { requiredRoles: ['ADMIN', 'SUPER_ADMIN', 'FLEET_ADMIN', 'DISPATCH_OPERATOR'] });
      if (!secPassed) return true;

      let body = '';
      req.on('data', chunk => { body += chunk; });
      req.on('end', async () => {
        const data = parseJsonBody(res, body);
        if (!data) return;

        const { orderId, driverId, reason, force = false } = data;

        if (!orderId || !driverId) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({ success: false, error: 'orderId and driverId are required' }));
        }

        const trip = db.getTripById(orderId);
        if (!trip) {
          res.writeHead(404, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({ success: false, error: `Trip ${orderId} not found` }));
        }

        if (trip.status === 'DELIVERED' || trip.status === 'CANCELLED' || trip.status === 'FAILED') {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({ success: false, error: `Cannot manually assign a completed or terminal trip in state ${trip.status}` }));
        }

        const dbDrivers = db.getDrivers ? db.getDrivers() : [];
        const driverProf = dbDrivers.find(d => d.id === driverId || d.userId === driverId);
        if (!driverProf) {
          res.writeHead(404, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({ success: false, error: `Driver ${driverId} not found` }));
        }

        const targetDriverId = driverProf.id;

        // Lock safety verification.
        const currentLock = await redisLockManager.getDriverLock(targetDriverId);
        if (currentLock) {
          if (currentLock.orderId !== orderId && !force) {
            res.writeHead(409, { 'Content-Type': 'application/json' });
            return res.end(JSON.stringify({
              success: false,
              error: {
                code: 'DRIVER_LOCKED',
                message: `Driver ${targetDriverId} is currently reserved by order ${currentLock.orderId}`
              }
            }));
          }
          // If the current lock belongs to this order, or force is true, release it first so acquireDriverLock (SET NX) succeeds.
          await redisLockManager.releaseDriverLock(targetDriverId, currentLock.reservationId || currentLock.orderId);
        }

        // Release the previous driver's lock if the order was assigned to a different driver.
        if (trip.driver && (trip.driver.id || trip.driver.userId) !== targetDriverId) {
          await redisLockManager.releaseDriverLock(trip.driver.id || trip.driver.userId, orderId);
        }

        // Acquire the Redis reservation lock for the target driver.
        const lockRes = await redisLockManager.acquireDriverLock(targetDriverId, orderId, 300000);

        const oldStatus = trip.status;
        trip.status = 'DRIVER_ASSIGNED';
        trip.driver = {
          id: driverProf.id,
          userId: driverProf.userId,
          name: driverProf.name,
          phone: driverProf.phone,
          vehicleName: driverProf.vehicleName,
          vehicleNumber: driverProf.vehicleNumber,
          rating: driverProf.rating ?? null, // null = new driver with no ratings yet
          lat: driverProf.currentLat || 17.4850,
          lng: driverProf.currentLng || 78.4041
        };
        trip.assignedAt = new Date().toISOString();
        trip.version = (trip.version || 1) + 1;

        if (!trip.auditTrail) trip.auditTrail = [];
        trip.auditTrail.push({
          timestamp: new Date().toISOString(),
          action: 'AUDIT_ADMIN_MANUAL_ASSIGN',
          operatorId: req.user.id,
          operatorRole: req.user.role,
          driverId: targetDriverId,
          previousStatus: oldStatus,
          newStatus: 'DRIVER_ASSIGNED',
          reason: reason || 'Operator manual driver assignment'
        });

        db.saveTrip(trip);
        if (dispatchService && dispatchService.registerManualOffer) {
          await dispatchService.registerManualOffer(orderId, targetDriverId, lockRes && lockRes.reservationId, 300000);
        }

        // WebSocket and pub/sub broadcast.
        websocketService.broadcastToRoom('fleet:all', 'trip_assigned', { orderId, driverId: targetDriverId, assignedBy: req.user.id });
        websocketService.broadcastToRoom('admin:control_tower', 'operator_action', { action: 'MANUAL_ASSIGN', orderId, driverId: targetDriverId, operatorId: req.user.id });
        websocketService.broadcastToRoom(`driver:${targetDriverId}`, 'dispatch_offer', { tripId: orderId, trip });

        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({
          success: true,
          message: `Driver ${targetDriverId} manually assigned to trip ${orderId} by operator`,
          trip,
          reservation: lockRes
        }));
      });
      return true;
    }

    if (pathname === '/api/admin/dispatch/redispatch' && req.method === 'POST') {
      const secPassed = await enforceSecurityChecks(req, res, { requiredRoles: ['ADMIN', 'SUPER_ADMIN', 'FLEET_ADMIN', 'DISPATCH_OPERATOR'] });
      if (!secPassed) return true;

      let body = '';
      req.on('data', chunk => { body += chunk; });
      req.on('end', async () => {
        const data = parseJsonBody(res, body);
        if (!data) return;

        const { orderId, clearDeclines = true, reason } = data;

        if (!orderId) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({ success: false, error: 'orderId is required' }));
        }

        const trip = db.getTripById(orderId);
        if (!trip) {
          res.writeHead(404, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({ success: false, error: `Trip ${orderId} not found` }));
        }

        if (trip.status === 'DELIVERED' || trip.status === 'CANCELLED' || trip.status === 'FAILED') {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({ success: false, error: `Cannot re-dispatch a completed or terminal trip in state ${trip.status}` }));
        }

        // Lock safety: release the lock of the currently assigned driver, if any.
        if (trip.driver && (trip.driver.id || trip.driver.userId)) {
          await redisLockManager.releaseDriverLock(trip.driver.id || trip.driver.userId, orderId);
        }

        // Clear the decline history if requested.
        if (clearDeclines) {
          if (dispatchService && dispatchService.declinedDrivers) {
            dispatchService.declinedDrivers.delete(orderId);
          }
          await redisLockManager.redis.del(`dispatch:declined:${orderId}`);
        }

        const oldStatus = trip.status;
        trip.driver = null;
        trip.status = 'SEARCHING_DRIVER';
        trip.version = (trip.version || 1) + 1;

        if (!trip.auditTrail) trip.auditTrail = [];
        trip.auditTrail.push({
          timestamp: new Date().toISOString(),
          action: 'AUDIT_ADMIN_REDISPATCH',
          operatorId: req.user.id,
          operatorRole: req.user.role,
          clearDeclines: !!clearDeclines,
          previousStatus: oldStatus,
          newStatus: 'SEARCHING_DRIVER',
          reason: reason || 'Operator force re-dispatch'
        });

        db.saveTrip(trip);

        // Offer the order again right away. Any offer still open is dropped first, and when declines are
        // cleared the drivers who let an offer run out may be offered it again without waiting out their cooldown.
        let redispatch = null;
        if (dispatchService) {
          if (dispatchService.clearExistingOffer) await dispatchService.clearExistingOffer(orderId);
          if (clearDeclines && dispatchService.missedOffers) dispatchService.missedOffers.delete(orderId);
          if (dispatchService.findAndOfferDriver) {
            try { redispatch = await dispatchService.findAndOfferDriver(orderId); } catch (error) {
              logger.error('admin_redispatch_offer_failed', `Re-dispatch of ${orderId} could not offer a driver: ${error.message}`, { orderId });
            }
          }
        }

        // WebSocket and pub/sub broadcast.
        websocketService.broadcastToRoom('fleet:all', 'trip_redispatched', { orderId, clearDeclines: !!clearDeclines, operatorId: req.user.id });
        websocketService.broadcastToRoom('admin:control_tower', 'operator_action', { action: 'FORCE_REDISPATCH', orderId, operatorId: req.user.id });

        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({
          success: true,
          message: `Re-dispatch initiated for trip ${orderId}. Decline history cleared: ${!!clearDeclines}.`,
          clearDeclines: !!clearDeclines,
          offered: !!(redispatch && redispatch.success),
          trip: db.getTripById(orderId) || trip
        }));
      });
      return true;
    }

    if (pathname === '/api/admin/trips/cancel-override' && req.method === 'POST') {
      const secPassed = await enforceSecurityChecks(req, res, { requiredRoles: ['ADMIN', 'SUPER_ADMIN', 'FLEET_ADMIN', 'DISPATCH_OPERATOR'] });
      if (!secPassed) return true;

      let body = '';
      req.on('data', chunk => { body += chunk; });
      req.on('end', async () => {
        const data = parseJsonBody(res, body);
        if (!data) return;

        const { orderId, reason } = data;

        if (!orderId) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({ success: false, error: 'orderId is required' }));
        }

        if (!reason || typeof reason !== 'string' || !reason.trim()) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({ success: false, error: 'Operator cancellation reason is mandatory' }));
        }

        // The state machine must accept the cancellation; the trip is never forced to CANCELLED.
        const result = await cancellations.cancelByStaff(orderId, { operator: req.user, reason, source: 'AUDIT_ADMIN_CANCEL_OVERRIDE' });
        res.writeHead(result.status, { 'Content-Type': 'application/json' });
        if (!result.success) return res.end(JSON.stringify({ success: false, error: result.error }));
        return res.end(JSON.stringify({
          success: true,
          message: `Trip ${orderId} cancelled by VAAYU team`,
          previousStatus: result.previousStatus,
          paymentRefund: result.paymentRefund,
          trip: result.trip
        }));
      });
      return true;
    }

    return false;
  };
}

module.exports = { createAdminDispatchRoutes };
