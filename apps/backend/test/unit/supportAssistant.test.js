'use strict';
// The support assistant answers from the customer's own data and the published prices and rules.
const test = require('node:test');
const assert = require('node:assert/strict');
const { answer, detectIntent, kmIn, kgIn, ticketRef } = require('../../src/services/supportAssistant');

const vehicles = [
  { id: 'v_2w', code: 'V_2W', name: 'Vaayu Express (2W)', capacityKg: 20, icon: '🛵' },
  { id: 'v_3w', code: 'V_3W', name: 'Auto', capacityKg: 500, icon: '🛺' },
  { id: 'v_ace', code: 'V_TATA_ACE', name: 'Tata Ace', capacityKg: 750, icon: '🚚' },
];
const now = Date.parse('2026-12-11T06:00:00Z');
const user = { id: 'c1', name: 'Suraj Kumar', role: 'CUSTOMER' };
const live = {
  id: 'ORD-LIVE1', customerId: 'c1', status: 'DRIVER_ARRIVING', vehicleId: 'v_ace', vehicleName: 'Tata Ace',
  pickupAddress: 'Ameerpet, Hyderabad', dropAddress: 'Kukatpally, Hyderabad', totalFare: 420,
  pickupOtp: '4821', deliveryOtp: '7731', receiverPhone: '9000000000',
  driver: { name: 'Ravi', phone: '9876500000', vehicleNumber: 'TS09AB1234' },
  milestones: { DRIVER_ACCEPTED: new Date(now - 10 * 60000).toISOString() }, createdAt: '2026-12-11T05:40:00Z',
};
const delivered = {
  id: 'ORD-OLD1', customerId: 'c1', status: 'DELIVERED', vehicleName: 'Auto', pickupAddress: 'Madhapur', dropAddress: 'Gachibowli',
  totalFare: 180, fareBreakdown: { driverFare: 150, platformFee: 20, fareGst: 8, platformFeeGst: 2 }, createdAt: '2026-12-09T10:00:00Z',
};

test('understands what people ask, including Hindi and Telugu words', () => {
  assert.equal(detectIntent('where is my driver'), 'track');
  assert.equal(detectIntent('driver kahan hai'), 'track');
  assert.equal(detectIntent('what is my otp'), 'code');
  assert.equal(detectIntent('i want my money back'), 'refund');
  assert.equal(detectIntent('box is broken'), 'damage');
  assert.equal(detectIntent('call me back please'), 'human');
  assert.equal(kmIn('price for 12 km'), 12);
  assert.equal(kgIn('which vehicle for 300 kg'), 300);
  assert.equal(ticketRef('TICK_1a2b3c4d-0000-4ccc-8ddd-9f3c2aabbccd'), 'ABBCCD');
});

test('where is my driver: the live order, driver and buttons to track and call', () => {
  const r = answer({ query: 'Where is my driver?', user, trips: [delivered, live], vehicles, now });
  assert.match(r.reply, /ORD-LIVE1/);
  assert.match(r.reply, /Ravi, TS09AB1234/);
  assert.deepEqual(r.actions.map((a) => a.type), ['open_tracking', 'call', 'message_driver']);
  assert.equal(r.ticket, null);
});

test('codes come from the order; cancel says the real charge right now', () => {
  const codes = answer({ query: 'show my codes', user, trips: [live], vehicles, now });
  assert.match(codes.reply, /Pickup code: 4821/);
  assert.match(codes.reply, /Delivery code: 7731/);
  const cancel = answer({ query: 'can I cancel?', user, trips: [live], vehicles, now });
  assert.match(cancel.reply, /₹\d+/);
  assert.equal(cancel.actions[0].type, 'open_tracking');
});

test('prices for a distance come from the published rate cards', () => {
  const r = answer({ query: 'price for 10 km', user, trips: [], vehicles, now });
  assert.match(r.reply, /About 10 km/);
  assert.match(r.reply, /Tata Ace: ₹\d/);
  const fit = answer({ query: 'which vehicle for 300 kg', user, trips: [], vehicles, now });
  assert.match(fit.reply, /Auto/);
});

test('bill, wallet and an unknown question', () => {
  assert.match(answer({ query: 'my last bill', user, trips: [delivered], vehicles, now }).reply, /Total ₹180/);
  assert.match(answer({ query: 'wallet balance', user, trips: [], vehicles, wallet: { balance: 320 }, now }).reply, /₹320/);
  const unknown = answer({ query: 'zzzz qqq', user, trips: [], vehicles, now });
  assert.equal(unknown.intent, 'unknown');
  assert.equal(unknown.actions[0].type, 'call_back');
});

test('problems become one ticket for the right order; asking again points at the open one', () => {
  const r = answer({ query: 'the fridge arrived broken', user, trips: [delivered], vehicles, now });
  assert.equal(r.ticket.category, 'Goods damaged or missing');
  assert.equal(r.ticket.tripId, 'ORD-OLD1');
  const again = answer({ query: 'the fridge arrived broken', user, trips: [delivered], vehicles, now,
    openTickets: [{ id: 'TICK_abc123', issueCategory: 'Goods damaged or missing', tripId: 'ORD-OLD1' }] });
  assert.equal(again.ticket, null);
  assert.match(again.reply, /#ABC123/);
  assert.equal(answer({ query: 'refund please', user, trips: [], vehicles, now }).ticket.category, 'Refund request');
});
