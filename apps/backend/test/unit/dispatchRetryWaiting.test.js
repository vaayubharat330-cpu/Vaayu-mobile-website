const test = require('node:test');
const assert = require('node:assert');
const { ordersWaitingForDriver } = require('../../src/services/dispatchService');

const now = Date.parse('2026-12-05T10:00:00Z');
const ago = (min) => new Date(now - min * 60000).toISOString();

test('orders still searching for a driver are retried; others are left alone', () => {
  const trips = [
    { id: 'a', status: 'SEARCHING_DRIVER', createdAt: ago(2) },
    { id: 'b', status: 'SEARCHING_DRIVER', createdAt: ago(45) }, // past the window
    { id: 'c', status: 'DRIVER_ASSIGNED', createdAt: ago(1) },
    { id: 'd', status: 'SEARCHING_DRIVER', createdAt: ago(1) },
    { id: 'e', status: 'CREATED', dispatchMode: 'SCHEDULED', dispatchAt: ago(-60), createdAt: ago(1) },
    { id: 'f', status: 'SEARCHING_DRIVER' },
  ];
  const offers = new Map([['d', { driverId: 'x' }]]);
  assert.deepStrictEqual(ordersWaitingForDriver(trips, now, offers).map((t) => t.id), ['a']);
});

test('an order nobody accepted within the window is picked for cancellation; recent ones keep searching', () => {
  const { ordersWithNoDriverFound, WAITING_RETRY_WINDOW_MS } = require('../../src/services/dispatchService');
  const winMin = WAITING_RETRY_WINDOW_MS / 60000;
  const trips = [
    { id: 'old', status: 'SEARCHING_DRIVER', createdAt: ago(winMin + 1) },
    { id: 'new', status: 'SEARCHING_DRIVER', createdAt: ago(1) },
    { id: 'sched', status: 'SEARCHING_DRIVER', createdAt: ago(winMin + 60), dispatchAt: ago(2) },
    { id: 'done', status: 'DELIVERED', createdAt: ago(winMin + 5) },
    { id: 'offered', status: 'SEARCHING_DRIVER', createdAt: ago(winMin + 5) },
  ];
  assert.deepStrictEqual(ordersWithNoDriverFound(trips, now, new Map([['offered', {}]])).map((t) => t.id), ['old']);
});
