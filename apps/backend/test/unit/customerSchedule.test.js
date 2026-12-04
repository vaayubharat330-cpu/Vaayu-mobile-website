'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const s = require('../../src/services/customerScheduleService');

// 2026-12-04 10:00 IST
const now = new Date('2026-12-04T04:30:00Z');

test('slot start is read in Hyderabad time (IST)', () => {
  assert.equal(s.parseSlotStart('2026-12-05', '09:00 AM - 10:00 AM').toISOString(), '2026-12-05T03:30:00.000Z');
  assert.equal(s.parseSlotStart('2026-12-05', '12:00 PM - 01:00 PM').toISOString(), '2026-12-05T06:30:00.000Z');
  assert.equal(s.parseSlotStart('2026-12-05', '12:00 AM - 01:00 AM').toISOString(), '2026-12-04T18:30:00.000Z');
});

test('malformed dates and slots are rejected', () => {
  for (const [d, t] of [['2026-02-31', '09:00 AM - 10:00 AM'], ['05-12-2026', '09:00 AM - 10:00 AM'], ['2026-12-05', '9am'], ['2026-12-05', '10:00 AM - 09:00 AM'], ['2026-12-05', '13:00 PM - 02:00 PM'], [null, null]]) {
    assert.equal(s.parseSlotStart(d, t), null, `${d} ${t}`);
    assert.equal(s.validateSchedule(d, t, now).ok, false);
  }
});

test('a slot must start at least 45 minutes ahead and at most 7 days ahead', () => {
  assert.equal(s.validateSchedule('2026-12-04', '09:00 AM - 10:00 AM', now).ok, false, 'past slot');
  assert.equal(s.validateSchedule('2026-12-04', '10:00 AM - 11:00 AM', now).ok, false, 'starts now');
  const ok = s.validateSchedule('2026-12-04', '11:00 AM - 12:00 PM', now);
  assert.equal(ok.ok, true);
  assert.equal(ok.scheduledFor, '2026-12-04T05:30:00.000Z');
  assert.equal(ok.dispatchAt, '2026-12-04T05:00:00.000Z', 'drivers are contacted 30 minutes before');
  assert.equal(s.validateSchedule('2026-12-11', '09:00 AM - 10:00 AM', now).ok, true);
  assert.equal(s.validateSchedule('2026-12-12', '09:00 AM - 10:00 AM', now).ok, false, 'more than 7 days');
});

test('only a scheduled, still-CREATED booking before its dispatch time is held', () => {
  const trip = { dispatchMode: 'SCHEDULED', status: 'CREATED', dispatchAt: '2026-12-04T05:00:00.000Z' };
  assert.equal(s.isHeldForSchedule(trip, now), true);
  assert.equal(s.isHeldForSchedule(trip, new Date('2026-12-04T05:00:00Z')), false);
  assert.equal(s.isHeldForSchedule({ ...trip, status: 'CANCELLED' }, now), false);
  assert.equal(s.isHeldForSchedule({ ...trip, dispatchMode: 'NOW' }, now), false);
  const due = s.dueScheduledTrips([trip, { ...trip, dispatchAt: '2026-12-04T04:00:00.000Z', id: 'due' }, { ...trip, status: 'CANCELLED', dispatchAt: '2026-12-04T04:00:00.000Z' }], now);
  assert.deepEqual(due.map(t => t.id), ['due']);
});
