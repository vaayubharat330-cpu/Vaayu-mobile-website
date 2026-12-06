'use strict';
// A cancelled Business order is history only: it must not count as an order, as spend, or as a late delivery.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
process.env.VAAYU_DATA_FILE = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'vaayu-cancel-stats-')), 'store.json');
const db = require('../../src/db/database');
const slaService = require('../../src/services/slaService').slaService || require('../../src/services/slaService');

test('cancelled orders stay listed but are not counted, billed or measured', () => {
  const merchant = db.createMerchant({ businessName: 'Stats Co', contactName: 'A', phone: '9000000077', category: 'Retail Store' });
  const state = db.getDb();
  const mk = (id, status, fare) => ({ id, merchantId: merchant.id, status, totalFare: fare, createdAt: new Date().toISOString() });
  state.trips = [...(state.trips || []), mk('t1', 'DELIVERED', 200), mk('t2', 'CANCELLED', 262), mk('t3', 'CANCELLED', 266)];
  db.saveDb(state);
  const month = new Date().toISOString().slice(0, 7);
  const summary = db.getMerchantOrders(merchant.id, month);
  assert.equal(summary.count, 1);
  assert.equal(summary.completedCount, 1);
  assert.equal(summary.totalSpend, 200);
  assert.equal(summary.orders.length, 3);
  const sla = slaService.getMerchantSlaMetrics(merchant.id);
  assert.equal(sla.totalOrders, 1);
});
