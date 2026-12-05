/**
 * How far each vehicle type may carry goods, and how far its driver may be from the pickup.
 * A bike or an electric 3-wheeler is a city vehicle (battery range, rider fatigue, no highway use);
 * goods vehicles go further, and only some of them may run outstation.
 *
 * maxTripKm      longest pickup-to-drop route for a city booking
 * maxOutstationKm longest route for an outstation booking (0 = no outstation trips)
 * maxPickupKm    furthest a driver may be from the pickup when offered the order
 */
const VEHICLE_LIMITS = {
  v_2w: { maxTripKm: 35, maxOutstationKm: 0, maxPickupKm: 5, maxWeightKg: 15 },
  v_mini_3w: { maxTripKm: 30, maxOutstationKm: 0, maxPickupKm: 6 },
  v_3w: { maxTripKm: 40, maxOutstationKm: 0, maxPickupKm: 8 },
  v_ace: { maxTripKm: 80, maxOutstationKm: 300, maxPickupKm: 10 },
  v_pickup_8ft: { maxTripKm: 100, maxOutstationKm: 400, maxPickupKm: 12 },
  v_pickup_9ft: { maxTripKm: 100, maxOutstationKm: 400, maxPickupKm: 12 },
  v_14ft: { maxTripKm: 150, maxOutstationKm: 600, maxPickupKm: 15 },
  v_17ft: { maxTripKm: 200, maxOutstationKm: 800, maxPickupKm: 20 },
};
const DEFAULT_LIMITS = { maxTripKm: 80, maxOutstationKm: 300, maxPickupKm: 10 };

const limitsFor = (vehicleId) => VEHICLE_LIMITS[vehicleId] || DEFAULT_LIMITS;

/**
 * Can [vehicleId] do a [distanceKm] route? Returns { allowed, maxKm, reason }.
 * The reason is written for the customer.
 */
function checkTripDistance(vehicleId, distanceKm, { isOutstation = false, vehicleName } = {}) {
  const lim = limitsFor(vehicleId);
  const name = vehicleName || 'This vehicle';
  const km = Number(distanceKm);
  if (isOutstation && lim.maxOutstationKm <= 0) {
    return { allowed: false, maxKm: 0, reason: `${name} is for city deliveries only. Choose a goods vehicle for outstation trips.` };
  }
  const maxKm = isOutstation ? lim.maxOutstationKm : lim.maxTripKm;
  if (!Number.isFinite(km) || km <= maxKm) return { allowed: true, maxKm, reason: null };
  return { allowed: false, maxKm, reason: `${name} can carry goods up to ${maxKm} km. This trip is ${Math.round(km)} km. Choose a bigger vehicle${isOutstation ? '' : ' or book it as outstation'}.` };
}

/** Load limit used for bookings: the lower of the vehicle record and the policy cap. */
function effectiveCapacityKg(vehicle) {
  const cap = limitsFor(vehicle && vehicle.id).maxWeightKg;
  const recorded = Number(vehicle && vehicle.capacityKg);
  if (Number.isFinite(cap) && cap > 0) return Number.isFinite(recorded) && recorded > 0 ? Math.min(recorded, cap) : cap;
  return recorded;
}

/** Furthest a driver of [vehicleId] may be from the pickup (never more than the global cap). */
const maxPickupKm = (vehicleId, globalCapKm = Infinity) => Math.min(limitsFor(vehicleId).maxPickupKm, globalCapKm);

module.exports = { VEHICLE_LIMITS, DEFAULT_LIMITS, limitsFor, checkTripDistance, maxPickupKm, effectiveCapacityKg };
