const db = require('../db/database');
const { driverLocationService } = require('./driverLocationService');
const { websocketService } = require('./websocketService');
const { calcHaversine } = require('./driverLocationStore');
const { redisLockManager } = require('./redisLockManager');
const { metricsService } = require('./metricsService');
const { logger } = require('./logger');
const { DELIVERY_STATES } = require('./deliveryStates');
const orderPolicy = require('./orderPolicy');
const { nextPendingStop, MAX_CODE_TRIES } = require('./tripStops');

const DRIVER_BUSY_STATES = new Set([DELIVERY_STATES.DRIVER_ACCEPTED, DELIVERY_STATES.DRIVER_ARRIVING, DELIVERY_STATES.DRIVER_AT_PICKUP, DELIVERY_STATES.PICKUP_CONFIRMED, DELIVERY_STATES.IN_TRANSIT, DELIVERY_STATES.DRIVER_AT_DROPOFF, DELIVERY_STATES.RETURNING_TO_SENDER]);
const TRIP_FINISHED_STATES = new Set([DELIVERY_STATES.DELIVERED, DELIVERY_STATES.CANCELLED, DELIVERY_STATES.FAILED]);

/** The server, not the phone, decides whether a driver is on a trip: accepted -> ON_TRIP, finished -> ONLINE. */
function syncDriverDuty(trip, nextState) {
  try {
    const driverId = trip && trip.driver && (trip.driver.id || trip.driver.userId);
    if (!driverId || !db.updateDriverProfile) return;
    const profile = (db.getDrivers() || []).find((d) => d.id === driverId || d.userId === driverId);
    if (!profile) return;
    if (DRIVER_BUSY_STATES.has(nextState)) {
      if (profile.status !== 'ON_TRIP') db.updateDriverProfile(profile.id, { status: 'ON_TRIP' });
      return;
    }
    if (TRIP_FINISHED_STATES.has(nextState) && profile.status === 'ON_TRIP') {
      const stillBusy = (db.getTrips() || []).some((t) => t.id !== trip.id && DRIVER_BUSY_STATES.has(t.status) && t.driver && [profile.id, profile.userId].includes(t.driver.id || t.driver.userId));
      if (!stillBusy) db.updateDriverProfile(profile.id, { status: 'ONLINE' });
    }
  } catch (error) {
    logger.warn('driver_duty_sync_failed', error.message, { orderId: trip && trip.id });
  }
}

/** Whether this driver (user id or driver profile id) is the one on the trip. */
function driverOwnsTrip(trip, actorId) {
  const assigned = trip && trip.driver && (trip.driver.id || trip.driver.userId);
  if (!assigned || !actorId) return false;
  if (String(assigned) === String(actorId) || String(trip.driver.userId || '') === String(actorId)) return true;
  const profile = (db.getDrivers ? db.getDrivers() || [] : []).find((d) => d.id === actorId || d.userId === actorId);
  return Boolean(profile && (profile.id === assigned || profile.userId === assigned));
}

