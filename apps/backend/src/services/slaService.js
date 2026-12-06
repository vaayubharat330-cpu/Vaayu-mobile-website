/**
 * VAAYU Enterprise Logistics Platform
 * Enterprise SLA Monitoring & Operational Analytics Service
 *
 * Tracks, measures, and evaluates Service Level Agreement (SLA) compliance
 * for commercial B2B merchants and platform operations.
 */

const db = require('../db/database');
const { logger } = require('./logger');

class SlaService {
  constructor() {
    // Standard SLA Thresholds
    this.SLA_TARGETS = {
      ON_TIME_PICKUP_MINS: 15,    // Max allowed delay for driver pickup arrival
      ON_TIME_DELIVERY_BUFFER_MINS: 10, // Max allowed delay over calculated ETA
      TARGET_COMPLIANCE_PERCENT: 95.0   // Enterprise Gold SLA standard target
    };
  }

  /**
   * Evaluate SLA status for a single trip record
   * @param {Object} trip 
   * @returns {Object} slaEvaluation
   */
  evaluateTripSla(trip) {
    if (!trip) return { status: 'UNKNOWN', breaches: [] };

    const breaches = [];
    const createdTime = new Date(trip.createdAt).getTime();
    const history = trip.auditTrail || trip.statusHistory || [];

    // 1. Evaluate Pickup SLA (Target: <= 15 mins from booking creation to DRIVER_AT_PICKUP)
    const pickupEvent = history.find(h => h.status === 'DRIVER_AT_PICKUP' || h.action === 'DRIVER_AT_PICKUP');
    let pickupTimeMins = null;
    let pickupOnTime = true;

    if (pickupEvent) {
      const pickupTime = new Date(pickupEvent.timestamp || pickupEvent.created_at).getTime();
      pickupTimeMins = Math.round((pickupTime - createdTime) / 60000);
      if (pickupTimeMins > this.SLA_TARGETS.ON_TIME_PICKUP_MINS) {
        pickupOnTime = false;
        breaches.push({
          type: 'BREACH_PICKUP_DELAY',
          severity: 'HIGH',
          actualMins: pickupTimeMins,
          targetMins: this.SLA_TARGETS.ON_TIME_PICKUP_MINS,
          message: `Driver arrived at pickup in ${pickupTimeMins} mins (Target: <= ${this.SLA_TARGETS.ON_TIME_PICKUP_MINS} mins)`
        });
      }
    }

    // 2. Evaluate Delivery Transit SLA (Target: <= Estimated Duration + 10 mins buffer)
    const deliveryEvent = history.find(h => h.status === 'DELIVERED' || h.action === 'DELIVERED');
    let deliveryDurationMins = null;
    let deliveryOnTime = true;
    const expectedDurationMins = trip.durationMin || 25;
    const maxAllowedDeliveryMins = expectedDurationMins + this.SLA_TARGETS.ON_TIME_DELIVERY_BUFFER_MINS;

    if (deliveryEvent) {
      const deliveryTime = new Date(deliveryEvent.timestamp || deliveryEvent.created_at).getTime();
      deliveryDurationMins = Math.round((deliveryTime - createdTime) / 60000);
      if (deliveryDurationMins > maxAllowedDeliveryMins) {
        deliveryOnTime = false;
        breaches.push({
          type: 'BREACH_TRANSIT_DELAY',
          severity: 'MEDIUM',
          actualMins: deliveryDurationMins,
          targetMins: maxAllowedDeliveryMins,
          message: `Delivery completed in ${deliveryDurationMins} mins (Expected: ${expectedDurationMins}m + ${this.SLA_TARGETS.ON_TIME_DELIVERY_BUFFER_MINS}m buffer)`
        });
      }
    }

    // 3. Operational Cancellation Breach
    if (trip.status === 'CANCELLED') {
      const isDriverOrSystemCancel = trip.cancelledBy !== 'CUSTOMER';
      if (isDriverOrSystemCancel) {
        breaches.push({
          type: 'BREACH_UNFULFILLED_ORDER',
          severity: 'CRITICAL',
          message: `Order unfulfilled/cancelled due to ${trip.cancellationReason || 'driver decline/system timeout'}`
        });
      }
    }

    const isSlaCompliant = breaches.length === 0;

    return {
      tripId: trip.id,
      merchantId: trip.merchantId || null,
      isCompliant: isSlaCompliant,
      pickupOnTime,
      deliveryOnTime,
      pickupTimeMins,
      deliveryDurationMins,
      expectedDurationMins,
      breaches
    };
  }

