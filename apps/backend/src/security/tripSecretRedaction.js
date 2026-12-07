'use strict';

// Single choke point for trip secrets (pickup OTP, delivery OTP, public tracking token).
//
// Policy (two OTPs, one per hand-over):
// - Pickup OTP: belongs to the sender. The booking customer (or owning merchant) sees it and
//   reads it out to the driver at pickup.
// - Delivery OTP: belongs to the receiver. A signed-in customer whose verified phone matches the
//   trip's receiverPhone sees it and reads it out to the driver at drop. When no separate receiver
//   was named, or the receiver is the booking customer, the booking customer sees it too.
// - Tracking token: sender and receiver (to share/open the live tracking link) and admins.
// - Admin roles see both OTPs masked. Drivers and everyone else never receive any of the three.
const SECRET_FIELDS = ['pickupOtp', 'deliveryOtp', 'trackingToken'];
const OTP_FIELDS = ['pickupOtp', 'deliveryOtp'];
const ADMIN_ROLES = new Set(['ADMIN', 'SUPER_ADMIN', 'OPS_ADMIN', 'FINANCE_ADMIN', 'SUPPORT_ADMIN', 'FLEET_ADMIN']);
const MASK = '****';
const MAX_DEPTH = 8;

// Each extra stop carries its own code (`stopOtp`); only the booking customer sees them, admins see them masked.
function hasStopCodes(obj) {
  return Array.isArray(obj.intermediateStops) && obj.intermediateStops.some(s => s && s.stopOtp !== undefined);
}

function redactStopCodes(copy, mode) {
  if (!hasStopCodes(copy) || mode === 'keep') return;
  copy.intermediateStops = copy.intermediateStops.map(s => {
    if (!s || s.stopOtp === undefined) return s;
    const next = { ...s };
    if (mode === 'mask') next.stopOtp = MASK; else delete next.stopOtp;
    return next;
  });
}

function hasSecretField(obj) {
  if (hasStopCodes(obj)) return true;
  for (const field of SECRET_FIELDS) {
    if (Object.prototype.hasOwnProperty.call(obj, field)) return true;
  }
  return false;
}

function normalizePhone(value) {
  const digits = String(value || '').replace(/\D/g, '');
  return digits.length >= 10 ? digits.slice(-10) : null;
}

function isTripOwner(trip, user) {
  if (!user || !user.id) return false;
  if (user.role === 'CUSTOMER') return trip.customerId === user.id;
  if (user.role === 'MERCHANT') {
    const merchantIds = [user.merchantId, user.tenantId, user.id].filter(Boolean);
    return merchantIds.includes(trip.merchantId) || merchantIds.includes(trip.merchant_id) || merchantIds.includes(trip.tenantId) || trip.customerId === user.id;
  }
  return false;
}

// The receiver is identified by the phone number verified at login (carried in the JWT).
function isTripReceiver(trip, user) {
  if (!user || user.role !== 'CUSTOMER') return false;
  const receiver = normalizePhone(trip.receiverPhone);
  return Boolean(receiver) && receiver === normalizePhone(user.phone);
}

function senderIsReceiver(trip) {
  const receiver = normalizePhone(trip.receiverPhone);
  if (!receiver) return true;
  const sender = normalizePhone(trip.customerPhone) || normalizePhone(trip.senderPhone);
  return Boolean(sender) && sender === receiver;
}

function redactObject(trip, user) {
  const copy = { ...trip };
  const owner = isTripOwner(trip, user);
  const receiver = isTripReceiver(trip, user);
  if (owner || receiver) {
    // The driver's net payout is between the driver and VAAYU; senders and receivers see the fare.
    delete copy.driverEarnings;
    // While an offer waits on a driver's answer no driver has taken the order: senders and receivers
    // do not get that driver's name, phone or vehicle.
    if (copy.status === 'DRIVER_ASSIGNED') copy.driver = null;
    if (!owner) delete copy.pickupOtp;
    if (!receiver && !(owner && senderIsReceiver(trip))) delete copy.deliveryOtp;
    redactStopCodes(copy, owner ? 'keep' : 'delete');
    return copy;
  }
  if (user && ADMIN_ROLES.has(user.role)) {
    for (const field of OTP_FIELDS) {
      if (copy[field] !== undefined && copy[field] !== null) copy[field] = MASK;
    }
    redactStopCodes(copy, 'mask');
    return copy;
  }
  for (const field of SECRET_FIELDS) delete copy[field];
  redactStopCodes(copy, 'delete');
  return copy;
}