const TRANSITION_MATRIX = {
  [DELIVERY_STATES.CREATED]: [DELIVERY_STATES.SEARCHING_DRIVER, DELIVERY_STATES.CANCELLED],
  [DELIVERY_STATES.SEARCHING_DRIVER]: [DELIVERY_STATES.DRIVER_ASSIGNED, DELIVERY_STATES.CANCELLED],
  [DELIVERY_STATES.DRIVER_ASSIGNED]: [DELIVERY_STATES.DRIVER_ACCEPTED, DELIVERY_STATES.SEARCHING_DRIVER, DELIVERY_STATES.CANCELLED],
  [DELIVERY_STATES.DRIVER_ACCEPTED]: [DELIVERY_STATES.DRIVER_ARRIVING, DELIVERY_STATES.SEARCHING_DRIVER, DELIVERY_STATES.CANCELLED],
  [DELIVERY_STATES.DRIVER_ARRIVING]: [DELIVERY_STATES.DRIVER_AT_PICKUP, DELIVERY_STATES.SEARCHING_DRIVER, DELIVERY_STATES.CANCELLED],
  [DELIVERY_STATES.DRIVER_AT_PICKUP]: [DELIVERY_STATES.PICKUP_CONFIRMED, DELIVERY_STATES.SEARCHING_DRIVER, DELIVERY_STATES.CANCELLED],
  [DELIVERY_STATES.PICKUP_CONFIRMED]: [DELIVERY_STATES.IN_TRANSIT, DELIVERY_STATES.CANCELLED],
  [DELIVERY_STATES.IN_TRANSIT]: [DELIVERY_STATES.DRIVER_AT_DROPOFF, DELIVERY_STATES.CANCELLED],
  [DELIVERY_STATES.DRIVER_AT_DROPOFF]: [DELIVERY_STATES.DELIVERED, DELIVERY_STATES.RETURNING_TO_SENDER, DELIVERY_STATES.FAILED, DELIVERY_STATES.CANCELLED],
  // Receiver not there: the parcel goes back; the sender's pickup code closes the order as FAILED (returned).
  [DELIVERY_STATES.RETURNING_TO_SENDER]: [DELIVERY_STATES.FAILED],
  [DELIVERY_STATES.DELIVERED]: [], [DELIVERY_STATES.CANCELLED]: [], [DELIVERY_STATES.FAILED]: []
};
const ACTOR_PERMISSIONS = {
  CUSTOMER: { allowedTransitions: [
    { from: DELIVERY_STATES.CREATED, to: DELIVERY_STATES.CANCELLED }, { from: DELIVERY_STATES.SEARCHING_DRIVER, to: DELIVERY_STATES.CANCELLED },
    { from: DELIVERY_STATES.DRIVER_ASSIGNED, to: DELIVERY_STATES.CANCELLED }, { from: DELIVERY_STATES.DRIVER_ACCEPTED, to: DELIVERY_STATES.CANCELLED },
    // Up to the moment the parcel is handed over; the cancellation fee rules (orderPolicy) decide the cost.
    { from: DELIVERY_STATES.DRIVER_ARRIVING, to: DELIVERY_STATES.CANCELLED }, { from: DELIVERY_STATES.DRIVER_AT_PICKUP, to: DELIVERY_STATES.CANCELLED }
  ]},
  DRIVER: { allowedTransitions: [
    { from: DELIVERY_STATES.DRIVER_ASSIGNED, to: DELIVERY_STATES.DRIVER_ACCEPTED }, { from: DELIVERY_STATES.DRIVER_ASSIGNED, to: DELIVERY_STATES.SEARCHING_DRIVER },
    { from: DELIVERY_STATES.DRIVER_ACCEPTED, to: DELIVERY_STATES.DRIVER_ARRIVING }, { from: DELIVERY_STATES.DRIVER_ARRIVING, to: DELIVERY_STATES.DRIVER_AT_PICKUP },
    { from: DELIVERY_STATES.DRIVER_AT_PICKUP, to: DELIVERY_STATES.PICKUP_CONFIRMED }, { from: DELIVERY_STATES.PICKUP_CONFIRMED, to: DELIVERY_STATES.IN_TRANSIT },
    { from: DELIVERY_STATES.IN_TRANSIT, to: DELIVERY_STATES.DRIVER_AT_DROPOFF }, { from: DELIVERY_STATES.DRIVER_AT_DROPOFF, to: DELIVERY_STATES.DELIVERED },
    { from: DELIVERY_STATES.DRIVER_AT_DROPOFF, to: DELIVERY_STATES.FAILED },
    { from: DELIVERY_STATES.DRIVER_AT_DROPOFF, to: DELIVERY_STATES.RETURNING_TO_SENDER }, { from: DELIVERY_STATES.RETURNING_TO_SENDER, to: DELIVERY_STATES.FAILED },
    // A driver who cannot do an accepted order hands it back (re-dispatched), or ends it when the sender is at fault.
    { from: DELIVERY_STATES.DRIVER_ACCEPTED, to: DELIVERY_STATES.SEARCHING_DRIVER }, { from: DELIVERY_STATES.DRIVER_ARRIVING, to: DELIVERY_STATES.SEARCHING_DRIVER },
    { from: DELIVERY_STATES.DRIVER_AT_PICKUP, to: DELIVERY_STATES.SEARCHING_DRIVER }, { from: DELIVERY_STATES.DRIVER_AT_PICKUP, to: DELIVERY_STATES.CANCELLED }
  ]},
  SYSTEM: { allowedTransitions: [
    { from: DELIVERY_STATES.CREATED, to: DELIVERY_STATES.SEARCHING_DRIVER }, { from: DELIVERY_STATES.SEARCHING_DRIVER, to: DELIVERY_STATES.DRIVER_ASSIGNED },
    { from: DELIVERY_STATES.DRIVER_ASSIGNED, to: DELIVERY_STATES.SEARCHING_DRIVER }, { from: DELIVERY_STATES.DRIVER_ACCEPTED, to: DELIVERY_STATES.DRIVER_ARRIVING },
    { from: DELIVERY_STATES.PICKUP_CONFIRMED, to: DELIVERY_STATES.IN_TRANSIT }
  ]},
  ADMIN: { allowedTransitions: [
    { from: DELIVERY_STATES.CREATED, to: DELIVERY_STATES.CANCELLED }, { from: DELIVERY_STATES.SEARCHING_DRIVER, to: DELIVERY_STATES.CANCELLED },
    { from: DELIVERY_STATES.DRIVER_ASSIGNED, to: DELIVERY_STATES.CANCELLED }, { from: DELIVERY_STATES.DRIVER_ACCEPTED, to: DELIVERY_STATES.CANCELLED },
    { from: DELIVERY_STATES.DRIVER_ARRIVING, to: DELIVERY_STATES.CANCELLED }, { from: DELIVERY_STATES.DRIVER_AT_PICKUP, to: DELIVERY_STATES.CANCELLED },
    { from: DELIVERY_STATES.PICKUP_CONFIRMED, to: DELIVERY_STATES.CANCELLED }, { from: DELIVERY_STATES.IN_TRANSIT, to: DELIVERY_STATES.CANCELLED },
    { from: DELIVERY_STATES.DRIVER_AT_DROPOFF, to: DELIVERY_STATES.CANCELLED }, { from: DELIVERY_STATES.DRIVER_AT_DROPOFF, to: DELIVERY_STATES.FAILED }, { from: DELIVERY_STATES.RETURNING_TO_SENDER, to: DELIVERY_STATES.FAILED }
  ]}
};

