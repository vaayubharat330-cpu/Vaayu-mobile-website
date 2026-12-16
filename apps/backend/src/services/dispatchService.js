const { maxPickupKm } = require('./vehicleLimits');
const db = require('../db/database');
const fleetGst = require('./businessFleetGst');
const { driverLocationService } = require('./driverLocationService');
const { deliveryStateMachine, DELIVERY_STATES } = require('./deliveryStateMachine');
const { websocketService } = require('./websocketService');
const { calcHaversine } = require('./driverLocationStore');
const { routingService } = require('./routingService');
const { redisLockManager } = require('./redisLockManager');
const { metricsService } = require('./metricsService');
const { logger } = require('./logger');
const { splitTripPaise } = require('./pricing/basicFareSplit');
const { isHeldForSchedule } = require('./customerScheduleService');

/**
 * VAAYU deterministic dispatch engine.
 *
 * Important concurrency invariant: an offer callback is valid only while the
 * same driver + reservation still owns the persisted DRIVER_ASSIGNED trip.
 * This prevents delayed accept/decline/timeout messages from an old offer from
 * cancelling or replacing a newer offer after a rapid re-dispatch.
 */
/** How long an unmatched order keeps being retried. After this it is cancelled as "no driver available". */
const WAITING_RETRY_WINDOW_MS = Math.max(1, Number(process.env.DISPATCH_NO_DRIVER_TIMEOUT_MIN) || 10) * 60 * 1000;

/** Orders that searched for a driver for the whole window without one accepting. */
function ordersWithNoDriverFound(trips, now = Date.now(), activeOffers = new Map()) {
  return (trips || []).filter((t) => {
    if (!t || t.status !== DELIVERY_STATES.SEARCHING_DRIVER) return false;
    if (isHeldForSchedule(t)) return false;
    if (activeOffers && activeOffers.has(t.id)) return false;
    // A scheduled booking starts searching at its dispatch time, not when it was made.
    const started = new Date(t.dispatchAt || t.createdAt || 0).getTime();
    return Number.isFinite(started) && started > 0 && now - started > WAITING_RETRY_WINDOW_MS;
  });
}

/** The vehicle's display name for customers ("VAAYU Ace (Tata Ace 7ft)"), or its id if unknown. */
function vehicleName(vehicleId) {
  try { const v = (db.getVehicles ? db.getVehicles() : []).find(x => x.id === vehicleId); return (v && v.name) || vehicleId; } catch (_) { return vehicleId; }
}

const BLOCKED_DRIVER_STATUSES = new Set(['SUSPENDED', 'BLOCKED', 'DELETED']);

/** Orders searching for a driver, booked recently, not held for a later slot and without a live offer. */
function ordersWaitingForDriver(trips, now = Date.now(), activeOffers = new Map()) {
  return (trips || []).filter((t) => {
    if (!t || t.status !== DELIVERY_STATES.SEARCHING_DRIVER) return false;
    if (isHeldForSchedule(t)) return false;
    if (activeOffers && activeOffers.has(t.id)) return false;
    const started = new Date(t.dispatchAt || t.createdAt || 0).getTime();
    return Number.isFinite(started) && started > 0 && now - started <= WAITING_RETRY_WINDOW_MS;
  });
}

class DispatchService {
  constructor() {
    this.activeOffers = new Map();
    this.declinedDrivers = new Map();
    // A driver who let an offer run out (phone in a pocket, app in the background) is not a "no":
    // they are skipped for a short cooldown, then may be offered the same order again.
    this.missedOffers = new Map();
    this.MISSED_OFFER_COOLDOWN_MS = Number(process.env.DISPATCH_MISSED_OFFER_COOLDOWN_MS || 60000);
    // When nobody else can take the order, a driver who missed it is asked again after this much instead.
    this.SOLE_DRIVER_COOLDOWN_MS = Math.min(this.MISSED_OFFER_COOLDOWN_MS, Number(process.env.DISPATCH_SOLE_DRIVER_COOLDOWN_MS || 15000));
    this.MAX_PICKUP_KM = Number(process.env.DISPATCH_MAX_PICKUP_KM || 15);
    // How long a driver has to accept an offer before it moves to the next driver.
    this.OFFER_TIMEOUT_MS = Number(process.env.VAAYU_OFFER_TIMEOUT_SEC || 45) * 1000;
    this.WEIGHTS = {
      DISTANCE: 1.5,
      ETA: 1.0,
      RATING: 8.0,
      CAPACITY_FIT: 15.0,
      WORKLOAD_PENALTY: 3.0
    };
  }

