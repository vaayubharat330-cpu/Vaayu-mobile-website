'use strict';
// There is no public support number yet. "Request a call back" and driver SOS have to reach the admin panel:
// a stored ticket or alert, plus a live push to admins on the staff-only support room.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const dotenv = require(path.join(__dirname, '..', '..', 'node_modules', 'dotenv'));
const jwt = require(path.join(__dirname, '..', '..', 'node_modules', 'jsonwebtoken'));
const WebSocket = require(path.join(__dirname, '..', '..', 'node_modules', 'ws'));

const envFile = path.resolve(__dirname, '..', '..', '.env');
const parsed = fs.existsSync(envFile) ? dotenv.parse(fs.readFileSync(envFile)) : {};
const secret = process.env.VAAYU_TEST_JWT_SECRET || parsed.JWT_SECRET || '';
const base = process.env.VAAYU_TEST_BASE || 'http://127.0.0.1:4000';
const wsBase = base.replace(/^http/, 'ws');
const token = (user) => jwt.sign({ ...user, city: 'Hyderabad' }, secret, { algorithm: 'HS256', expiresIn: 600 });

async function request(method, url, auth, body) {
  const options = { method, headers: auth ? { Authorization: `Bearer ${auth}` } : {} };
  if (body !== undefined) { options.headers['Content-Type'] = 'application/json'; options.body = JSON.stringify(body); }
  const res = await fetch(base + url, options);
  const text = await res.text();
  let data; try { data = JSON.parse(text); } catch (_) { data = { raw: text }; }
  return { status: res.status, data };
}

// An admin socket on the staff-only support room that records every event it gets.
function adminListener(adminToken) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`${wsBase}/ws?token=${adminToken}`);
    const events = [];
    const timer = setTimeout(() => { ws.terminate(); reject(new Error('Timed out joining support room')); }, 5000);
    ws.on('open', () => ws.send(JSON.stringify({ action: 'join', room: 'admin:support' })));
    ws.on('message', raw => {
      const m = JSON.parse(raw);
      events.push(m);
      if (m.event === 'room_joined' && m.room === 'admin:support') {
        clearTimeout(timer);
        assert.equal(m.success, true, 'admin joins the control tower room');
        resolve({ ws, events });
      }
    });
    ws.on('error', reject);
  });
}

async function waitForEvent(events, predicate, ms = 5000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    const hit = events.find(predicate);
    if (hit) return hit;
    await new Promise(r => setTimeout(r, 50));
  }
  return null;
}

async function signUp(admin, phone, name) {
  const sent = await request('POST', '/api/auth/send-otp', null, { phone, isSignUp: true, name });
  assert.equal(sent.data.success, true, JSON.stringify(sent.data));
  const code = (await request('GET', '/api/admin/otp/requests', admin)).data.requests.find(q => q.id === sent.data.challengeId).code;
  const verified = await request('POST', '/api/auth/verify-otp', null, { phone, otp: code, isSignUp: true, name });
  assert.ok(verified.data.token, JSON.stringify(verified.data));
  return verified.data;
}