// Returns a redacted copy of value; the original is never mutated. Returns the same
// reference when nothing needed changing so callers can skip re-serialisation.
function redactTripSecrets(value, user, depth = 0, seen = new WeakSet()) {
  if (value === null || typeof value !== 'object' || depth > MAX_DEPTH) return value;
  if (seen.has(value)) return value;
  seen.add(value);

  if (Array.isArray(value)) {
    let changed = false;
    const out = value.map(item => {
      const next = redactTripSecrets(item, user, depth + 1, seen);
      if (next !== item) changed = true;
      return next;
    });
    return changed ? out : value;
  }

  let current = hasSecretField(value) ? redactObject(value, user) : value;
  let changed = current !== value;
  for (const [key, child] of Object.entries(current)) {
    if (child === null || typeof child !== 'object') continue;
    const next = redactTripSecrets(child, user, depth + 1, seen);
    if (next !== child) {
      if (!changed) { current = { ...current }; changed = true; }
      current[key] = next;
    }
  }
  return changed ? current : value;
}

// Redacts a serialised JSON body. Non-JSON or unparsable bodies pass through untouched.
function redactJsonBody(body, user) {
  const text = Buffer.isBuffer(body) ? body.toString('utf8') : body;
  if (typeof text !== 'string' || !/pickupOtp|deliveryOtp|trackingToken|stopOtp/.test(text)) return body;
  let parsed;
  try { parsed = JSON.parse(text); } catch (_) { return body; }
  const redacted = redactTripSecrets(parsed, user);
  if (redacted === parsed) return body;
  return JSON.stringify(redacted);
}

// Wraps res.end so every JSON response under /api/ is redacted for req.user at send time.
// Must be installed before any handler writes headers. Content-Length set by a handler is
// corrected when the body length changes.
function installResponseRedaction(req, res) {
  const originalEnd = res.end;
  const originalWriteHead = res.writeHead;
  let pendingHeaders = null;

  res.writeHead = function deferredWriteHead(statusCode, ...rest) {
    pendingHeaders = [statusCode, ...rest];
    return res;
  };

  function flushHeaders(newLength) {
    if (!pendingHeaders) return;
    const [statusCode, ...rest] = pendingHeaders;
    pendingHeaders = null;
    let headers = rest.find(arg => arg && typeof arg === 'object');
    if (headers && newLength !== null) {
      headers = { ...headers };
      for (const key of Object.keys(headers)) {
        if (key.toLowerCase() === 'content-length') headers[key] = newLength;
      }
      const reason = rest.find(arg => typeof arg === 'string');
      return reason ? originalWriteHead.call(res, statusCode, reason, headers) : originalWriteHead.call(res, statusCode, headers);
    }
    return originalWriteHead.call(res, statusCode, ...rest);
  }

  const originalWrite = res.write;
  res.write = function flushingWrite(...args) {
    flushHeaders(null);
    return originalWrite.apply(res, args);
  };

  res.end = function redactingEnd(chunk, ...rest) {
    let body = chunk;
    let newLength = null;
    const encoding = String(res.getHeader('content-encoding') || pendingHeaderValue('content-encoding') || '');
    const contentType = String(res.getHeader('content-type') || pendingHeaderValue('content-type') || '');
    if (chunk !== undefined && chunk !== null && typeof chunk !== 'function' && !encoding && /json/i.test(contentType)) {
      const redacted = redactJsonBody(chunk, req.user || null);
      if (redacted !== chunk) {
        body = redacted;
        newLength = Buffer.byteLength(body);
      }
    }
    flushHeaders(newLength);
    return originalEnd.call(res, body, ...rest);
  };

  function pendingHeaderValue(name) {
    if (!pendingHeaders) return null;
    const headers = pendingHeaders.find(arg => arg && typeof arg === 'object');
    if (!headers) return null;
    for (const [key, value] of Object.entries(headers)) {
      if (key.toLowerCase() === name) return value;
    }
    return null;
  }
}

module.exports = { redactTripSecrets, redactJsonBody, installResponseRedaction, isTripOwner, isTripReceiver, normalizePhone, MASK };