  getActiveOffersForDriver(driverId) {
    const offers = [];
    for (const [orderId, offer] of this.activeOffers.entries()) {
      if (String(offer.driverId) !== String(driverId)) continue;
      const trip = db.getTripById(orderId);
      if (!trip || trip.status !== DELIVERY_STATES.DRIVER_ASSIGNED) continue;
      offers.push({
        tripId: trip.id,
        orderId: trip.id,
        driverId: offer.driverId,
        pickupAddress: trip.pickupAddress,
        pickupLat: trip.pickupLat,
        pickupLng: trip.pickupLng,
        dropAddress: trip.dropAddress,
        dropLat: trip.dropLat,
        dropLng: trip.dropLng,
        vehicleName: trip.vehicleName,
        distanceKm: trip.distanceKm,
        goodsCategory: trip.goodsCategory || null,
        goodsDeclared: Boolean(trip.goodsDeclaration && trip.goodsDeclaration.declared),
        goodsWeightKg: trip.goodsWeightKg ?? null,
        isFragile: Boolean(trip.isFragile),
        // What the driver keeps (fare minus commission and GST), and the fare the customer pays.
        estimatedEarnings: splitTripPaise(trip).driverNetPaise / 100,
        fare: Number(trip.totalFare || 0),
        customerName: trip.customerName,
        customerPhone: trip.customerPhone,
        isCod: Boolean(trip.isCod || trip.paymentInfo?.method === 'CASH_ON_DELIVERY'),
        codAmount: trip.isCod ? Number(trip.totalFare || 0) : 0,
        offerExpiresAt: offer.offerExpiresAt,
        // Time left by the server's clock; phones' clocks drift, so the app counts down from this.
        offerExpiresInMs: Math.max(0, Number(offer.offerExpiresAt || 0) - Date.now()),
        reservationId: offer.reservationId
      });
    }
    return offers;
  }

  _offerStillOwned(orderId, driverId, offer, { allowExpired = false } = {}) {
    if (!offer || String(offer.driverId) !== String(driverId)) return false;
    const trip = db.getTripById(orderId);
    if (!trip || trip.status !== DELIVERY_STATES.DRIVER_ASSIGNED) return false;
    const assignedDriverId = trip.driver?.id || trip.driver?.userId;
    if (String(assignedDriverId) !== String(driverId)) return false;
    if (!allowExpired && offer.offerExpiresAt && Number(offer.offerExpiresAt) <= Date.now()) return false;
    return true;
  }

  async handleDriverAccept(orderId, driverId) {
    const trip = db.getTripById(orderId);
    const assignedDriverId = trip?.driver?.id || trip?.driver?.userId;
    const offer = this.activeOffers.get(orderId);
    if (!trip || String(assignedDriverId) !== String(driverId)) {
      return { success: false, error: 'This offer is not assigned to the driver.', code: 'DISPATCH_OFFER_STALE' };
    }
    // Called once the trip has moved to DRIVER_ACCEPTED, so the offer is judged by its owner, not by the
    // DRIVER_ASSIGNED status the other offer checks need. Without this the reservation lock was never
    // released and the driver could not be offered another job until it expired.
    if (!offer || String(offer.driverId) !== String(driverId) || ![DELIVERY_STATES.DRIVER_ASSIGNED, DELIVERY_STATES.DRIVER_ACCEPTED].includes(trip.status)) {
      return { success: false, error: 'This dispatch offer is no longer active.', code: 'DISPATCH_OFFER_STALE' };
    }

    const reservationId = offer.reservationId || orderId;
    const currentLock = await redisLockManager.getDriverLock(driverId);
    if (!currentLock || currentLock.orderId !== orderId || (offer.reservationId && currentLock.reservationId !== offer.reservationId)) {
      return { success: false, error: 'The dispatch reservation is no longer owned by this offer.', code: 'DISPATCH_RESERVATION_STALE' };
    }

    if (offer.timerId) clearTimeout(offer.timerId);
    this.activeOffers.delete(orderId);
    await redisLockManager.releaseDriverLock(driverId, reservationId);
    return { success: true, orderId, driverId, reservationId };
  }

