process.env.NODE_ENV = 'test';
const test = require('node:test');
const assert = require('node:assert/strict');
const { parseDocumentText, shutdown } = require('../../src/services/kycLocalReader');
const { assess } = require('../../src/services/kycAiAssessment');

test.after(() => shutdown && shutdown());

test('a bank passbook page is recognised and only the last four account digits are read', () => {
  const r = parseDocumentText('STATE BANK OF INDIA\nPassbook\nCustomer Name: RAVI KUMAR REDDY\nAccount No: 12345678901\nIFSC: SBIN0001234\nBranch: AMEERPET', 'BANK_PASSBOOK');
  assert.equal(r.documentType, 'BANK_PASSBOOK');
  assert.equal(r.fields.ifsc, 'SBIN0001234');
  assert.equal(r.fields.accountLast4, '8901');
  assert.equal(r.fields.name, 'RAVI KUMAR REDDY');
  assert.ok(!JSON.stringify(r.fields).includes('12345678901'));
});

test('a PUC certificate is recognised with its vehicle and validity', () => {
  const r = parseDocumentText('POLLUTION UNDER CONTROL CERTIFICATE\nVehicle No: TS09AB1234\nTested on 01/02/2026\nValid Upto: 31/01/2027', 'PUC');
  assert.equal(r.documentType, 'PUC');
  assert.equal(r.fields.vehicleNumber, 'TS09AB1234');
  assert.equal(r.fields.validUntil, '2027-01-31');
});

test('assessment: a clear passbook passes, a bad IFSC asks for a retake, an expired PUC is refused', () => {
  const base = { confidence: 0.95, signals: { documentLike: true, imageQuality: 'PASS', faceCount: 0 } };
  const now = new Date('2026-12-13T00:00:00Z');
  const good = assess({ documentType: 'BANK_PASSBOOK', reading: { ...base, documentType: 'BANK_PASSBOOK', fields: { ifsc: 'SBIN0001234', accountLast4: '8901', name: 'RAVI KUMAR REDDY' } }, now });
  assert.equal(good.clear, true);
  const bad = assess({ documentType: 'BANK_PASSBOOK', reading: { ...base, documentType: 'BANK_PASSBOOK', fields: { ifsc: 'SBIN123', accountLast4: '8901', name: 'RAVI KUMAR REDDY' } }, now });
  assert.equal(bad.clear, false);
  assert.ok(bad.retake.length > 0);
  const old = assess({ documentType: 'PUC', reading: { ...base, documentType: 'PUC', fields: { vehicleNumber: 'TS09AB1234', validUntil: '2025-01-31' } }, now });
  assert.ok(old.hard.includes('EXPIRED_DOCUMENT'));
});
