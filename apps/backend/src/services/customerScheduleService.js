'use strict';
// Scheduled customer bookings: a booking for a later time slot is held (status CREATED) and only
// sent to drivers shortly before the slot starts. Slots are Hyderabad local time (IST, UTC+05:30).

const IST_OFFSET_MIN = 330;
const DISPATCH_LEAD_MIN = 30;      // offer to drivers this long before the slot starts
const MIN_NOTICE_MIN = 45;         // a slot must start at least this far ahead to be bookable
const MAX_AHEAD_DAYS = 7;

const SLOT_PATTERN = /^\s*(\d{1,2}):(\d{2})\s*(AM|PM)\s*-\s*(\d{1,2}):(\d{2})\s*(AM|PM)\s*$/i;
const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

function to24h(hour, minute, meridiem) {
  let h = Number(hour) % 12;
  if (String(meridiem).toUpperCase() === 'PM') h += 12;
  return h * 60 + Number(minute);
}

// Returns the slot start as a Date, or null when the date or slot text is not valid.
function parseSlotStart(scheduledDate, scheduledTimeSlot) {
  const d = DATE_PATTERN.exec(String(scheduledDate || ''));
  const s = SLOT_PATTERN.exec(String(scheduledTimeSlot || ''));
  if (!d || !s) return null;
  const [year, month, day] = [Number(d[1]), Number(d[2]), Number(d[3])];
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const startMin = to24h(s[1], s[2], s[3]);
  const endMin = to24h(s[4], s[5], s[6]);
  if (Number(s[2]) > 59 || Number(s[5]) > 59 || Number(s[1]) < 1 || Number(s[1]) > 12 || endMin <= startMin) return null;
  const utcMs = Date.UTC(year, month - 1, day, 0, startMin) - IST_OFFSET_MIN * 60_000;
  const check = new Date(utcMs + IST_OFFSET_MIN * 60_000);
  if (check.getUTCDate() !== day || check.getUTCMonth() !== month - 1) return null; // e.g. 31 Feb
  return new Date(utcMs);
}

// Validates a requested slot. Returns { ok, scheduledFor, dispatchAt } or { ok:false, error }.
function validateSchedule(scheduledDate, scheduledTimeSlot, now = new Date()) {
  const start = parseSlotStart(scheduledDate, scheduledTimeSlot);
  if (!start) return { ok: false, error: 'Choose a valid date (YYYY-MM-DD) and time slot such as "09:00 AM - 10:00 AM".' };
  const nowMs = now.getTime();
  if (start.getTime() < nowMs + MIN_NOTICE_MIN * 60_000) {
    return { ok: false, error: `Scheduled slots must start at least ${MIN_NOTICE_MIN} minutes from now. Pick a later slot or book now.` };
  }
  if (start.getTime() > nowMs + MAX_AHEAD_DAYS * 86_400_000) {
    return { ok: false, error: `Bookings can be scheduled up to ${MAX_AHEAD_DAYS} days ahead.` };
  }
  return { ok: true, scheduledFor: start.toISOString(), dispatchAt: new Date(start.getTime() - DISPATCH_LEAD_MIN * 60_000).toISOString() };
}

// True while a scheduled booking must stay with us and not be offered to drivers yet.
function isHeldForSchedule(trip, now = new Date()) {
  return Boolean(trip && trip.dispatchMode === 'SCHEDULED' && trip.status === 'CREATED' && trip.dispatchAt
    && new Date(trip.dispatchAt).getTime() > now.getTime());
}

// Scheduled bookings whose dispatch time has arrived and are still waiting to be sent out.
function dueScheduledTrips(trips, now = new Date()) {
  return (trips || []).filter(t => t && t.dispatchMode === 'SCHEDULED' && t.status === 'CREATED' && t.dispatchAt
    && new Date(t.dispatchAt).getTime() <= now.getTime());
}

module.exports = { parseSlotStart, validateSchedule, isHeldForSchedule, dueScheduledTrips, DISPATCH_LEAD_MIN, MIN_NOTICE_MIN, MAX_AHEAD_DAYS };