  scoreCandidate(driver, order, pickupLat, pickupLng) {
    const pickupEtaObj = routingService.calculatePickupEtaSync(driver.lat, driver.lng, pickupLat, pickupLng, driver.vehicleId || order.vehicleId);
    const distKm = pickupEtaObj.distKm;
    const etaMin = pickupEtaObj.pickupEtaMin;
    const distanceScore = Math.max(0, 100 - (distKm * 8)) * this.WEIGHTS.DISTANCE;
    const etaScore = Math.max(0, 60 - (etaMin * 2)) * this.WEIGHTS.ETA;
    // Unrated (new) drivers rank with a neutral prior so they still receive offers; this is a scoring input only, never displayed.
    const rating = Number.isFinite(parseFloat(driver.rating)) ? parseFloat(driver.rating) : 4.5;
    const ratingScore = rating * this.WEIGHTS.RATING;
    const capacityScore = (driver.vehicleId === order.vehicleId) ? this.WEIGHTS.CAPACITY_FIT : 0;
    const todayTrips = parseInt(driver.todayTrips || driver.todayTripsCount || 0, 10);
    const workloadPenalty = Math.min(30, todayTrips * this.WEIGHTS.WORKLOAD_PENALTY);
    const totalScore = Math.max(0, Math.round(distanceScore + etaScore + ratingScore + capacityScore - workloadPenalty));

    return {
      driverId: driver.driverId || driver.id || driver.userId,
      driverName: driver.name,
      phone: driver.phone,
      vehicleId: driver.vehicleId,
      vehicleNumber: driver.vehicleNumber,
      lat: driver.lat,
      lng: driver.lng,
      distKm: Math.round(distKm * 100) / 100,
      etaMin,
      totalScore,
      scoreBreakdown: {
        distanceScore: Math.round(distanceScore),
        etaScore: Math.round(etaScore),
        ratingScore: Math.round(ratingScore),
        capacityScore: Math.round(capacityScore),
        workloadPenalty: Math.round(workloadPenalty)
      }
    };
  }

