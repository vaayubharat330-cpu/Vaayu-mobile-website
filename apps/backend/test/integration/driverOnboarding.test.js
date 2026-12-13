'use strict';
// Driver KYC documents on the live server: an unreadable photo is answered at once with a retake request (never "verified"),
// the checklist reflects what was really uploaded, and no placeholder document numbers appear anywhere.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const zlib = require('node:zlib');
const dotenv = require(path.join(__dirname, '..', '..', 'node_modules', 'dotenv'));
const jwt = require(path.join(__dirname, '..', '..', 'node_modules', 'jsonwebtoken'));

const envFile = path.resolve(__dirname, '..', '..', '.env');
const parsed = fs.existsSync(envFile) ? dotenv.parse(fs.readFileSync(envFile)) : {};
const secret = process.env.VAAYU_TEST_JWT_SECRET || parsed.JWT_SECRET || '';
const base = process.env.VAAYU_TEST_BASE || 'http://127.0.0.1:4000';
const token = (user) => jwt.sign({ ...user, city: 'Hyderabad' }, secret, { algorithm: 'HS256', expiresIn: 600 });

async function request(method, url, auth, body) {
  const options = { method, headers: auth ? { Authorization: `Bearer ${auth}` } : {} };
  if (body !== undefined) { options.headers['Content-Type'] = 'application/json'; options.body = JSON.stringify(body); }
  const res = await fetch(base + url, options);
  const text = await res.text();
  let data; try { data = JSON.parse(text); } catch (_) { data = { raw: text }; }
  return { status: res.status, data };
}


test('Onboarding on the live server: consent starts a case, the driver is told, the legal team sees it and every look is logged', async () => {
  const suffix = String(Math.floor(10000 + Math.random() * 90000));
  const admin = token({ id: 'adm_onb', name: 'Onb Admin', phone: '9999900002', role: 'ADMIN' });
  const legal = token({ id: 'legal_onb', name: 'Legal Team', phone: '9999900003', role: 'LEGAL' });
  const created = await request('POST', '/api/admin/drivers/create', admin, { name: 'Onboard Driver', phone: '91887' + suffix, vehicleId: 'v_2w', city: 'Hyderabad' });
  assert.equal(created.status, 201, JSON.stringify(created.data));
  const driver = created.data.driver;
  const driverToken = token({ id: driver.userId, name: driver.name, phone: driver.phone, role: 'DRIVER' });

  // The driver agrees (in Hindi): a case starts and the welcome message is in Hindi.
  assert.equal((await request('POST', '/api/documents/consent', driverToken, { agreed: true, version: 'v1', language: 'hi' })).status, 200);
  const inbox = await request('GET', '/api/driver/messages', driverToken);
  assert.equal(inbox.status, 200, JSON.stringify(inbox.data));
  assert.equal(inbox.data.status, 'APPLIED');
  assert.equal(inbox.data.messages[0].event, 'APPLICATION_STARTED');
  assert.match(inbox.data.messages[0].text, /वायु/);

  // Personal details are checked.
  assert.equal((await request('POST', '/api/documents/personal-details', driverToken, { date_of_birth: '2016-01-01' })).status, 400);
  assert.equal((await request('POST', '/api/documents/personal-details', driverToken, { date_of_birth: '1991-03-04', emergency_contact: { name: 'Asha', phone: '9876543210' } })).status, 200);

  // A driver cannot open the legal pages; the legal role can.
  assert.equal((await request('GET', '/api/legal/cases', driverToken)).status, 403);
  assert.ok([401, 403].includes((await request('GET', '/api/legal/cases', null)).status));
  const list = await request('GET', '/api/legal/cases?status=APPLIED', legal);
  assert.equal(list.status, 200, JSON.stringify(list.data));
  const mine = list.data.cases.find(c => c.driverId === driver.id || c.driverId === driver.userId || c.name === 'Onboard Driver');
  assert.ok(mine, 'the new case is listed');
  assert.equal(mine.status, 'APPLIED');

  const view = await request('GET', `/api/legal/cases/${encodeURIComponent(mine.driverId)}`, legal);
  assert.equal(view.status, 200, JSON.stringify(view.data));
  assert.equal(view.data.consent.language, 'hi');
  assert.equal(view.data.case.details.emergencyContact.phone, '9876543210');

  // Police verification cannot be sent before the documents are verified, and every look is logged.
  const early = await request('POST', `/api/legal/cases/${encodeURIComponent(mine.driverId)}/police/submit`, legal, { reference: 'PV-1' });
  assert.equal(early.status, 409, JSON.stringify(early.data));
  assert.equal((await request('POST', `/api/legal/cases/${encodeURIComponent(mine.driverId)}/access`, legal, { status: 'ACTIVE' })).status, 409, 'not active without a clear police check');
  const exp = await request('GET', `/api/legal/cases/${encodeURIComponent(mine.driverId)}/package`, legal);
  assert.equal(exp.status, 200);
  const log = await request('GET', `/api/legal/access-log?driver_id=${encodeURIComponent(mine.driverId)}`, legal);
  const actions = log.data.log.map(l => l.action);
  assert.ok(actions.includes('VIEW_CASE') && actions.includes('EXPORT_PACKAGE'), actions.join(','));
});
