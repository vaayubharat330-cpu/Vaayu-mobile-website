'use strict';
// Integration tests share one server. Orders an earlier test left waiting for a driver would grab the next
// test's driver, so a test that needs its own driver to get the offer cancels those first, as staff would.
const fs = require('fs');
const path = require('path');
const jwt = require('jsonwebtoken');
const dotenv = require('dotenv');

const OPEN = new Set(['CREATED', 'SEARCHING_DRIVER', 'DRIVER_ASSIGNED']);
const envFile = path.join(__dirname, '..', '..', '.env');
const parsed = fs.existsSync(envFile) ? dotenv.parse(fs.readFileSync(envFile)) : {};

function cleanupAdminToken() {
  const secret = process.env.VAAYU_TEST_JWT_SECRET || parsed.JWT_SECRET || '';
  return jwt.sign({ id: 'adm_test_cleanup', name: 'Test Clean-up', phone: '9999900000', role: 'ADMIN', city: 'Hyderabad' }, secret, { algorithm: 'HS256', expiresIn: 300 });
}

async function clearOpenOrders(base = process.env.VAAYU_TEST_BASE || 'http://127.0.0.1:4000', adminToken = cleanupAdminToken()) {
  const headers = { Authorization: `Bearer ${adminToken}`, 'Content-Type': 'application/json' };
  const res = await fetch(`${base}/api/admin/trips/active`, { headers });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`Test clean-up could not list orders: ${res.status}`);
  for (const t of body.activeTrips || []) {
    if (!OPEN.has(t.status)) continue;
    await fetch(`${base}/api/admin/trips/cancel-override`, { method: 'POST', headers, body: JSON.stringify({ orderId: t.id, reason: 'Test clean-up' }) });
  }
}

module.exports = { clearOpenOrders };