  async getCandidateDrivers(order, { explain = null, missedCooldownMs = this.MISSED_OFFER_COOLDOWN_MS } = {}) {
    // explain: an array that receives { driverId, name, reason } for every driver left out, for operators.
    const skip = (dProf, reason) => { if (explain) explain.push({ driverId: dProf.id || dProf.userId, name: dProf.name || null, vehicleId: dProf.vehicleId || null, reason }); };
    const pickupLat = parseFloat(order.pickupLat);
    const pickupLng = parseFloat(order.pickupLng);
    const requiredVehicleId = order.vehicleId;
    const redisDeclined = await redisLockManager.getDeclinedDrivers(order.id);
    const localDeclined = this.declinedDrivers.get(order.id) || new Set();
    const declinedSet = new Set([...localDeclined, ...redisDeclined]);
    for (const [driverId, missedAt] of (this.missedOffers.get(order.id) || new Map())) {
      if (Date.now() - missedAt < missedCooldownMs) declinedSet.add(driverId);
    }

    const dbDrivers = db.getDrivers() || [];
    const now = Date.now();
    // A driver with any order in progress is busy, however long that delivery takes (truck moves run for hours).
    const activeTrips = (db.getTrips() || []).filter(t => !['DELIVERED', 'CANCELLED', 'FAILED', 'CREATED', 'SEARCHING_DRIVER'].includes(t.status));
    const busyDriverIds = new Set(activeTrips.filter(t => t.id !== order.id && t.driver).map(t => (t.driver.id || t.driver.userId)));
    const candidates = [];

    for (const dProf of dbDrivers) {
      const driverId = dProf.id || dProf.userId;
      // Staff decisions come first: a suspended or blocked driver, or one whose documents were rejected, gets no work.
      if (BLOCKED_DRIVER_STATUSES.has(String(dProf.status || '').toUpperCase()) || BLOCKED_DRIVER_STATUSES.has(String(dProf.accountStatus || '').toUpperCase())) { skip(dProf, 'account blocked or suspended'); continue; }
      if (dProf.accessLocked) { skip(dProf, 'access not given yet'); continue; }
      // A driver who already owes Vaayu the most allowed service fee gets no cash orders until he pays (wallet orders owe nothing).
      // The check is on what he owes now, not on the next order: a driver just under the limit still gets it.
      { const feeSvc = require('./driverServiceFee'); if (feeSvc.isCashTrip(order) && feeSvc.summarize(dProf, db.getTrips() || []).atLimit) { skip(dProf, 'service fee limit reached'); continue; } }
      // A Business's own vehicle takes Vaayu orders only while its owner is not using it.
      if (dProf.merchantVehicleId && typeof db.getMerchantVehicle === 'function') {
        const mv = db.getMerchantVehicle(dProf.merchantVehicleId);
        const tel = await driverLocationService.getDriverState(driverId);
        const mins = Math.max(15, Number(order.durationMin) || 60);
        const av = fleetGst.checkVehicleAvailability(mv, mv && mv.schedules, { now: now, start: now, end: now + mins * 60000, lat: tel && tel.lat, lng: tel && tel.lng });
        if (!av.available) { skip(dProf, `owner's vehicle: ${av.message || av.reason}`); continue; }
      }
      if (String(dProf.kycStatus || '').toUpperCase() === 'REJECTED') { skip(dProf, 'documents rejected'); continue; }
      if (declinedSet.has(driverId)) { skip(dProf, localDeclined.has(driverId) || redisDeclined.has(driverId) ? 'declined this order' : 'missed this offer recently (cooldown)'); continue; }
      if (busyDriverIds.has(driverId)) { skip(dProf, 'on another order'); continue; }

      const existingLock = await redisLockManager.getDriverLock(driverId);
      if (existingLock && existingLock.orderId !== order.id) { skip(dProf, `holding an offer for ${existingLock.orderId}`); continue; }

      // Dispatch must use fresh server-observed telemetry. A profile's last-known
      // coordinates are identity metadata, not proof that an ONLINE driver is
      // currently reachable. Falling back to them can select stale/offline drivers.
      const telemetry = await driverLocationService.getDriverState(driverId);
      if (!telemetry) { skip(dProf, 'no live location'); continue; }
      const lat = telemetry.lat;
      const lng = telemetry.lng;
      const liveness = telemetry.livenessState;
      const status = telemetry.status;
      if (!Number.isFinite(Number(lat)) || !Number.isFinite(Number(lng))) { skip(dProf, 'no live location'); continue; }
      if (liveness !== 'HEALTHY' && liveness !== 'DEGRADED') { skip(dProf, `location is stale (${liveness || 'unknown'})`); continue; }
      if (status === 'OFFLINE') { skip(dProf, 'offline'); continue; }
      if (telemetry.currentTripId) { skip(dProf, `location still tied to order ${telemetry.currentTripId}`); continue; }
      if (requiredVehicleId && dProf.vehicleId !== requiredVehicleId) {
        if (explain) explain.push({ driverId, name: dProf.name || null, vehicleId: dProf.vehicleId || null, reason: 'different vehicle type', freeNearby: true, distKm: Number.isFinite(pickupLat) && Number.isFinite(pickupLng) ? Math.round(calcHaversine(Number(lat), Number(lng), pickupLat, pickupLng) * 10) / 10 : null });
        continue;
      }

      const fullDriverObj = {
        driverId,
        name: dProf.name,
        phone: dProf.phone,
        vehicleId: dProf.vehicleId,
        vehicleNumber: dProf.vehicleNumber,
        rating: dProf.rating ?? null, // null = new driver with no ratings yet
        todayTrips: dProf.totalTrips || 0,
        lat,
        lng
      };
      const scored = this.scoreCandidate(fullDriverObj, order, pickupLat, pickupLng);
      scored.locationAt = Date.parse(telemetry && (telemetry.updatedAt || telemetry.serverReceivedAt)) || 0;
      candidates.push(scored);
    }

    // Intra-city: a driver too far from the pickup is not asked, however well they score otherwise.
    const pickupCapKm = maxPickupKm(order && order.vehicleId, this.MAX_PICKUP_KM); // a bike is not sent 12 km to a pickup
    if (explain) for (const c of candidates) if (Number.isFinite(c.distKm) && c.distKm > pickupCapKm) explain.push({ driverId: c.driverId, name: c.driverName || null, vehicleId: c.vehicleId, reason: `too far from the pickup (${c.distKm} km, limit ${pickupCapKm} km)` });
    const ranked = candidates.filter((c) => !Number.isFinite(c.distKm) || c.distKm <= pickupCapKm).sort((a, b) => (b.totalScore - a.totalScore) || (b.locationAt - a.locationAt)); // equal scores: freshest location first
    return await this.refineByRoadTime(ranked, pickupLat, pickupLng, !explain);
  }