  /**
   * Calculate aggregated SLA performance metrics for a specific merchant
   * @param {string} merchantId 
   * @returns {Object} merchantSlaMetrics
   */
  getMerchantSlaMetrics(merchantId) {
    const allTrips = db.getTrips ? db.getTrips() : [];
    // Strictly this merchant's orders. Matching every enterprise order leaked other merchants' SLA data.
    const merchantTrips = allTrips.filter(t => t && (t.merchantId === merchantId || t.merchant_id === merchantId) && String(t.status || '').toUpperCase() !== 'CANCELLED');

    const totalOrders = merchantTrips.length;
    if (totalOrders === 0) {
      return {
        merchantId,
        totalOrders: 0,
        deliveredOrders: 0,
        // No orders yet: report "no data" rather than invented performance figures.
        slaComplianceRate: null,
        onTimePickupRate: null,
        onTimeDeliveryRate: null,
        avgPickupTimeMins: null,
        avgDeliveryDurationMins: null,
        totalBreaches: 0,
        slaTier: 'NO_DATA',
        targetCompliance: this.SLA_TARGETS.TARGET_COMPLIANCE_PERCENT,
        recentBreaches: []
      };
    }

    let compliantCount = 0;
    let pickupOnTimeCount = 0;
    let deliveryOnTimeCount = 0;
    let totalPickupMins = 0;
    let pickupCount = 0;
    let totalDeliveryMins = 0;
    let deliveredCount = 0;
    const recentBreaches = [];

    merchantTrips.forEach(trip => {
      const evalRes = this.evaluateTripSla(trip);
      if (evalRes.isCompliant) compliantCount++;
      if (evalRes.pickupOnTime) pickupOnTimeCount++;
      if (evalRes.deliveryOnTime) deliveryOnTimeCount++;

      if (evalRes.pickupTimeMins !== null) {
        totalPickupMins += evalRes.pickupTimeMins;
        pickupCount++;
      }

      if (evalRes.deliveryDurationMins !== null) {
        totalDeliveryMins += evalRes.deliveryDurationMins;
        deliveredCount++;
      }

      if (evalRes.breaches.length > 0) {
        evalRes.breaches.forEach(b => {
          recentBreaches.push({
            tripId: trip.id,
            timestamp: trip.createdAt,
            ...b
          });
        });
      }
    });

    const slaComplianceRate = parseFloat(((compliantCount / totalOrders) * 100).toFixed(1));
    const onTimePickupRate = parseFloat(((pickupOnTimeCount / totalOrders) * 100).toFixed(1));
    const onTimeDeliveryRate = deliveredCount > 0 ? parseFloat(((deliveryOnTimeCount / deliveredCount) * 100).toFixed(1)) : null;
    const avgPickupTimeMins = pickupCount > 0 ? parseFloat((totalPickupMins / pickupCount).toFixed(1)) : null;
    const avgDeliveryDurationMins = deliveredCount > 0 ? parseFloat((totalDeliveryMins / deliveredCount).toFixed(1)) : null;

    let slaTier = 'GOLD_SLA';
    if (slaComplianceRate < 90.0) slaTier = 'NEEDS_ATTENTION';
    else if (slaComplianceRate < 95.0) slaTier = 'SILVER_SLA';

    return {
      merchantId,
      totalOrders,
      deliveredOrders: deliveredCount,
      slaComplianceRate,
      onTimePickupRate,
      onTimeDeliveryRate,
      avgPickupTimeMins,
      avgDeliveryDurationMins,
      totalBreaches: recentBreaches.length,
      slaTier,
      targetCompliance: this.SLA_TARGETS.TARGET_COMPLIANCE_PERCENT,
      recentBreaches: recentBreaches.slice(-10)
    };
  }

  /**
   * Operations Control Tower Platform Global SLA Analytics
   * @returns {Object} globalSlaAnalytics
   */
  // Real per-zone compliance: each trip is attributed to the configured zone containing its pickup.
  computeZoneSlaPerformance(trips) {
    const { zoneService } = require('./zoneService');
    const byZone = new Map();
    for (const trip of trips) {
      const zone = Number.isFinite(Number(trip.pickupLat)) && Number.isFinite(Number(trip.pickupLng)) ? zoneService.findPickupZone(trip.pickupLat, trip.pickupLng) : null;
      const key = zone ? zone.id : 'UNZONED';
      if (!byZone.has(key)) byZone.set(key, { zone: key, zoneName: zone ? zone.name : 'Outside configured zones', totalTrips: 0, compliantTrips: 0 });
      const bucket = byZone.get(key);
      bucket.totalTrips++;
      if (this.evaluateTripSla(trip).isCompliant) bucket.compliantTrips++;
    }
    return [...byZone.values()]
      .map(b => ({ ...b, complianceRate: parseFloat(((b.compliantTrips / b.totalTrips) * 100).toFixed(1)) }))
      .sort((a, b) => b.totalTrips - a.totalTrips);
  }

  getGlobalSlaAnalytics() {
    const allTrips = db.getTrips ? db.getTrips() : [];
    const totalTrips = allTrips.length;

    let compliantCount = 0;
    const breachTypes = {
      BREACH_PICKUP_DELAY: 0,
      BREACH_TRANSIT_DELAY: 0,
      BREACH_UNFULFILLED_ORDER: 0
    };
    const activeBreaches = [];

    allTrips.forEach(trip => {
      const evalRes = this.evaluateTripSla(trip);
      if (evalRes.isCompliant) compliantCount++;
      else {
        evalRes.breaches.forEach(b => {
          if (breachTypes[b.type] !== undefined) breachTypes[b.type]++;
          if (trip.status !== 'DELIVERED' && trip.status !== 'CANCELLED') {
            activeBreaches.push({
              tripId: trip.id,
              status: trip.status,
              driverName: trip.driver ? trip.driver.name : 'Unassigned',
              breach: b
            });
          }
        });
      }
    });

    const overallSlaRate = totalTrips > 0 ? parseFloat(((compliantCount / totalTrips) * 100).toFixed(1)) : null;

    return {
      totalTripsEvaluated: totalTrips,
      overallSlaRate,
      targetSlaRate: this.SLA_TARGETS.TARGET_COMPLIANCE_PERCENT,
      breachDistribution: breachTypes,
      activeBreachAlerts: activeBreaches,
      zoneSlaPerformance: this.computeZoneSlaPerformance(allTrips),
      timestamp: new Date().toISOString()
    };
  }
}

const slaService = new SlaService();

module.exports = {
  SlaService,
  slaService
};
