const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { RoutingService } = require('../../src/map-engine/routing');
const { trafficBand, trafficFactor, expectedMinutes, parseFactors } = require('../../src/map-engine/traffic');

// A fixed router so the tests never reach the network: 10 km, 20 min free-flow, straight line between points.
function fakeProvider({ trafficAware = false, calls = [] } = {}) {
  return {
    name: 'FakeRoad',
    async calculateRoute(waypoints) {
      calls.push(waypoints);
      const a = waypoints[0]; const b = waypoints[waypoints.length - 1];
      return { distanceKm: 10, durationMin: 20, routePoints: [[a.lat, a.lng], [b.lat, b.lng]], provider: 'FakeRoad', trafficAware };
    }
  };
}

function service(opts = {}) {
  const calls = [];
  const svc = new RoutingService({ providers: [fakeProvider({ ...opts, calls })], enableCache: false });
  // The fake does not satisfy the real-world speed checks, so accept every answer.
  svc.validateProviderResponse = (r) => ({ valid: true, distanceKm: r.distanceKm, durationMin: r.durationMin });
  return { svc, calls };
}

const PICKUP = { lat: 17.4504, lng: 78.3811 };
const DROP = { lat: 17.3616, lng: 78.4747 };
const trip = (status, extra = {}) => ({
  id: `T-${status}-${Math.random()}`, status, vehicleId: 'v_ace',
  pickupLat: PICKUP.lat, pickupLng: PICKUP.lng, pickupAddress: 'Cyber Towers',
  dropLat: DROP.lat, dropLng: DROP.lng, dropAddress: 'Charminar',
  driver: { id: 'drv_1' }, ...extra
});

// 10:00 IST on a Monday (peak), 14:00 IST (day), 02:00 IST (night).
const PEAK = new Date('2026-12-07T04:30:00Z');
const DAY = new Date('2026-12-07T08:30:00Z');
const NIGHT = new Date('2026-12-06T20:30:00Z');

test('traffic bands follow Indian local time, Sunday has no rush hour', () => {
  assert.equal(trafficBand(PEAK), 'peak');
  assert.equal(trafficBand(DAY), 'day');
  assert.equal(trafficBand(NIGHT), 'night');
  assert.equal(trafficBand(new Date('2026-12-06T04:30:00Z')), 'day'); // Sunday 10:00 IST
});

test('free-flow minutes are stretched by traffic, traffic-aware ones are trusted', () => {
  const env = {};
  assert.equal(expectedMinutes({ durationMin: 20 }, PEAK, env), 30);
  assert.equal(expectedMinutes({ durationMin: 20 }, DAY, env), 25);
  assert.equal(expectedMinutes({ durationMin: 20, trafficAware: true }, PEAK, env), 20);
  assert.equal(expectedMinutes({ durationMin: 20 }, PEAK, { VAAYU_TRAFFIC_ADJUST: 'off' }), 20);
  assert.equal(trafficFactor(PEAK, { VAAYU_TRAFFIC_FACTORS: 'peak=1.8,night=9' }), 1.8);
  assert.equal(parseFactors('night=9').night, 1.05, 'absurd factors are ignored');
  assert.equal(expectedMinutes({ durationMin: 0 }, PEAK, env), 0);
});

test('live ETA to the pickup: road distance, traffic minutes and an arrival clock time', async () => {
  const { svc } = service();
  const eta = await svc.calculateLiveEta(trip('DRIVER_ACCEPTED'), { lat: 17.4700, lng: 78.3600 }, PEAK);
  assert.equal(eta.success, true);
  assert.equal(eta.phase, 'PICKUP');
  assert.equal(eta.distanceKm, 10);
  assert.equal(eta.freeFlowMinutes, 20);
  assert.equal(eta.etaMinutes, 30);
  assert.equal(eta.arrivalAt, new Date(PEAK.getTime() + 30 * 60000).toISOString());
  assert.equal(eta.nearTarget, false);
  assert.deepEqual(eta.target, { lat: PICKUP.lat, lng: PICKUP.lng, address: 'Cyber Towers' });
});