  // Google road time for the few best drivers (real offers only, never previews). Among drivers whose scores are
  // within 5 points of the best, the one with the shortest road time goes first. Any Google problem or the daily
  // test limit leaves the original order untouched.
  async refineByRoadTime(ranked, pickupLat, pickupLng, enabled) {
    try {
      if (!enabled || ranked.length < 2 || !Number.isFinite(pickupLat) || !Number.isFinite(pickupLng)) return ranked;
      const { googleGuard } = require('../map-engine/googleGuard');
      if (!googleGuard.isConfigured()) return ranked;
      const googleClient = require('../map-engine/googleClient');
      const close = ranked.filter((c) => ranked[0].totalScore - c.totalScore <= 5 && Number.isFinite(Number(c.lat)) && Number.isFinite(Number(c.lng))).slice(0, 3);
      if (close.length < 2) return ranked;
      const rows = await googleClient.computeMatrix(close.map((c) => ({ lat: Number(c.lat), lng: Number(c.lng) })), { lat: pickupLat, lng: pickupLng });
      if (!rows.length) return ranked;
      for (const r of rows) { const c = close[r.originIndex]; if (c) c.roadMinutes = Math.round(r.durationSec / 60); }
      const timed = close.filter((c) => Number.isFinite(c.roadMinutes)).sort((a, b) => a.roadMinutes - b.roadMinutes);
      if (timed.length < 2) return ranked;
      const rest = ranked.filter((c) => !timed.includes(c));
      return [...timed, ...rest];
    } catch (e) {
      return ranked;
    }
  }

  /**
   * What a customer waiting for a driver should be told: how many drivers of their vehicle type could
   * take the order, how many are busy on other trips, which other vehicle types have a free driver close by,
   * and how long the search has left. Counts only; no driver names, numbers or positions leave the server.
   */
  async getSearchStatus(order, now = Date.now()) {
    const explain = [];
    const candidates = await this.getCandidateDrivers(order, { explain, missedCooldownMs: this.SOLE_DRIVER_COOLDOWN_MS });
    const sameType = (e) => !order.vehicleId || e.vehicleId === order.vehicleId;
    const busyReasons = /^(on another order|holding an offer|location still tied|missed this offer)/;
    const busyDrivers = explain.filter(e => sameType(e) && busyReasons.test(e.reason)).length;
    const capKm = maxPickupKm(order.vehicleId, this.MAX_PICKUP_KM);
    const others = new Map();
    for (const e of explain) {
      if (!e.freeNearby || !e.vehicleId || (Number.isFinite(e.distKm) && e.distKm > maxPickupKm(e.vehicleId, this.MAX_PICKUP_KM))) continue;
      const prev = others.get(e.vehicleId) || { vehicleId: e.vehicleId, freeDrivers: 0, nearestKm: null };
      prev.freeDrivers += 1;
      if (Number.isFinite(e.distKm) && (prev.nearestKm == null || e.distKm < prev.nearestKm)) prev.nearestKm = e.distKm;
      others.set(e.vehicleId, prev);
    }
    const started = new Date(order.dispatchAt || order.createdAt || now).getTime();
    const searchingForSec = Math.max(0, Math.round((now - started) / 1000));
    const giveUpInSec = Math.max(0, Math.round((started + WAITING_RETRY_WINDOW_MS - now) / 1000));
    const offer = this.activeOffers.get(order.id);
    const freeDrivers = candidates.length;
    let message;
    if (offer) message = freeDrivers > 1 ? `Asking a driver now. ${freeDrivers - 1} more nearby if they can't take it.` : 'Asking a driver nearby now.';
    else if (freeDrivers > 0) message = `${freeDrivers} driver${freeDrivers === 1 ? '' : 's'} nearby. Asking them now.`;
    else if (busyDrivers > 0) message = `${busyDrivers} driver${busyDrivers === 1 ? ' is' : 's are'} busy on another trip. We'll ask as soon as one is free.`;
    else message = 'No driver of this type is free nearby right now. We keep looking.';
    return {
      orderId: order.id,
      vehicleId: order.vehicleId || null,
      freeDrivers,
      busyDrivers,
      offerOut: Boolean(offer),
      pickupLimitKm: capKm,
      otherVehicleTypes: [...others.values()].map(o => ({ ...o, name: vehicleName(o.vehicleId) })).sort((a, b) => b.freeDrivers - a.freeDrivers),
      searchingForSec,
      giveUpInSec,
      message,
    };
  }

