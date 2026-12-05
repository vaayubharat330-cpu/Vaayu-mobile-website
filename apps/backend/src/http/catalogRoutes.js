const { effectiveCapacityKg, limitsFor } = require('../services/vehicleLimits');
const { CITY_ONLY_VEHICLES } = require('../services/cityGeofence');
// Public catalog routes. GET /api/vehicles is open without sign-in because the driver app loads it
// before the driver signs in. Branch logic is moved unchanged from server_production.js.

function createCatalogRoutes({ db }) {
  return async function handleCatalogRoute(req, res, { pathname }) {
    if (pathname === '/api/vehicles' && req.method === 'GET') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        success: true,
        // Each vehicle with its real load limit and where it may go (see vehicleLimits, cityGeofence).
        vehicles: db.getVehicles().map((v) => ({
          ...v,
          capacityKg: effectiveCapacityKg(v),
          maxTripKm: limitsFor(v.id).maxTripKm,
          cityOnly: CITY_ONLY_VEHICLES.has(v.id),
        }))
      }));
      return true;
    }
    return false;
  };
}

module.exports = { createCatalogRoutes };
