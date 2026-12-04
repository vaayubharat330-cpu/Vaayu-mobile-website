'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { redactTripSecrets, redactJsonBody, MASK } = require('../../src/security/tripSecretRedaction');

// Sender (booking customer) 98765 43210, separate receiver 91234 56789.
const trip = {
  id: 'ORD-1', customerId: 'cust_1', customerPhone: '+91 98765 43210', merchantId: 'm_1',
  receiverPhone: '9123456789', pickupOtp: '1234', deliveryOtp: '5678', trackingToken: 'tok', status: 'IN_TRANSIT'
};
const sender = { id: 'cust_1', role: 'CUSTOMER', phone: '+919876543210' };
const receiver = { id: 'cust_r', role: 'CUSTOMER', phone: '+91 91234 56789' };

test('sender sees the pickup OTP and tracking token, not the receiver\'s delivery OTP', () => {
  const out = redactTripSecrets({ trip }, sender);
  assert.equal(out.trip.pickupOtp, '1234');
  assert.equal('deliveryOtp' in out.trip, false);
  assert.equal(out.trip.trackingToken, 'tok');
});

test('receiver (matched by verified phone) sees the delivery OTP, not the pickup OTP', () => {
  const out = redactTripSecrets(trip, receiver);
  assert.equal(out.deliveryOtp, '5678');
  assert.equal('pickupOtp' in out, false);
  assert.equal(out.trackingToken, 'tok');
});

test('when no separate receiver is named, the sender holds both OTPs', () => {
  const out = redactTripSecrets({ ...trip, receiverPhone: null }, sender);
  assert.equal(out.pickupOtp, '1234');
  assert.equal(out.deliveryOtp, '5678');
});

test('when the receiver phone is the sender\'s own phone, the sender holds both OTPs', () => {
  const out = redactTripSecrets({ ...trip, receiverPhone: '98765-43210' }, sender);
  assert.equal(out.deliveryOtp, '5678');
});

test('owning merchant sees the pickup OTP but not the receiver\'s delivery OTP', () => {
  const out = redactTripSecrets(trip, { id: 'u_9', role: 'MERCHANT', merchantId: 'm_1', phone: '9000000000' });
  assert.equal(out.pickupOtp, '1234');
  assert.equal('deliveryOtp' in out, false);
});

test('driver never sees OTPs or tracking token, nested anywhere', () => {
  const payload = { success: true, trips: [trip], data: { activeTrip: { ...trip } } };
  const out = redactTripSecrets(payload, { id: 'drv_1', role: 'DRIVER', phone: '9123456789' });
  for (const t of [out.trips[0], out.data.activeTrip]) {
    assert.equal('pickupOtp' in t, false);
    assert.equal('deliveryOtp' in t, false);
    assert.equal('trackingToken' in t, false);
    assert.equal(t.status, 'IN_TRANSIT');
  }
  assert.equal(payload.trips[0].pickupOtp, '1234', 'original must not be mutated');
});

test('unrelated customers and anonymous callers see nothing', () => {
  for (const user of [{ id: 'cust_2', role: 'CUSTOMER', phone: '9000011111' }, { id: 'cust_3', role: 'CUSTOMER' }, null]) {
    const out = redactTripSecrets(trip, user);
    assert.equal('pickupOtp' in out, false);
    assert.equal('deliveryOtp' in out, false);
    assert.equal('trackingToken' in out, false);
  }
});

test('admins see masked OTPs but keep the tracking token for support', () => {
  const out = redactTripSecrets(trip, { id: 'adm', role: 'SUPER_ADMIN' });
  assert.equal(out.pickupOtp, MASK);
  assert.equal(out.deliveryOtp, MASK);
  assert.equal(out.trackingToken, 'tok');
});

test('JSON bodies are redacted; non-JSON and secret-free bodies pass through unchanged', () => {
  const red = JSON.parse(redactJsonBody(JSON.stringify({ trip }), { id: 'drv', role: 'DRIVER' }));
  assert.equal('deliveryOtp' in red.trip, false);
  assert.equal(redactJsonBody('not json pickupOtp', null), 'not json pickupOtp');
  const clean = JSON.stringify({ ok: true });
  assert.equal(redactJsonBody(clean, null), clean);
});

test('cyclic structures do not crash', () => {
  const a = { ...trip }; a.self = a;
  const out = redactTripSecrets(a, null);
  assert.equal('pickupOtp' in out, false);
});