  /**
   * Orders still waiting for a driver get another try. Without this, a booking made while no driver was free
   * stayed on "Finding driver" even after a driver came online, until an operator matched it by hand.
   */
  async retryWaitingOrders(now = Date.now()) {
    const waiting = ordersWaitingForDriver(db.getTrips ? db.getTrips() : [], now, this.activeOffers);
    let offered = 0;
    for (const trip of waiting) {
      try {
        const result = await this.findAndOfferDriver(trip.id);
        if (result && result.success) offered += 1;
      } catch (error) {
        logger.error('dispatch_retry_failed', `Retrying dispatch for ${trip.id} failed: ${error.message}`, { orderId: trip.id, service: 'dispatch' });
      }
    }
    return { checked: waiting.length, offered };
  }

  /**
   * One dispatch run per order at a time. The booking, the retry loop and a driver coming online can all
   * ask for the same order at once; later callers wait for the run in progress and get its result, so the
   * customer is never told "no driver" while another run is offering their order to one.
   */
  findAndOfferDriver(orderId) {
    if (!this.dispatchInFlight) this.dispatchInFlight = new Map();
    const running = this.dispatchInFlight.get(orderId);
    if (running) return running;
    const run = this._findAndOfferDriverOnce(orderId).finally(() => this.dispatchInFlight.delete(orderId));
    this.dispatchInFlight.set(orderId, run);
    return run;
  }

