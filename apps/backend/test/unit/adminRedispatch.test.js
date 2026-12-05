const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { createAdminDispatchRoutes } = require('../../src/http/adminDispatchRoutes');

function call(handler, body) {
  const req = new EventEmitter();
  req.method = 'POST';
  req.user = { id: 'adm_1', role: 'ADMIN' };
  const res = { status: 0, body: '', writeHead(s) { this.status = s; }, end(b) { this.body = b; this.done(); } };
  const finished = new Promise((resolve) => { res.done = resolve; });
  handler(req, res, { pathname: '/api/admin/dispatch/redispatch' });
  setImmediate(() => { req.emit('data', Buffer.from(JSON.stringify(body))); req.emit('end'); });
  return finished.then(() => ({ status: res.status, json: JSON.parse(res.body) }));
}

function setup() {
  const trips = new Map([['ORD-1', { id: 'ORD-1', status: 'SEARCHING_DRIVER', driver: null, version: 1 }]]);
  const calls = [];
  const dispatchService = {
    declinedDrivers: new Map([['ORD-1', new Set(['drv_a'])]]),
    missedOffers: new Map([['ORD-1', new Map([['drv_a', Date.now()]])]]),
    async clearExistingOffer(id) { calls.push(['clear', id]); },
    async findAndOfferDriver(id) {
      calls.push(['offer', id, this.missedOffers.has(id), this.declinedDrivers.has(id)]);
      trips.get(id).status = 'DRIVER_ASSIGNED';
      return { success: true };
    }
  };
  const handler = createAdminDispatchRoutes({
    db: { getTripById: (id) => trips.get(id), saveTrip: (t) => trips.set(t.id, t) },
    redisLockManager: { releaseDriverLock: async () => {}, redis: { del: async () => {} } },
    dispatchService,
    websocketService: { broadcastToRoom() {} },
    deliveryStateMachine: {},
    enforceSecurityChecks: () => true,
    parseJsonBody: (_res, body) => JSON.parse(body),
    tripCancellationService: {}
  });
  return { handler, calls, dispatchService };
}

test('admin re-dispatch offers the order to a driver straight away', async () => {
  const { handler, calls } = setup();
  const { status, json } = await call(handler, { orderId: 'ORD-1' });
  assert.equal(status, 200);
  assert.equal(json.offered, true);
  assert.equal(json.trip.status, 'DRIVER_ASSIGNED');
  // Old offer dropped first, then a fresh offer with the decline and missed-offer history cleared.
  assert.deepEqual(calls, [['clear', 'ORD-1'], ['offer', 'ORD-1', false, false]]);
});

test('admin re-dispatch keeps the missed-offer cooldown when declines are not cleared', async () => {
  const { handler, calls } = setup();
  const { json } = await call(handler, { orderId: 'ORD-1', clearDeclines: false });
  assert.equal(json.offered, true);
  assert.deepEqual(calls[1], ['offer', 'ORD-1', true, true]);
});