test('Call-back requests and driver SOS reach the admin panel', async () => {
  assert.ok(secret.length >= 32, 'JWT secret must be at least 32 chars');
  const suffix = String(Math.floor(10000 + Math.random() * 90000));
  const admin = token({ id: 'adm_callback', name: 'Callback Admin', phone: '9999933333', role: 'ADMIN' });
  const listener = await adminListener(admin);
  try {
    // A fleet owner (outside partner) may not listen to support alerts: they carry customer phone numbers.
    const fleetOwner = token({ id: 'fo_callback_' + suffix, name: 'Fleet Owner', phone: '93333' + suffix, role: 'FLEET_OWNER' });
    const refused = await new Promise((resolve, reject) => {
      const ws = new WebSocket(`${wsBase}/ws?token=${fleetOwner}`);
      const timer = setTimeout(() => { ws.terminate(); reject(new Error('No answer to the fleet owner join')); }, 5000);
      ws.on('open', () => ws.send(JSON.stringify({ action: 'join', room: 'admin:support' })));
      ws.on('message', raw => { const m = JSON.parse(raw); if (m.event === 'room_joined' || m.event === 'error' || m.event === 'room_join_denied') { clearTimeout(timer); ws.close(); resolve(m); } });
      ws.on('error', reject);
    });
    assert.notEqual(refused.success, true, 'fleet owner is kept out of the support room: ' + JSON.stringify(refused));

    const { token: customer, user } = await signUp(admin, '98777' + suffix, 'Callback Customer');

    // Not signed in: refused.
    assert.equal((await request('POST', '/api/support/callback-request', null, {})).status, 401);
    // Bad input is refused.
    assert.equal((await request('POST', '/api/support/callback-request', customer, { reason: 'x'.repeat(201) })).status, 400);

    const first = await request('POST', '/api/support/callback-request', customer, { reason: 'Parcel question' });
    assert.equal(first.status, 200, JSON.stringify(first.data));
    assert.equal(first.data.success, true);
    assert.equal(first.data.alreadyRequested, false);
    const ticket = first.data.ticket;
    assert.equal(ticket.issueCategory, 'Call back request');
    assert.equal(ticket.customerPhone, user.phone, 'the team gets the number to call');
    assert.match(ticket.subject, /Parcel question/);

    // Asking again does not pile up duplicates.
    const again = await request('POST', '/api/support/callback-request', customer, {});
    assert.equal(again.data.alreadyRequested, true);
    assert.equal(again.data.ticket.id, ticket.id);

    // Stored where the admin panel reads tickets, and pushed live.
    const adminTickets = (await request('GET', '/api/admin/support/tickets', admin)).data.tickets || [];
    assert.equal(adminTickets.filter(t => t.customerId === user.id && t.issueCategory === 'Call back request').length, 1);
    const pushed = await waitForEvent(listener.events, m => m.event === 'support_ticket_created' && m.data && m.data.ticketId === ticket.id);
    assert.ok(pushed, 'admin panel is told about the call-back request live');
    assert.equal(pushed.data.customerPhone, user.phone);

    // The customer sees it in their own tickets.
    const mine = (await request('GET', '/api/support/tickets', customer)).data.tickets || [];
    assert.ok(mine.some(t => t.id === ticket.id));

    // An ordinary ticket is pushed live too.
    const raised = await request('POST', '/api/support/tickets/create', customer, { category: 'Billing', subject: 'Charged twice' });
    assert.equal(raised.data.success, true, JSON.stringify(raised.data));
    assert.ok(await waitForEvent(listener.events, m => m.event === 'support_ticket_created' && m.data && m.data.ticketId === raised.data.ticket.id));

    // Once resolved, a new call-back request opens a fresh ticket.
    const resolved = await request('POST', '/api/admin/support/update', admin, { ticketId: ticket.id, reply: 'Called, sorted.', status: 'RESOLVED', assignedAgent: 'Callback Admin' });
    assert.equal(resolved.status, 200, JSON.stringify(resolved.data));
    const fresh = await request('POST', '/api/support/callback-request', customer, {});
    assert.equal(fresh.data.alreadyRequested, false);
    assert.notEqual(fresh.data.ticket.id, ticket.id);

    // ---- Driver SOS: stored with the real location, pushed live, and an operator marks it handled.
    const created = await request('POST', '/api/admin/drivers/create', admin, { name: 'SOS Driver', phone: '91555' + suffix, vehicleId: 'v_2w', vehicleNumber: 'TS09SO' + suffix.slice(0, 4), city: 'Hyderabad' });
    assert.equal(created.status, 201, JSON.stringify(created.data));
    const driver = created.data.driver;
    const driverToken = token({ id: driver.userId, name: driver.name, phone: driver.phone, role: 'DRIVER' });

    const sos = await request('POST', '/api/safety/sos-trigger', driverToken, { lat: 17.41234, lng: 78.45678 });
    assert.equal(sos.status, 200, JSON.stringify(sos.data));
    const alert = sos.data.alert;
    assert.equal(alert.driverId, driver.id);
    assert.equal(alert.driverPhone, driver.phone);
    assert.equal(alert.lat, 17.41234);
    assert.equal(alert.status, 'OPEN');
    assert.deepEqual(alert.notifiedContacts, ['VAAYU admin panel'], 'no claim that police were called');
    assert.doesNotMatch(sos.data.message, /sent to emergency services/i);

    const sosPush = await waitForEvent(listener.events, m => m.event === 'driver_sos' && m.data && m.data.id === alert.id);
    assert.ok(sosPush, 'admin panel is told about the SOS live');

    // A driver cannot read or resolve the alert list.
    assert.equal((await request('GET', '/api/safety/alerts', driverToken)).status, 403);
    assert.equal((await request('POST', '/api/safety/alerts/resolve', driverToken, { id: alert.id })).status, 403);

    const list = (await request('GET', '/api/safety/alerts', admin)).data.alerts;
    assert.equal(list[0].id, alert.id, 'newest alert first');
    const handled = await request('POST', '/api/safety/alerts/resolve', admin, { id: alert.id, note: 'Called driver, flat tyre.' });
    assert.equal(handled.status, 200, JSON.stringify(handled.data));
    assert.equal(handled.data.alert.status, 'RESOLVED');
    assert.equal(handled.data.alert.resolutionNote, 'Called driver, flat tyre.');
    assert.equal((await request('POST', '/api/safety/alerts/resolve', admin, { id: 'SOS_missing' })).status, 404);
  } finally {
    listener.ws.close();
  }
});
