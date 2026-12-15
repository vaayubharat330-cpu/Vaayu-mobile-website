// Fleet owner vendor portal routes: profile, summary, driver list, and driver-to-vehicle assignment. Branch logic is
// moved from server_production.js unchanged. Access to /api/fleet/* is checked by the dispatcher before these run.
// Each matched route answers and returns true at once, so the router stops here.

function createFleetVendorRoutes({ db, parseJsonBody, validateFields }) {
  return async function handleFleetVendorRoute(req, res, { pathname }) {
    if (pathname === '/api/fleet/profile' && req.method === 'GET') {
      const owners = db.getFleetOwners ? db.getFleetOwners() : [];
      const fleetOwner = req.authorizedFleetOwner || owners[0];
      if (!fleetOwner) { res.writeHead(404, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ success: false, error: 'Fleet owner not found.' })); return true; }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ success: true, fleetOwner }));
      return true;
    }

    if (pathname === '/api/fleet/summary' && req.method === 'GET') {
      const owner = req.authorizedFleetOwner || (db.getFleetOwners ? db.getFleetOwners()[0] : null);
      if (!owner) { res.writeHead(404, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ success: false, error: 'Fleet owner not found.' })); return true; }
      const drivers = (db.getDrivers ? db.getDrivers() : []).filter(driver => driver.fleetOwnerId === owner.id);
      const summary = {
        // Vehicles actually on the road for this fleet: distinct plates of its linked drivers.
        totalVehicles: new Set(drivers.map(driver => driver.vehicleNumber).filter(Boolean)).size,
        declaredFleetSize: owner.declaredFleetSize || null,
        verificationStatus: owner.verificationStatus || null,
        totalDrivers: drivers.length,
        onlineDrivers: drivers.filter(driver => driver.status === 'ONLINE').length,
        earningsToday: drivers.reduce((sum, driver) => sum + (db.driverTodayFigures ? db.driverTodayFigures(driver).earnings : (Number(driver.todayEarnings) || 0)), 0),
        totalTrips: drivers.reduce((sum, driver) => sum + (Number(driver.totalTrips) || 0), 0),
        city: owner.city || null
      };
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ success: true, summary }));
      return true;
    }

    if (pathname === '/api/fleet/drivers' && req.method === 'GET') {
      const owner = req.authorizedFleetOwner;
      const drivers = db.getDrivers ? db.getDrivers() : [];
      const visibleDrivers = owner ? drivers.filter(driver => driver.fleetOwnerId === owner.id) : drivers;
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ success: true, drivers: visibleDrivers }));
      return true;
    }

    if (pathname === '/api/fleet/assign-driver' && req.method === 'POST') {
      let body = '';
      req.on('data', chunk => { body += chunk; });
      req.on('end', () => {
        const data = parseJsonBody(res, body);
        if (!data) return;
        if (!validateFields(res, [
          [typeof data.driver_id === 'string' && data.driver_id.trim() !== '', 'driver_id is required'],
          [typeof data.vehicle_id === 'string' && data.vehicle_id.trim() !== '', 'vehicle_id is required'],
        ])) return;
        const ownerId = req.authorizedFleetOwner ? req.authorizedFleetOwner.id : data.owner_id;
        const driver = (db.getDrivers() || []).find(item => item.id === data.driver_id || item.userId === data.driver_id);
        if (!driver || (req.authorizedFleetOwner && driver.fleetOwnerId !== ownerId)) {
          res.writeHead(403, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ success: false, error: 'Driver is outside this fleet.' }));
          return;
        }
        const resData = db.assignDriverToVehicle ? db.assignDriverToVehicle(ownerId, data.driver_id, data.vehicle_id) : { success: false, error: { code: 'FEATURE_UNAVAILABLE', message: 'This feature is not available on this server.' } };
        res.writeHead(resData.success ? 200 : 400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(resData));
      });
      return true;
    }

    // A fleet owner adds a driver to their own fleet. The driver is created with KYC pending, so they cannot go online
    // until they sign in with their own number, upload their documents and the VAAYU team approves them.
    if (pathname === '/api/fleet/add-driver' && req.method === 'POST') {
      let body = '';
      req.on('data', chunk => { body += chunk; });
      req.on('end', () => {
        const data = parseJsonBody(res, body);
        if (!data) return;
        const owner = req.authorizedFleetOwner;
        const fail = (status, error) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ success: false, error })); };
        if (!owner) return fail(403, 'Only a fleet owner can add a driver to a fleet.');
        const name = String(data.name || '').trim();
        const phone = String(data.phone || '').replace(/\D/g, '').slice(-10);
        const vehicleId = String(data.vehicle_id || data.vehicleId || '').trim();
        const vehicleNumber = String(data.vehicle_number || data.vehicleNumber || '').trim().toUpperCase().replace(/\s/g, '');
        const licenseNumber = String(data.license_number || data.licenseNumber || '').trim().toUpperCase();
        if (name.length < 2) return fail(400, 'Enter the driver\'s full name.');
        if (phone.length !== 10) return fail(400, 'Enter the driver\'s 10-digit mobile number.');
        if (!(db.getVehicles() || []).some(v => v.id === vehicleId)) return fail(400, 'Choose the vehicle this driver will drive.');
        if (vehicleNumber && !/^[A-Z]{2}[0-9]{1,2}[A-Z]{0,3}[0-9]{4}$/.test(vehicleNumber)) return fail(400, 'Enter a valid vehicle registration number, for example TS09EA4589.');
        if (licenseNumber && licenseNumber.length < 8) return fail(400, 'Enter a valid driving licence number.');
        const existing = (db.getDrivers() || []).filter(d => d.fleetOwnerId === owner.id).length;
        if (owner.declaredFleetSize && existing >= Math.max(Number(owner.declaredFleetSize), 1) * 3) return fail(409, 'This fleet has reached its driver limit. Ask the VAAYU team to raise it.');
        const result = db.createDriverProfile({ name, phone, vehicleId, vehicleNumber: vehicleNumber || null, licenseNumber: licenseNumber || null, fleetOwnerId: owner.id, city: owner.city, kycStatus: 'PENDING' });
        if (!result.success) return fail(409, result.error);
        // Same rule as any new driver: no going online until Vaayu gives access after the checks.
        if (db.setDriverAccessLocked && result.driver) db.setDriverAccessLocked(result.driver.id, true);
        res.writeHead(201, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: true, message: 'Driver added. They sign in with this number and upload their documents; the VAAYU team approves them before they can go online.', driver: { id: result.driver.id, name: result.driver.name, phone: result.driver.phone, vehicleId, vehicleNumber: result.driver.vehicleNumber, kycStatus: result.driver.kycStatus } }));
      });
      return true;
    }

    return false;
  };
}

module.exports = { createFleetVendorRoutes };
