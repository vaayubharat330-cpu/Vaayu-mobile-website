'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createDriverOnboarding, STATUS } = require('../../src/services/driverOnboarding');
const { render, TEMPLATES } = require('../../src/services/driverMessages');

function setup() {
  const store = { driver_consents: [{ driverId: 'd1', language: 'te' }], driver_documents: [] };
  let t = new Date('2026-12-01T10:00:00Z');
  const db = { getDb: () => store, saveDb: () => {}, getDriverDocuments: (id) => store.driver_documents.filter(d => d.driverId === id) };
  const ob = createDriverOnboarding({ db, now: () => t });
  return { store, ob, tick: (ms) => { t = new Date(t.getTime() + ms); } };
}
const verify = (store, type) => store.driver_documents.push({ driverId: 'd1', docType: type, status: 'VERIFIED' });

test('every message exists in English, Hindi and Telugu, and fills its blanks', () => {
  for (const [event, t] of Object.entries(TEMPLATES)) for (const lang of ['en', 'hi', 'te']) assert.ok(t[lang] && t[lang].length > 10, `${event} ${lang}`);
  assert.match(render('POLICE_SUBMITTED', 'hi', { reference: 'ACK-77' }), /ACK-77/);
  assert.equal(render('APPROVED', 'xx'), TEMPLATES.APPROVED.en, 'an unknown language falls back to English');
});

test('a driver goes from agreeing, to documents, to the police check, to cleared; each step is recorded and told to the driver', () => {
  const { store, ob } = setup();
  ob.started('d1');
  assert.equal(ob.getCase('d1').status, STATUS.APPLIED);
  assert.equal(ob.inbox('d1')[0].language, 'te', 'messages use the language the driver agreed in');

  // A bad photo: asks again with the reason, and the case says so.
  ob.documentChecked('d1', 'DRIVING_LICENSE', { approved: false, reason: 'The photo is blurry.' });
  assert.equal(ob.getCase('d1').status, STATUS.NEEDS_ATTENTION);

  // Four good documents.
  for (const type of ['DRIVING_LICENSE', 'PAN', 'VEHICLE_PHOTO']) { verify(store, type); ob.documentChecked('d1', type, { approved: true }); }
  assert.equal(ob.getCase('d1').status, STATUS.DOCUMENTS_IN);
  verify(store, 'PROFILE_PHOTO'); ob.documentChecked('d1', 'PROFILE_PHOTO', { approved: true });
  assert.equal(ob.getCase('d1').status, STATUS.POLICE_PENDING);
  assert.ok(ob.inbox('d1').some(m => m.event === 'DOCUMENTS_COMPLETE'));

  // Not active before the police answer.
  assert.equal(ob.setAccess('d1', STATUS.ACTIVE, { id: 'adm' }).status, 409);
  // The legal team sends it: a reference is required.
  assert.equal(ob.submitToPolice('d1', {}, { id: 'legal1' }).status, 400);
  assert.equal(ob.submitToPolice('d1', { reference: 'PV-2026-0042', agency: 'Local police station' }, { id: 'legal1' }).success, true);
  assert.equal(ob.getCase('d1').status, STATUS.POLICE_SUBMITTED);
  assert.equal(ob.submitToPolice('d1', { reference: 'again' }, { id: 'legal1' }).status, 409, 'cannot be sent twice');

  assert.equal(ob.recordPoliceOutcome('d1', { outcome: 'MAYBE' }, { id: 'legal1' }).status, 400);
  assert.equal(ob.recordPoliceOutcome('d1', { outcome: 'CLEARED', validUntil: '2027-12-01' }, { id: 'legal1' }).success, true);
  assert.equal(ob.getCase('d1').status, STATUS.CLEARED);
  assert.ok(ob.inbox('d1').some(m => m.event === 'APPROVED'));
  assert.equal(ob.setAccess('d1', STATUS.ACTIVE, { id: 'adm' }).success, true);

  const history = ob.getCase('d1').history.map(h => h.to);
  assert.deepEqual(history, ['APPLIED', 'NEEDS_ATTENTION', 'DOCUMENTS_IN', 'POLICE_PENDING', 'POLICE_SUBMITTED', 'CLEARED', 'ACTIVE']);
});

test('an adverse police result is not approved and cannot be made active', () => {
  const { store, ob } = setup();
  ob.started('d1');
  for (const type of ['DRIVING_LICENSE', 'PAN', 'VEHICLE_PHOTO', 'PROFILE_PHOTO']) { verify(store, type); ob.documentChecked('d1', type, { approved: true }); }
  ob.submitToPolice('d1', { reference: 'PV-1' }, { id: 'l' });
  ob.recordPoliceOutcome('d1', { outcome: 'ADVERSE', notes: 'Record found' }, { id: 'l' });
  assert.equal(ob.getCase('d1').status, STATUS.ADVERSE);
  assert.ok(ob.inbox('d1').some(m => m.event === 'NOT_APPROVED'));
  assert.equal(ob.setAccess('d1', STATUS.ACTIVE, { id: 'adm' }).status, 409);
});