test('a driver within 150 m counts as arriving and the router is not called', async () => {
  const { svc, calls } = service();
  const eta = await svc.calculateLiveEta(trip('DRIVER_ARRIVING'), { lat: 17.4510, lng: 78.3815 }, DAY);
  assert.equal(eta.nearTarget, true);
  assert.equal(eta.etaMinutes, 1);
  assert.equal(calls.length, 0);
});

test('in transit heads to the drop; a return heads back to the pickup', async () => {
  const { svc } = service({ trafficAware: true });
  const transit = await svc.calculateLiveEta(trip('IN_TRANSIT'), { lat: 17.40, lng: 78.43 }, PEAK);
  assert.equal(transit.phase, 'DELIVERY');
  assert.equal(transit.target.address, 'Charminar');
  assert.equal(transit.etaMinutes, 20, 'a traffic-aware router is used as is');
  assert.equal(transit.trafficAware, true);
  const back = await svc.calculateLiveEta(trip('RETURNING_TO_SENDER'), { lat: 17.40, lng: 78.43 }, PEAK);
  assert.equal(back.phase, 'RETURN');
  assert.equal(back.target.address, 'Cyber Towers');
});

test('while searching there is no driver ETA, and without a known driver spot the ETA says so', async () => {
  const { svc } = service();
  const searching = await svc.calculateLiveEta(trip('SEARCHING_DRIVER', { driver: null }), null, DAY);
  assert.equal(searching.phase, 'SEARCHING');
  assert.equal(searching.etaMinutes, null);
  const unknown = await svc.calculateLiveEta(trip('DRIVER_ACCEPTED'), null, DAY);
  assert.equal(unknown.success, false);
});

test('repeated polls re-use the answer until the driver moves or the trip changes', async () => {
  const { svc, calls } = service();
  const t = trip('DRIVER_ACCEPTED');
  await svc.calculateLiveEta(t, { lat: 17.4700, lng: 78.3600 }, DAY);
  const later = await svc.calculateLiveEta(t, { lat: 17.4701, lng: 78.3601 }, new Date(DAY.getTime() + 6000));
  assert.equal(calls.length, 1, 'a few metres and six seconds later: no new route');
  assert.equal(later.etaMinutes, 25);
  await svc.calculateLiveEta(t, { lat: 17.4600, lng: 78.3700 }, new Date(DAY.getTime() + 9000));
  assert.equal(calls.length, 2, 'moved over a kilometre: new route');
  await svc.calculateLiveEta({ ...t, status: 'DRIVER_ARRIVING' }, { lat: 17.4600, lng: 78.3700 }, new Date(DAY.getTime() + 10000));
  assert.equal(calls.length, 3, 'status changed: new route');
  await svc.calculateLiveEta({ ...t, status: 'DRIVER_ARRIVING' }, { lat: 17.4600, lng: 78.3700 }, new Date(DAY.getTime() + 40000));
  assert.equal(calls.length, 4, 'older than 15 s: new route');
});

// ---- HTTP routes -------------------------------------------------------------------------------------

function request(handler, { method = 'GET', pathname, query = {}, user, body }) {
  const req = new EventEmitter();
  req.method = method; req.user = user;
  const res = { status: 0, body: '', writeHead(s) { this.status = s; }, end(b) { this.body = b; this.done(); } };
  const finished = new Promise((resolve) => { res.done = resolve; });
  handler(req, res, { pathname, parsedUrl: { query } });
  if (body !== undefined) setImmediate(() => { req.emit('data', Buffer.from(JSON.stringify(body))); req.emit('end'); });
  return finished.then(() => ({ status: res.status, json: JSON.parse(res.body) }));
}