class DeliveryStateMachine {
  constructor() { this.tripLocks = new Map(); this.idempotencyCache = new Map(); this.MAX_IDEMPOTENCY_ENTRIES = 1000; this.PICKUP_GEOFENCE_RADIUS_METERS = 300; this.DROPOFF_GEOFENCE_RADIUS_METERS = 300; }
  async withTripLock(tripId, fn) {
    while (this.tripLocks.get(tripId)) await new Promise(r => setTimeout(r, 10));
    this.tripLocks.set(tripId, true);
    const distributedLock = await redisLockManager.acquireTripLock(tripId, 30000);
    if (!distributedLock.success) { this.tripLocks.delete(tripId); return { success: false, error: { code: 'TRIP_COMMAND_CONFLICT', message: 'Another backend instance is already processing this trip. Retry the command.' } }; }
    try { return await fn(); } finally { await redisLockManager.releaseTripLock(distributedLock).catch(() => {}); this.tripLocks.delete(tripId); }
  }
  canTransition(currentState, nextState) { return (TRANSITION_MATRIX[currentState] || []).includes(nextState); }
  isActorAuthorized(actorType, currentState, nextState) { const actorConfig = ACTOR_PERMISSIONS[actorType]; return Boolean(actorConfig && actorConfig.allowedTransitions.some(t => t.from === currentState && t.to === nextState)); }
  async verifyGeofence(driverId, targetLat, targetLng, radiusMeters) {
    const driverState = await driverLocationService.getDriverState(driverId);
    if (!driverState || !driverState.lat || !driverState.lng) return { verified: false, reason: 'Driver location telemetry unavailable' };
    const distanceMeters = Math.round(calcHaversine(driverState.lat, driverState.lng, targetLat, targetLng) * 1000);
    if (distanceMeters > radiusMeters) return { verified: false, reason: `You are ${distanceMeters >= 1000 ? (distanceMeters / 1000).toFixed(1) + ' km' : distanceMeters + ' m'} from this stop. Get within ${radiusMeters} m of it to continue.`, distanceMeters };
    return { verified: true, distanceMeters };
  }
  /** The driver is at the next extra stop: confirm it. Stops are done in order, only after pickup, and only at the place. */
  async completeStop(tripId, stopId, actor, metadata = {}, otp = null) {
    const actorType = actor?.type || 'SYSTEM'; const actorId = actor?.id || 'SYSTEM';
    return this.withTripLock(tripId, async () => {
      const trip = db.getTripById(tripId);
      if (!trip) return { success: false, error: { code: 'ORDER_NOT_FOUND', message: `Trip ${tripId} not found` } };
      if (actorType === 'DRIVER' && !driverOwnsTrip(trip, actorId)) return { success: false, error: { code: 'UNAUTHORIZED_TRANSITION', message: 'This order is not assigned to you.' } };
      if (actorType !== 'DRIVER' && actorType !== 'ADMIN') return { success: false, error: { code: 'UNAUTHORIZED_TRANSITION', message: 'Only the driver can confirm a stop.' } };
      if (![DELIVERY_STATES.PICKUP_CONFIRMED, DELIVERY_STATES.IN_TRANSIT].includes(trip.status)) return { success: false, error: { code: 'INVALID_STATE_TRANSITION', message: 'Extra stops are done after the parcel is picked up and before the final drop.' } };
      const stops = Array.isArray(trip.intermediateStops) ? trip.intermediateStops : [];
      const stop = stops.find(x => x.id === stopId);
      if (!stop) return { success: false, error: { code: 'STOP_NOT_FOUND', message: 'That stop is not on this order.' } };
      if (stop.status === 'DONE') return { success: true, trip: { ...trip, deliveryOtp: undefined }, duplicate: true };
      const next = nextPendingStop(trip);
      if (!next || next.id !== stop.id) return { success: false, error: { code: 'STOP_OUT_OF_ORDER', message: `Do the stops in order. Next: ${next ? next.address : 'none'}.` } };
      if (actorType === 'DRIVER') {
        const gf = await this.verifyGeofence(trip.driver?.id || actorId, stop.lat, stop.lng, this.DROPOFF_GEOFENCE_RADIUS_METERS);
        if (!gf.verified) return { success: false, error: { code: 'GEOFENCE_VALIDATION_FAILED', message: gf.reason } };
      }
      if (stop.stopOtp) {
        if ((stop.otpTries || 0) >= MAX_CODE_TRIES) return { success: false, error: { code: 'OTP_LOCKED', message: 'Too many wrong codes for this stop. Ask support for help.' } };
        if (!otp || String(otp).trim() !== String(stop.stopOtp).trim()) {
          stop.otpTries = (stop.otpTries || 0) + 1; db.saveTrip(trip);
          return { success: false, error: { code: 'OTP_VERIFICATION_FAILED', message: 'Wrong stop code. Ask the person at this stop for the 4-digit code.' } };
        }
      }
      stop.status = 'DONE'; stop.doneAt = new Date().toISOString();
      trip.milestones = { ...(trip.milestones || {}), [`STOP_${stop.id}`]: stop.doneAt };
      trip.version = (trip.version || 1) + 1;
      db.saveTrip(trip);
      try { const payload = { tripId, stopId: stop.id, intermediateStops: stops.map(({ stopOtp, ...rest }) => rest) }; await websocketService.broadcastToRoom(`trip:${tripId}`, 'delivery:stop_done', payload); if (trip.customerId) await websocketService.broadcastToRoom(`customer:${trip.customerId}`, 'delivery:stop_done', payload); } catch (_) { /* live update is best effort */ }
      const out = { ...trip, intermediateStops: stops.map(({ stopOtp, ...rest }) => rest) }; delete out.deliveryOtp;
      return { success: true, trip: out };
    });
  }
  async transition(tripId, nextState, actor, options = {}) {
    const { idempotencyKey = null, reason = null, otp = null, expectedVersion = null, metadata = {}, proof = null } = options;
    const actorType = actor?.type || 'SYSTEM'; const actorId = actor?.id || 'SYSTEM';
    // Cached results are keyed by trip, target state and caller too: a key reused by someone else, or for
    // another trip, must never return that other command's result.
    const cacheKey = idempotencyKey ? `${tripId}|${nextState}|${actorType}|${actorId}|${idempotencyKey}` : null;
    if (cacheKey && this.idempotencyCache.has(cacheKey)) return this.idempotencyCache.get(cacheKey);
    return this.withTripLock(tripId, async () => {
      const trip = db.getTripById(tripId);
      if (!trip) return { success: false, error: { code: 'ORDER_NOT_FOUND', message: `Trip ${tripId} not found` } };
      const currentState = trip.status || DELIVERY_STATES.CREATED;
      if (currentState === nextState) {
        // A repeat of a step already taken is fine, but only for someone allowed to take it: another driver
        // "accepting" an order this driver already accepted must not be told it worked.
        const mayRepeat = actorType === 'ADMIN' || Object.values(ACTOR_PERMISSIONS[actorType]?.allowedTransitions || []).some(t => t.to === nextState);
        if (!mayRepeat || (actorType === 'DRIVER' && !driverOwnsTrip(trip, actorId))) return { success: false, error: { code: 'UNAUTHORIZED_TRANSITION', message: `Order ${tripId} is already ${currentState}` } };
        const duplicateTrip = { ...trip }; delete duplicateTrip.deliveryOtp;
        const dupResult = { success: true, trip: duplicateTrip, duplicate: true };
        if (cacheKey) this.cacheIdempotency(cacheKey, dupResult); return dupResult;
      }
      if ([DELIVERY_STATES.DELIVERED, DELIVERY_STATES.CANCELLED, DELIVERY_STATES.FAILED].includes(currentState)) return { success: false, error: { code: 'ORDER_ALREADY_TERMINAL', message: `Order ${tripId} is already in terminal state: ${currentState}` } };
      if (!this.canTransition(currentState, nextState)) return { success: false, error: { code: 'INVALID_STATE_TRANSITION', message: `Cannot transition order from ${currentState} to ${nextState}` } };
      if (!this.isActorAuthorized(actorType, currentState, nextState)) return { success: false, error: { code: 'UNAUTHORIZED_TRANSITION', message: `Actor ${actorType} is not authorized for transition ${currentState} -> ${nextState}` } };
      const currentVersion = trip.version || 1;
      if (expectedVersion !== null && expectedVersion !== currentVersion) return { success: false, error: { code: 'CONCURRENCY_CONFLICT', message: `Version conflict: Expected version ${expectedVersion}, found ${currentVersion}` } };
      if (nextState === DELIVERY_STATES.DRIVER_AT_PICKUP && actorType === 'DRIVER') { const gf = await this.verifyGeofence(trip.driver?.id || actorId, trip.pickupLat, trip.pickupLng, this.PICKUP_GEOFENCE_RADIUS_METERS); if (!gf.verified) return { success: false, error: { code: 'GEOFENCE_VALIDATION_FAILED', message: gf.reason } }; }
      if (nextState === DELIVERY_STATES.PICKUP_CONFIRMED && (!otp || !trip.pickupOtp || String(otp).trim() !== String(trip.pickupOtp).trim())) return { success: false, error: { code: 'OTP_VERIFICATION_FAILED', message: 'Invalid Goods Pickup Verification OTP' } };
      if (nextState === DELIVERY_STATES.DRIVER_AT_DROPOFF && actorType === 'DRIVER') { const left = nextPendingStop(trip); if (left) return { success: false, error: { code: 'STOPS_PENDING', message: `Finish your extra stops first. Next: ${left.type === 'PICKUP' ? 'pick up at' : 'drop at'} ${left.address}.` } }; }
      if (nextState === DELIVERY_STATES.DRIVER_AT_DROPOFF && actorType === 'DRIVER') { const gf = await this.verifyGeofence(trip.driver?.id || actorId, trip.dropLat, trip.dropLng, this.DROPOFF_GEOFENCE_RADIUS_METERS); if (!gf.verified) return { success: false, error: { code: 'GEOFENCE_VALIDATION_FAILED', message: gf.reason } }; }
      if (nextState === DELIVERY_STATES.RETURNING_TO_SENDER) { const chk = orderPolicy.returnStartCheck(trip, { reasonCode: reason }); if (!chk.ok) return { success: false, error: { code: chk.waitLeftSec ? 'RETURN_WAIT_REQUIRED' : 'RETURN_NOT_ALLOWED', message: chk.error, waitLeftSec: chk.waitLeftSec || 0 } }; }
      if (currentState === DELIVERY_STATES.RETURNING_TO_SENDER && nextState === DELIVERY_STATES.FAILED && actorType === 'DRIVER') {
        if (!otp || !trip.pickupOtp || String(otp).trim() !== String(trip.pickupOtp).trim()) return { success: false, error: { code: 'OTP_VERIFICATION_FAILED', message: 'Wrong code. Ask the sender for their pickup code.' } };
        const gf = await this.verifyGeofence(trip.driver?.id || actorId, trip.pickupLat, trip.pickupLng, this.PICKUP_GEOFENCE_RADIUS_METERS); if (!gf.verified) return { success: false, error: { code: 'GEOFENCE_VALIDATION_FAILED', message: gf.reason } };
      }
      if (nextState === DELIVERY_STATES.DELIVERED && (!otp || !trip.deliveryOtp || String(otp).trim() !== String(trip.deliveryOtp).trim())) return { success: false, error: { code: 'OTP_VERIFICATION_FAILED', message: 'Invalid Delivery OTP' } };
      const newVersion = currentVersion + 1; const updatedAt = new Date().toISOString(); trip.status = nextState; trip.version = newVersion; trip.updatedAt = updatedAt;
      // When each step happened: cancellation windows, lateness and waiting charges are measured from these.
      trip.milestones = { ...(trip.milestones || {}), [nextState]: updatedAt };
      if (nextState === DELIVERY_STATES.DRIVER_ASSIGNED && metadata.assignedDriver) {
        const d = metadata.assignedDriver; trip.driver = { id: d.driverId || d.id || d.userId, userId: d.userId || null, name: d.driverName || d.name || null, phone: d.phone || null, vehicleNumber: d.vehicleNumber || null, rating: (d.rating === null || d.rating === undefined || d.rating === '') ? null : Number(d.rating), currentLat: d.lat ?? null, currentLng: d.lng ?? null };
        trip.driverReservationId = metadata.reservationId || null; trip.offerExpiresAt = metadata.offerExpiresAt || null;
        // The pickup time promised to the customer; a driver far past it makes cancelling free.
        if (Number.isFinite(Number(d.etaMin)) && Number(d.etaMin) > 0) trip.promisedPickupEtaMin = Math.ceil(Number(d.etaMin));
      }
      if (nextState === DELIVERY_STATES.SEARCHING_DRIVER && currentState !== DELIVERY_STATES.CREATED) {
        // The offer ended (declined, timed out, rejected): the order has no driver until the next match.
        if (trip.driver) trip.previousDriverIds = [...new Set([...(trip.previousDriverIds || []), trip.driver.id || trip.driver.userId].filter(Boolean))];
        trip.driver = null; trip.driverReservationId = null; trip.offerExpiresAt = null;
      }
      if (nextState === DELIVERY_STATES.RETURNING_TO_SENDER) { trip.returnToSender = orderPolicy.returnPlan(trip, reason, new Date(updatedAt)); }
      if (nextState === DELIVERY_STATES.FAILED) { trip.failedAt = updatedAt; if (currentState === DELIVERY_STATES.RETURNING_TO_SENDER && trip.returnToSender) { trip.returnToSender = { ...trip.returnToSender, returnedAt: updatedAt }; trip.failureReason = `Returned to sender: ${trip.returnToSender.reasonLabel}`; } else trip.failureReason = reason || null; }
      if (nextState === DELIVERY_STATES.DELIVERED) { trip.completedAt = updatedAt; trip.proofOfDelivery = { otpVerified: true, podPhotoUrl: (proof && proof.podPhotoUrl) || null, receiverName: proof && typeof proof.receiverName === 'string' ? proof.receiverName.trim().slice(0, 120) || null : null, capturedAt: updatedAt, capturedBy: actorId }; }
      else if (nextState === DELIVERY_STATES.CANCELLED) { trip.cancelledAt = updatedAt; trip.cancelReason = reason || 'User requested cancellation'; }
      const databaseStore = db.getDb(); const dbTrip = databaseStore.trips.find(t => t.id === tripId); if (!dbTrip) return { success: false, error: { code: 'TRIP_NOT_FOUND', message: 'Trip disappeared during transition' } }; Object.assign(dbTrip, trip);
      // Returned to sender on a wallet order: the return charge is owed on the customer's next booking.
      // Written in the same save as the status, so both are stored together or not at all.
      if (nextState === DELIVERY_STATES.FAILED && currentState === DELIVERY_STATES.RETURNING_TO_SENDER && trip.returnToSender && trip.returnToSender.addedToNextBooking > 0 && trip.customerId) {
        if (!databaseStore.customer_dues) databaseStore.customer_dues = [];
        if (!databaseStore.customer_dues.some(d => d.orderId === tripId && d.customerId === trip.customerId)) databaseStore.customer_dues.push({ id: `DUE_${require('crypto').randomUUID()}`, customerId: trip.customerId, orderId: tripId, rupees: Math.round(trip.returnToSender.addedToNextBooking), reason: 'Return charge (parcel returned to sender)', createdAt: updatedAt, collectedOnOrderId: null });
      }
      // A cancelled order never charged the earlier cancellation fee it was carrying: that fee is owed again on the next booking.
      if (nextState === DELIVERY_STATES.CANCELLED) orderPolicy.reopenDuesCollectedOn(databaseStore.customer_dues, tripId);
      const auditLogRecord = { id: `AUDIT_${Date.now()}_${Math.floor(Math.random() * 1000)}`, orderId: tripId, fromState: currentState, toState: nextState, actorType, actorId, version: newVersion, idempotencyKey, reason: reason || null, timestamp: Date.now(), isoTime: updatedAt, metadata };
      if (!databaseStore.delivery_audit_logs) databaseStore.delivery_audit_logs = []; databaseStore.delivery_audit_logs.push(auditLogRecord); db.saveDb(databaseStore);
      try { await db.waitForCommit(); } catch (error) { logger.error('delivery_transition_persistence_failed', `Order ${tripId} transition was not durably committed`, { orderId: tripId, fromState: currentState, toState: nextState, version: newVersion, error: error.message }); return { success: false, error: { code: 'PERSISTENCE_COMMIT_FAILED', message: 'Delivery state transition could not be durably committed. Retry the same command.' } }; }
      syncDriverDuty(dbTrip, nextState);
      const statePayload = { orderId: tripId, fromState: currentState, toState: nextState, actorType, version: newVersion, driverId: trip.driver ? trip.driver.id : null, timestamp: Date.now() };
      await websocketService.broadcastToRoom(`trip:${tripId}`, 'delivery:state_changed', statePayload);
      const city = (trip.city || 'hyderabad').toLowerCase(); await websocketService.broadcastToRoom(`fleet:${city}`, 'delivery:state_changed', statePayload);
      if (trip.customerId) await websocketService.broadcastToRoom(`customer:${trip.customerId}`, 'delivery:state_changed', statePayload);
      // The driver app listens on its own driver room, not the trip room: a change made by the customer or
      // VAAYU (cancel, edit) must reach the driver there, or the driver keeps going to a dead order.
      const driverRooms = new Set([trip.driver && trip.driver.id, trip.driver && trip.driver.userId].filter(Boolean).map(id => `driver:${id}`));
      for (const room of driverRooms) await websocketService.broadcastToRoom(room, 'delivery:state_changed', statePayload);
      const merchantRoomId = trip.merchantId || trip.merchant_id;
      if (merchantRoomId) await websocketService.broadcastToRoom(`tenant:${merchantRoomId}`, 'delivery:state_changed', statePayload);
      metricsService.increment('delivery_transition_total'); if (nextState === DELIVERY_STATES.CREATED) metricsService.increment('orders_created_total'); if (nextState === DELIVERY_STATES.DELIVERED) metricsService.increment('orders_completed_total'); if (nextState === DELIVERY_STATES.CANCELLED) metricsService.increment('orders_cancelled_total'); if (nextState === DELIVERY_STATES.FAILED) metricsService.increment('orders_failed_total');
      logger.info('delivery_state_transition', `Order ${tripId} transitioned ${currentState} -> ${nextState}`, { orderId: tripId, fromState: currentState, toState: nextState, actorType, version: newVersion, service: 'state_machine' });
      const responseTrip = { ...dbTrip }; delete responseTrip.deliveryOtp;
      const finalResult = { success: true, trip: responseTrip, auditLog: auditLogRecord }; if (cacheKey) this.cacheIdempotency(cacheKey, finalResult); return finalResult;
    });
  }
  cacheIdempotency(key, result) { this.idempotencyCache.set(key, result); if (this.idempotencyCache.size > this.MAX_IDEMPOTENCY_ENTRIES) this.idempotencyCache.delete(this.idempotencyCache.keys().next().value); }
  getAuditLogs(tripId) { const logs = db.getDb().delivery_audit_logs || []; return logs.filter(l => l.orderId === tripId); }
}
const deliveryStateMachine = new DeliveryStateMachine();
module.exports = { DELIVERY_STATES, TRANSITION_MATRIX, ACTOR_PERMISSIONS, DeliveryStateMachine, deliveryStateMachine };