test('reminders go out once each at 1, 3 and 7 days, only to drivers who stopped part-way', () => {
  const { ob, tick } = setup();
  ob.started('d1');
  assert.equal(ob.runReminders(), 0, 'nothing on day 0');
  tick(25 * 3600 * 1000);
  assert.equal(ob.runReminders(), 1);
  assert.equal(ob.runReminders(), 0, 'the same reminder is not sent twice');
  tick(2 * 24 * 3600 * 1000);
  assert.equal(ob.runReminders(), 1);
  tick(4 * 24 * 3600 * 1000);
  assert.equal(ob.runReminders(), 1);
  assert.deepEqual(ob.inbox('d1').filter(m => m.event.startsWith('REMINDER')).map(m => m.event).sort(), ['REMINDER_1', 'REMINDER_3', 'REMINDER_7']);
});

test('date of birth and emergency contact are checked', () => {
  const { ob } = setup();
  ob.started('d1');
  assert.equal(ob.saveDetails('d1', { dateOfBirth: '2015-01-01' }).success, false, 'under 18');
  assert.equal(ob.saveDetails('d1', { emergencyContact: { name: 'Asha', phone: '123' } }).success, false);
  const ok = ob.saveDetails('d1', { dateOfBirth: '1990-05-17', emergencyContact: { name: 'Asha', phone: '+91 98765 43210' } });
  assert.equal(ok.details.emergencyContact.phone, '9876543210');
});

test('the legal team access log records who looked at what', () => {
  const { ob } = setup();
  ob.logAccess({ actor: { id: 'legal1', role: 'LEGAL' }, driverId: 'd1', action: 'VIEW_CASE' });
  assert.equal(ob.accessLog('d1')[0].action, 'VIEW_CASE');
});

test('name, current address and typed bank details are checked, and only the last four account digits are kept', () => {
  const { ob } = setup();
  ob.started('d1');
  assert.equal(ob.saveDetails('d1', { fullName: 'Ra' }).success, false);
  assert.equal(ob.saveDetails('d1', { currentAddress: { line: '12 MG Road', city: 'Hyderabad', pincode: '5000' } }).success, false, 'short pincode');
  assert.equal(ob.saveDetails('d1', { bank: { holderName: 'Ravi Kumar', ifsc: 'SBIN123', accountNumber: '123456789012' } }).success, false, 'bad IFSC');
  assert.equal(ob.saveDetails('d1', { bank: { holderName: 'Ravi Kumar', ifsc: 'SBIN0001234', accountNumber: '1234' } }).success, false, 'short account');
  const ok = ob.saveDetails('d1', {
    fullName: '  Ravi   Kumar Reddy ',
    currentAddress: { line: '12 MG Road, Ameerpet', city: 'Hyderabad', pincode: '500016' },
    bank: { holderName: 'Ravi Kumar Reddy', ifsc: 'sbin0001234', accountNumber: '1234 5678 9012' },
  });
  assert.equal(ok.success, true);
  assert.equal(ok.details.fullName, 'Ravi Kumar Reddy');
  assert.deepEqual(ok.details.bank, { holderName: 'Ravi Kumar Reddy', ifsc: 'SBIN0001234', accountLast4: '9012', source: 'TYPED', verified: false });
  assert.ok(!JSON.stringify(ok.details).includes('123456789012'), 'the full account number is never kept');
});

test('a driver of a Business\'s own vehicle needs only a verified driving licence to reach the police check', () => {
  const store = { driver_consents: [{ driverId: 'd1', language: 'en' }], driver_documents: [] };
  const db = { getDb: () => store, saveDb: () => {}, getDriverDocuments: (id) => store.driver_documents.filter(d => d.driverId === id), getDrivers: () => [{ id: 'd1', merchantId: 'm1' }] };
  const ob = createDriverOnboarding({ db, now: () => new Date('2026-12-01T10:00:00Z') });
  ob.started('d1');
  store.driver_documents.push({ driverId: 'd1', docType: 'DRIVING_LICENSE', status: 'VERIFIED' });
  ob.documentChecked('d1', 'DRIVING_LICENSE', { approved: true });
  assert.equal(ob.getCase('d1').status, STATUS.POLICE_PENDING);
  assert.equal(ob.setAccess('d1', STATUS.ACTIVE, { id: 'adm' }).status, 409, 'still no access before the police answer');
});