  async _findAndOfferDriverOnce(orderId) {
    const dispatchStart = Date.now();
    metricsService.increment('dispatch_attempts_total');
    logger.info('dispatch_started', `Dispatch started for order ${orderId}`, { orderId, service: 'dispatch' });

    const trip = db.getTripById(orderId);
    if (!trip) return { success: false, error: 'Trip not found' };
    if (trip.status !== DELIVERY_STATES.SEARCHING_DRIVER && trip.status !== DELIVERY_STATES.CREATED) {
      return { success: false, error: `Order is in status ${trip.status}, not eligible for dispatch` };
    }
    // A booking for a later slot stays with us until its dispatch time; no path may send it out early.
    if (isHeldForSchedule(trip)) {
      return { success: false, orderId, status: 'SCHEDULED', error: `Scheduled booking; drivers are contacted from ${trip.dispatchAt}` };
    }

    if (trip.status === DELIVERY_STATES.CREATED) {
      const searchTransition = await deliveryStateMachine.transition(orderId, DELIVERY_STATES.SEARCHING_DRIVER, { type: 'SYSTEM', id: 'DISPATCH_ENGINE' }, { reason: 'Initiating dispatch search' });
      if (!searchTransition.success) return searchTransition;
    }

    let candidates = await this.getCandidateDrivers(trip);
    // Few drivers about: when the only drivers who could take this order just let an offer run out,
    // waiting the full cooldown leaves the customer with nobody. Ask them again after a short pause.
    if (candidates.length === 0 && (this.missedOffers.get(orderId) || new Map()).size > 0) {
      candidates = await this.getCandidateDrivers(trip, { missedCooldownMs: this.SOLE_DRIVER_COOLDOWN_MS });
      if (candidates.length) metricsService.increment('dispatch_sole_driver_reoffer_total');
    }
    if (candidates.length === 0) {
      metricsService.increment('dispatch_no_driver_total');
      logger.warn('dispatch_no_driver', `No eligible drivers found for order ${orderId}`, { orderId, service: 'dispatch' });
      metricsService.recordLatency('dispatch_latency', Date.now() - dispatchStart);
      return { success: false, orderId, status: DELIVERY_STATES.SEARCHING_DRIVER, message: 'No eligible drivers currently available within radius' };
    }

    let topCandidate = null;
    let lockInfo = null;
    for (const candidate of candidates) {
      logger.info('driver_candidate_selected', `Evaluated driver candidate ${candidate.driverId} with score ${candidate.totalScore}`, { orderId, driverId: candidate.driverId, score: candidate.totalScore, service: 'dispatch' });
      const lockRes = await redisLockManager.acquireDriverLock(candidate.driverId, orderId, this.OFFER_TIMEOUT_MS);
      if (lockRes.success) {
        topCandidate = candidate;
        lockInfo = lockRes;
        break;
      }
    }

    if (!topCandidate || !lockInfo) {
      metricsService.increment('dispatch_no_driver_total');
      logger.warn('dispatch_all_locked', `All candidates locked for order ${orderId}`, { orderId, candidateCount: candidates.length, service: 'dispatch' });
      metricsService.recordLatency('dispatch_latency', Date.now() - dispatchStart);
      return { success: false, orderId, status: DELIVERY_STATES.SEARCHING_DRIVER, message: 'All candidate drivers currently reserved by competing dispatch requests' };
    }

    const offerExpiresAt = lockInfo.expiresAt || (Date.now() + this.OFFER_TIMEOUT_MS);
    const transitionResult = await deliveryStateMachine.transition(orderId, DELIVERY_STATES.DRIVER_ASSIGNED, { type: 'SYSTEM', id: 'DISPATCH_ENGINE' }, {
      reason: `Matched candidate ${topCandidate.driverName} (Score: ${topCandidate.totalScore}, Distance: ${topCandidate.distKm}km)`,
      metadata: {
        assignedDriver: topCandidate,
        offerExpiresAt,
        reservationId: lockInfo.reservationId
      }
    });

    if (!transitionResult.success) {
      await redisLockManager.releaseDriverLock(topCandidate.driverId, lockInfo.reservationId);
      return transitionResult;
    }

    await this.clearExistingOffer(orderId);

    const timerId = setTimeout(async () => {
      await this.handleOfferTimeout(orderId, topCandidate.driverId, lockInfo.reservationId);
    }, Math.max(0, offerExpiresAt - Date.now()));

    this.activeOffers.set(orderId, {
      driverId: topCandidate.driverId,
      reservationId: lockInfo.reservationId,
      offerExpiresAt,
      timerId
    });

    metricsService.increment('dispatch_success_total');
    metricsService.increment('dispatch_offer_created_total');
    metricsService.recordLatency('dispatch_latency', Date.now() - dispatchStart);
    logger.info('dispatch_offer_created', `Dispatch offer created for driver ${topCandidate.driverId} on order ${orderId}`, { orderId, driverId: topCandidate.driverId, reservationId: lockInfo.reservationId, service: 'dispatch' });

    websocketService.broadcastToRoom(`driver:${topCandidate.driverId}`, 'dispatch:offer_created', {
      orderId,
      driverId: topCandidate.driverId,
      pickupAddress: trip.pickupAddress,
      dropAddress: trip.dropAddress,
      totalFare: trip.totalFare,
      estimatedEarnings: splitTripPaise(trip).driverNetPaise / 100,
      pickupLat: trip.pickupLat,
      pickupLng: trip.pickupLng,
      dropLat: trip.dropLat,
      dropLng: trip.dropLng,
      distanceKm: trip.distanceKm,
      goodsCategory: trip.goodsCategory || null,
        goodsDeclared: Boolean(trip.goodsDeclaration && trip.goodsDeclaration.declared),
      goodsWeightKg: trip.goodsWeightKg ?? null,
      isFragile: Boolean(trip.isFragile),
      distKm: topCandidate.distKm,
      etaMin: topCandidate.etaMin,
      offerExpiresAt,
      reservationId: lockInfo.reservationId
    });

    return { success: true, orderId, assignedDriver: topCandidate, reservationId: lockInfo.reservationId, offerExpiresAt, candidatesEvaluated: candidates.length };
  }

  async handleDriverDecline(orderId, driverId, reason = 'Driver declined offer') {
    const offer = this.activeOffers.get(orderId);
    if (!this._offerStillOwned(orderId, driverId, offer)) {
      metricsService.increment('dispatch_stale_offer_action_total');
      return { success: false, error: 'The dispatch offer is no longer active for this driver.', code: 'DISPATCH_OFFER_STALE' };
    }

    metricsService.increment('dispatch_offer_declined_total');
    logger.info('dispatch_offer_declined', `Driver ${driverId} declined offer for order ${orderId}`, { orderId, driverId, service: 'dispatch' });

    const reservationId = offer.reservationId;
    await this.clearExistingOffer(orderId);
    await redisLockManager.addDeclinedDriver(orderId, driverId);
    if (!this.declinedDrivers.has(orderId)) this.declinedDrivers.set(orderId, new Set());
    this.declinedDrivers.get(orderId).add(driverId);

    const transitionRes = await deliveryStateMachine.transition(orderId, DELIVERY_STATES.SEARCHING_DRIVER, { type: 'DRIVER', id: driverId }, {
      reason: `Driver declined offer: ${reason}`
    });
    if (!transitionRes.success) return transitionRes;
    return await this.findAndOfferDriver(orderId);
  }

