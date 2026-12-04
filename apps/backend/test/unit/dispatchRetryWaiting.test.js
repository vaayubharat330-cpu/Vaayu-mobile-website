const test = require('node:test');
const assert = require('node:assert');
const { ordersWaitingForDriver } = require('../../src/services/dispatchService');

const now = Date.parse('2026-12-05T10:00:00Z');
const ago = (min) => new Date(now - min * 60000).toISOString();

test('orders still searching for a driver are retried; others are left alone', () => {
  const trips = [
    { id: 'a', status: 'SEARCHING_DRIVER', createdAt: ago(2) },
    { id: 'b', status: 'SEARCHING_DRIVER', createdAt: ago(45) },
    { id: 'c', status: 'DRIVER_ASSIGNED', createdAt: ago(1) },
    { id: 'd', status: 'SEARCHING_DRIVER', createdAt: ago(1) },
    { id: 'e', status: 'CREATED', dispatchMode: 'SCHEDULED', dispatchAt: ago(-60), createdAt: ago(1) },
    { id: 'f', status: 'SEARCHING_DRIVER' },
  ];
  const offers = new Map([['d', { driverId: 'x' }]]);
  assert.deepStrictEqual(ordersWaitingForDriver(trips, now, offers).map((t) => t.id), ['a']);
});
