'use strict';
// One way for VAAYU staff to cancel a trip: the delivery state machine must accept the cancellation (nothing is
// marked CANCELLED behind its back), then the driver is released, a wallet payment held for the trip is returned
// to the customer, and the customer, driver and control tower are told.

const TERMINAL = new Set(['DELIVERED', 'CANCELLED', 'FAILED']);

function createTripCancellationService({ db, deliveryStateMachine, redisLockManager, websocketService, paymentService = null, driverLocationService = null }) {
  const payments = () => paymentService || require('./ledger/paymentIntegrationService').paymentIntegrationService;
  const hasWalletPayment = (trip) => {
    const method = String(trip?.paymentInfo?.paymentMethod || '').trim().toUpperCase();
    return method === 'WALLET' || trip?.paymentInfo?.provider === 'VAAYU_WALLET';
  };
  const broadcast = (room, event, data) => { try { websocketService && websocketService.broadcastToRoom(room, event, data); } catch (_) {} };

  async function cancelByStaff(orderId, { operator, reason, source = 'ADMIN_CANCEL' }) {
    const cleanReason = String(reason || '').trim();
    if (!orderId) return { success: false, status: 400, error: 'orderId is required' };
    if (!cleanReason) return { success: false, status: 400, error: 'A cancellation reason is required.' };
    const trip = db.getTripById ? db.getTripById(orderId) : null;
    if (!trip) return { success: false, status: 404, error: `Trip ${orderId} not found` };
    if (TERMINAL.has(trip.status)) return { success: false, status: 409, error: `Trip is already ${trip.status}.` };

    const previousStatus = trip.status;
    const driverId = trip.driver?.id || trip.driver?.userId || trip.driverId || null;
    const result = await deliveryStateMachine.transition(orderId, 'CANCELLED', { type: 'ADMIN', id: operator.id }, { reason: cleanReason, idempotencyKey: `staff-cancel:${orderId}` });
    if (!result || !result.success) {
      return { success: false, status: 409, error: result?.error?.message || 'The trip could not be cancelled in its current state.' };
    }

    if (driverId && redisLockManager) {
      try {
        const lock = await redisLockManager.getDriverLock(driverId);
        if (lock && lock.orderId === orderId) await redisLockManager.releaseDriverLock(driverId, lock.reservationId);
      } catch (_) {}
      try {
        const profile = (db.getDrivers ? db.getDrivers() : []).find(d => d.id === driverId || d.userId === driverId);
        if (profile && db.updateDriverProfile && profile.status === 'ON_TRIP') db.updateDriverProfile(profile.id, { status: 'ONLINE' });
        if (profile && driverLocationService && driverLocationService.setDriverAvailability) await driverLocationService.setDriverAvailability(profile.id, true);
      } catch (_) {}
    }

    const saved = db.getTripById(orderId) || trip;
    saved.cancelledBy = operator.id;
    saved.cancellationReason = cleanReason;
    if (!saved.auditTrail) saved.auditTrail = [];
    saved.auditTrail.push({ timestamp: new Date().toISOString(), action: source, operatorId: operator.id, operatorRole: operator.role, previousStatus, newStatus: 'CANCELLED', reason: cleanReason });
    if (db.saveTrip) db.saveTrip(saved);

    if (db.releaseMerchantCredit) { try { db.releaseMerchantCredit(orderId); } catch (_) {} }
    let paymentRefund = null;
    if (hasWalletPayment(saved)) {
      try {
        paymentRefund = await payments().refundTrip({ tripId: orderId, reason: cleanReason, idempotencyKey: `VAAYU:${orderId}:REFUND` });
      } catch (error) {
        paymentRefund = { success: false, error: { code: 'REFUND_EXCEPTION', message: error.message || 'Refund could not be completed.' } };
      }
    }

    const notice = { orderId, reason: cleanReason, cancelledBy: 'VAAYU team' };
    broadcast('fleet:all', 'trip_cancelled', notice);
    broadcast('admin:control_tower', 'operator_action', { action: source, orderId, operatorId: operator.id });
    if (saved.customerId) broadcast(`customer:${saved.customerId}`, 'trip_cancelled', notice);
    if (driverId) broadcast(`driver:${driverId}`, 'trip_cancelled', notice);
    return { success: true, status: 200, trip: saved, previousStatus, paymentRefund };
  }

  return { cancelByStaff };
}

module.exports = { createTripCancellationService };