  /** An order staff assigned by hand becomes a live offer, so the driver's app lists it and it times out like any other. */
  async registerManualOffer(orderId, driverId, reservationId, ttlMs = 300000) {
    const existing = this.activeOffers.get(orderId);
    if (existing && existing.timerId) clearTimeout(existing.timerId);
    this.activeOffers.delete(orderId);
    const offerExpiresAt = Date.now() + ttlMs;
    const trip = db.getTripById(orderId);
    if (trip) { trip.driverReservationId = reservationId || null; trip.offerExpiresAt = offerExpiresAt; db.saveTrip(trip); }
    const timerId = setTimeout(async () => {
      try { await this.handleOfferTimeout(orderId, driverId, reservationId); } catch (error) {
        logger.error('dispatch_manual_offer_timeout_failed', error.message, { orderId, driverId, service: 'dispatch' });
      }
    }, ttlMs);
    this.activeOffers.set(orderId, { driverId, reservationId, offerExpiresAt, timerId, manual: true });
    return { offerExpiresAt };
  }

  async handleOfferTimeout(orderId, driverId, expectedReservationId = null) {
    const offer = this.activeOffers.get(orderId);
    if (!offer || String(offer.driverId) !== String(driverId) || (expectedReservationId && offer.reservationId !== expectedReservationId)) {
      metricsService.increment('dispatch_stale_offer_timeout_total');
      return { success: false, code: 'DISPATCH_OFFER_STALE' };
    }
    // The timer fires at the expiry moment, so an expired offer is exactly what this handler exists to move on.
    if (!this._offerStillOwned(orderId, driverId, offer, { allowExpired: true })) {
      metricsService.increment('dispatch_stale_offer_timeout_total');
      return { success: false, code: 'DISPATCH_OFFER_STALE' };
    }

    const reservationId = offer.reservationId;
    await this.clearExistingOffer(orderId);
    if (!this.missedOffers.has(orderId)) this.missedOffers.set(orderId, new Map());
    this.missedOffers.get(orderId).set(driverId, Date.now());

    const trip = db.getTripById(orderId);
    if (!trip || trip.status !== DELIVERY_STATES.DRIVER_ASSIGNED) return { success: false, code: 'DISPATCH_TRIP_NOT_ASSIGNED' };

    const transitionRes = await deliveryStateMachine.transition(orderId, DELIVERY_STATES.SEARCHING_DRIVER, { type: 'SYSTEM', id: 'DISPATCH_TIMEOUT' }, {
      reason: `Offer timed out after ${this.OFFER_TIMEOUT_MS/1000}s for driver ${driverId}`,
      metadata: { reservationId }
    });
    if (!transitionRes.success) return transitionRes;

    return await this.findAndOfferDriver(orderId);
  }

  async clearExistingOffer(orderId) {
    if (this.activeOffers.has(orderId)) {
      const offer = this.activeOffers.get(orderId);
      if (offer.timerId) clearTimeout(offer.timerId);
      if (offer.driverId) await redisLockManager.releaseDriverLock(offer.driverId, offer.reservationId || orderId);
      this.activeOffers.delete(orderId);
    }
  }

  async resetDispatchState() {
    for (const [orderId, offer] of this.activeOffers.entries()) {
      if (offer.timerId) clearTimeout(offer.timerId);
      if (offer.driverId) await redisLockManager.releaseDriverLock(offer.driverId, offer.reservationId || orderId);
    }
    this.activeOffers.clear();
    this.declinedDrivers.clear();
    this.missedOffers.clear();
  }

  getOfferStatus(orderId) {
    const offer = this.activeOffers.get(orderId);
    if (!offer) return { active: false };
    const remainingMs = Math.max(0, offer.offerExpiresAt - Date.now());
    return { active: true, driverId: offer.driverId, remainingMs, remainingSec: Math.ceil(remainingMs / 1000), reservationId: offer.reservationId };
  }
}

const dispatchService = new DispatchService();

module.exports = { DispatchService, dispatchService, ordersWaitingForDriver, ordersWithNoDriverFound, WAITING_RETRY_WINDOW_MS };