test('customers see nearby vehicles rounded, with a coarse heading, a short list and a capped radius', async () => {
  const { createDriverTelemetryRoutes } = require('../../src/http/driverTelemetryRoutes');
  let askedRadius = null;
  const drivers = Array.from({ length: 30 }, (_, i) => ({
    driverId: `drv_${i}`, name: `Driver ${i}`, phone: '9999999999', vehicleId: 'v_ace',
    lat: 17.451234 + i / 1000, lng: 78.381987, bearing: 47, effectiveStatus: 'ONLINE', distanceKm: 0.4567 + i, etaMinutes: 2
  }));
  const handler = createDriverTelemetryRoutes({
    db: {}, websocketService: {}, enforceDriverAccess: async () => true, parseJsonBody: () => null, validateFields: () => true,
    enforceSecurityChecks: async () => true,
    driverLocationService: { findNearbyDrivers: async (lat, lng, radiusKm) => { askedRadius = radiusKm; return drivers; } }
  });
  const { status, json } = await request(handler, { pathname: '/api/drivers/nearby', query: { lat: '17.45', lng: '78.38', radiusKm: '500' }, user: { id: 'c1', role: 'CUSTOMER' } });
  assert.equal(status, 200);
  assert.equal(askedRadius, 10);
  assert.equal(json.drivers.length, 15);
  assert.deepEqual(json.drivers[0], { vehicleId: 'v_ace', lat: 17.451, lng: 78.382, heading: 60, effectiveStatus: 'ONLINE', distanceKm: 0.5, etaMinutes: 2 });
  assert.ok(!('driverId' in json.drivers[0]) && !('name' in json.drivers[0]) && !('phone' in json.drivers[0]));
});

test('recent places: newest orders first, drop before pickup, one entry per spot, only my orders', async () => {
  const { createCustomerRoutes } = require('../../src/http/customerRoutes');
  const trips = [
    { customerId: 'c1', createdAt: '2026-12-01T10:00:00Z', pickupAddress: 'Home', pickupLat: 17.45, pickupLng: 78.38, dropAddress: 'Office', dropLat: 17.44, dropLng: 78.35 },
    { customerId: 'c1', createdAt: '2026-12-03T10:00:00Z', pickupAddress: 'Home', pickupLat: 17.45001, pickupLng: 78.38001, dropAddress: 'Charminar', dropLat: 17.3616, dropLng: 78.4747 },
    { customerId: 'c2', createdAt: '2026-12-04T10:00:00Z', pickupAddress: 'Someone else', pickupLat: 17.1, pickupLng: 78.1, dropAddress: 'Secret', dropLat: 17.2, dropLng: 78.2 },
    { customerId: 'c1', createdAt: '2026-12-02T10:00:00Z', pickupAddress: '', pickupLat: 0, pickupLng: 0, dropAddress: 'Office', dropLat: 17.44, dropLng: 78.35 }
  ];
  const handler = createCustomerRoutes({
    db: { getTrips: () => trips, getDb: () => ({ users: [] }) },
    enforceSecurityChecks: async () => true, parseJsonBody: () => null
  });
  const { status, json } = await request(handler, { pathname: '/api/customer/addresses/recent', user: { id: 'c1', role: 'CUSTOMER' } });
  assert.equal(status, 200);
  assert.deepEqual(json.recent.map(r => r.address), ['Charminar', 'Home', 'Office']);
});

test('live ETA carries the road to follow, thinned to at most 250 points', async () => {
  const long = Array.from({ length: 1000 }, (_, i) => [17.40 + i / 10000, 78.40]);
  const svc = new RoutingService({ providers: [{ name: 'Long', async calculateRoute() { return { distanceKm: 10, durationMin: 20, routePoints: long, provider: 'Long' }; } }], enableCache: false });
  svc.validateProviderResponse = (r) => ({ valid: true, distanceKm: r.distanceKm, durationMin: r.durationMin });
  const eta = await svc.calculateLiveEta(trip('IN_TRANSIT'), { lat: 17.40, lng: 78.43 }, DAY);
  assert.equal(eta.routePoints.length, 250);
  assert.deepEqual(eta.routePoints[0], long[0]);
  assert.deepEqual(eta.routePoints[249], long[999]);
});
