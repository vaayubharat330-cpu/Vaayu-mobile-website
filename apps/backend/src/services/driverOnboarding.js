'use strict';
// One onboarding case per driver: where they are from first application to approval, what they agreed to, what
// the document checks said, and the police verification the legal team tracks. Every change is added to the
// case history, and every time the legal team looks at a driver's data is written to an access log.
const crypto = require('node:crypto');
const messages = require('./driverMessages');

const STATUS = Object.freeze({
  APPLIED: 'APPLIED',                       // agreed to the checks, documents not complete
  DOCUMENTS_IN: 'DOCUMENTS_IN',             // some documents verified
  NEEDS_ATTENTION: 'NEEDS_ATTENTION',       // the last photo could not be used
  POLICE_PENDING: 'POLICE_PENDING',         // every document verified, waiting for the legal team to send the police check
  POLICE_SUBMITTED: 'POLICE_SUBMITTED',     // sent, waiting for the answer
  CLEARED: 'CLEARED',                       // police check clear: the driver can be made active
  ADVERSE: 'ADVERSE',                       // police check came back adverse
  ACTIVE: 'ACTIVE',
  SUSPENDED: 'SUSPENDED',
  REMOVED: 'REMOVED',
});

const REQUIRED_DOCUMENTS = Object.freeze(['DRIVING_LICENSE', 'PAN', 'VEHICLE_PHOTO', 'PROFILE_PHOTO']);
// A driver of a Business's own vehicle is chosen by the business owner; Vaayu checks only the driving licence.
const LICENCE_ONLY_DOCUMENTS = Object.freeze(['DRIVING_LICENSE']);
const DOCUMENT_NAMES = Object.freeze({
  DRIVING_LICENSE: { en: 'driving licence', hi: 'ड्राइविंग लाइसेंस', te: 'డ్రైవింగ్ లైసెన్స్' },
  PAN: { en: 'PAN card', hi: 'पैन कार्ड', te: 'పాన్ కార్డ్' },
  VEHICLE_PHOTO: { en: 'vehicle photo', hi: 'गाड़ी की फ़ोटो', te: 'వాహనం ఫోటో' },
  PROFILE_PHOTO: { en: 'selfie', hi: 'सेल्फ़ी', te: 'సెల్ఫీ' },
});
const OPEN_STATUSES = new Set([STATUS.APPLIED, STATUS.DOCUMENTS_IN, STATUS.NEEDS_ATTENTION]);
const DAY = 24 * 60 * 60 * 1000;

function createDriverOnboarding({ db, now = () => new Date() }) {
  const load = () => {
    const s = db.getDb();
    for (const k of ['driver_onboarding', 'driver_messages', 'legal_access_log']) if (!Array.isArray(s[k])) s[k] = [];
    return s;
  };
  const stamp = () => now().toISOString();

  function findCase(s, driverId) { return s.driver_onboarding.find(c => c.driverId === driverId) || null; }

  function language(s, driverId) {
    const consents = (s.driver_consents || []).filter(c => c.driverId === driverId);
    return consents.length ? consents[consents.length - 1].language : 'en';
  }

  function queue(s, driverId, event, vars = {}) {
    const lang = language(s, driverId);
    const message = {
      id: `MSG_${crypto.randomUUID()}`, driverId, event, language: lang, channel: 'IN_APP',
      text: messages.render(event, lang, vars), createdAt: stamp(), readAt: null, delivery: 'PENDING',
    };
    s.driver_messages.push(message);
    return message;
  }

  function move(c, to, by, note) {
    if (c.status === to) return;
    c.history.push({ at: stamp(), from: c.status, to, by: by || 'system', note: note || null });
    c.status = to;
    c.updatedAt = stamp();
  }

  function ensureCase(s, driverId) {
    let c = findCase(s, driverId);
    if (!c) {
      c = {
        id: `CASE_${crypto.randomUUID()}`, driverId, status: STATUS.APPLIED, createdAt: stamp(), updatedAt: stamp(),
        history: [{ at: stamp(), from: null, to: STATUS.APPLIED, by: 'driver', note: 'Agreed to the checks' }],
        details: {}, lastRetake: null,
        police: { status: 'NOT_SUBMITTED', agency: null, reference: null, submittedAt: null, outcome: null, outcomeAt: null, validUntil: null, notes: [] },
      };
      s.driver_onboarding.push(c);
      if (db.setDriverAccessLocked) db.setDriverAccessLocked(driverId, true);
    }
    return c;
  }

  /** The driver agreed: the case starts. */
  function started(driverId) {
    const s = load();
    const existing = findCase(s, driverId);
    const c = ensureCase(s, driverId);
    if (!existing) queue(s, driverId, 'APPLICATION_STARTED');
    db.saveDb(s);
    return c;
  }

  /** A photo was checked. [decision] is the outcome the checks gave; [reason] the plain message for a bad one. */
  function documentChecked(driverId, docType, { approved, reason } = {}) {
    const s = load();
    const c = ensureCase(s, driverId);
    const name = (DOCUMENT_NAMES[docType] || { en: 'document' });
    const lang = language(s, driverId);
    if (approved) {
      c.lastRetake = null;
      queue(s, driverId, 'DOCUMENT_VERIFIED', { document: name[lang] || name.en });
    } else {
      c.lastRetake = { docType, reason: reason || null, at: stamp() };
      if (OPEN_STATUSES.has(c.status)) move(c, STATUS.NEEDS_ATTENTION, 'system', `${docType}: ${reason || 'photo not usable'}`);
      queue(s, driverId, 'DOCUMENT_RETAKE', { document: name[lang] || name.en, reason: reason || '' });
    }
    c.updatedAt = stamp();
    db.saveDb(s);
    return refresh(driverId);
  }

  /** Looks at the stored documents and moves the case on when all four are verified. */
  function refresh(driverId) {
    const s = load();
    const c = findCase(s, driverId);
    if (!c) return null;
    const docs = db.getDriverDocuments ? db.getDriverDocuments(driverId) : [];
    const verified = new Set(docs.filter(d => d.status === 'VERIFIED' || d.status === 'APPROVED').map(d => d.docType));
    const prof = (db.getDrivers ? db.getDrivers() : []).find(d => d.id === driverId || d.userId === driverId);
    const REQUIRED = prof && prof.merchantId ? LICENCE_ONLY_DOCUMENTS : REQUIRED_DOCUMENTS;
    const all = REQUIRED.every(t => verified.has(t));
    c.documentsVerified = REQUIRED.filter(t => verified.has(t));
    if (all && OPEN_STATUSES.has(c.status)) {
      move(c, STATUS.POLICE_PENDING, 'system', 'All documents verified');
      queue(s, driverId, 'DOCUMENTS_COMPLETE');
    } else if (!all && verified.size > 0 && c.status === STATUS.APPLIED) {
      move(c, STATUS.DOCUMENTS_IN, 'system', `${verified.size} of ${REQUIRED.length} verified`);
    } else if (!all && c.status === STATUS.NEEDS_ATTENTION && !c.lastRetake) {
      move(c, verified.size ? STATUS.DOCUMENTS_IN : STATUS.APPLIED, 'system', 'Retake accepted');
    }
    db.saveDb(s);
    return c;
  }

  function saveDetails(driverId, d = {}) {
    const s = load();
    const c = ensureCase(s, driverId);
    // All or nothing: a bad field must not leave the good ones half-applied in memory.
    const before = JSON.stringify(c.details || {});
    const out = applyDetails(s, c, d);
    if (!out.success) c.details = JSON.parse(before);
    return out;
  }

  function applyDetails(s, c, d) {
    let touched = false;
    const dob = typeof d.dateOfBirth === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d.dateOfBirth) ? d.dateOfBirth : undefined;
    if (dob) {
      const years = (now() - new Date(dob)) / (365.25 * DAY);
      if (!(years >= 18 && years < 80)) return { success: false, error: 'The driver must be between 18 and 80 years old.' };
      c.details.dateOfBirth = dob; touched = true;
    }
    if (d.emergencyContact && typeof d.emergencyContact === 'object') {
      const name = String(d.emergencyContact.name || '').trim().slice(0, 80);
      const phone = String(d.emergencyContact.phone || '').replace(/\D/g, '').slice(-10);
      if (name && phone.length === 10) { c.details.emergencyContact = { name, phone }; touched = true; }
      else return { success: false, error: 'The emergency contact needs a name and a 10-digit phone number.' };
    }
    if (d.fullName !== undefined) {
      const fullName = String(d.fullName || '').replace(/\s+/g, ' ').trim().slice(0, 80);
      if (fullName.length < 3) return { success: false, error: 'Enter your full name as it is on your documents.' };
      c.details.fullName = fullName; touched = true;
    }
    if (d.currentAddress && typeof d.currentAddress === 'object') {
      const line = String(d.currentAddress.line || '').replace(/\s+/g, ' ').trim().slice(0, 160);
      const city = String(d.currentAddress.city || '').replace(/\s+/g, ' ').trim().slice(0, 60);
      const pincode = String(d.currentAddress.pincode || '').replace(/\D/g, '');
      if (line.length < 6 || !city || !/^[1-9][0-9]{5}$/.test(pincode)) return { success: false, error: 'Enter your current address with city and a 6-digit pincode.' };
      c.details.currentAddress = { line, city, pincode }; touched = true;
    }
    if (d.bank && typeof d.bank === 'object') {
      // Typed bank details: only the holder name, IFSC and the last four digits are kept. Payouts will need a
      // payment provider to hold the full number; Vaayu does not store it.
      const holderName = String(d.bank.holderName || '').replace(/\s+/g, ' ').trim().slice(0, 80);
      const ifsc = String(d.bank.ifsc || '').toUpperCase().replace(/\s/g, '');
      const digits = String(d.bank.accountNumber || '').replace(/\D/g, '');
      if (holderName.length < 3) return { success: false, error: 'Enter the account holder name.' };
      if (!/^[A-Z]{4}0[A-Z0-9]{6}$/.test(ifsc)) return { success: false, error: 'The IFSC code is not valid. It has 11 characters, for example SBIN0001234.' };
      if (digits.length < 9 || digits.length > 18) return { success: false, error: 'The account number should have 9 to 18 digits.' };
      c.details.bank = { holderName, ifsc, accountLast4: digits.slice(-4), source: 'TYPED', verified: false }; touched = true;
    }
    if (!touched) return { success: false, error: 'Nothing to save: send at least one valid detail.' };
    c.updatedAt = stamp();
    db.saveDb(s);
    return { success: true, details: c.details };
  }

  function submitToPolice(driverId, { reference, agency, notes } = {}, actor = {}) {
    const s = load();
    const c = findCase(s, driverId);
    if (!c) return { success: false, status: 404, error: 'No onboarding case for this driver.' };
    if (c.status !== STATUS.POLICE_PENDING) return { success: false, status: 409, error: `Police verification can only be sent when every document is verified (now: ${c.status}).` };
    const ref = String(reference || '').trim();
    if (ref.length < 3) return { success: false, status: 400, error: 'Enter the reference or acknowledgement number from the police submission.' };
    c.police = { ...c.police, status: 'SUBMITTED', agency: String(agency || '').trim().slice(0, 120) || null, reference: ref.slice(0, 80), submittedAt: stamp(), submittedBy: actor.id || null };
    if (notes) c.police.notes.push({ at: stamp(), by: actor.id || null, text: String(notes).slice(0, 500) });
    move(c, STATUS.POLICE_SUBMITTED, actor.id, `Sent to police, reference ${ref}`);
    queue(s, driverId, 'POLICE_SUBMITTED', { reference: ref });
    db.saveDb(s);
    return { success: true, case: c };
  }

  function recordPoliceOutcome(driverId, { outcome, notes, validUntil } = {}, actor = {}) {
    const s = load();
    const c = findCase(s, driverId);
    if (!c) return { success: false, status: 404, error: 'No onboarding case for this driver.' };
    if (c.status !== STATUS.POLICE_SUBMITTED) return { success: false, status: 409, error: `There is no police verification waiting for an answer (now: ${c.status}).` };
    const o = String(outcome || '').toUpperCase();
    if (!['CLEARED', 'ADVERSE'].includes(o)) return { success: false, status: 400, error: 'outcome must be CLEARED or ADVERSE.' };
    c.police.status = o;
    c.police.outcome = o;
    c.police.outcomeAt = stamp();
    c.police.validUntil = /^\d{4}-\d{2}-\d{2}$/.test(String(validUntil || '')) ? validUntil : null;
    if (notes) c.police.notes.push({ at: stamp(), by: actor.id || null, text: String(notes).slice(0, 500) });
    move(c, o === 'CLEARED' ? STATUS.CLEARED : STATUS.ADVERSE, actor.id, `Police verification ${o.toLowerCase()}`);
    queue(s, driverId, o === 'CLEARED' ? 'APPROVED' : 'NOT_APPROVED');
    db.saveDb(s);
    return { success: true, case: c };
  }

  /** Marks a cleared driver active, or a driver suspended or removed. Only CLEARED drivers can become ACTIVE. */
  function setAccess(driverId, to, actor = {}, note) {
    const s = load();
    const c = findCase(s, driverId);
    if (!c) return { success: false, status: 404, error: 'No onboarding case for this driver.' };
    if (![STATUS.ACTIVE, STATUS.SUSPENDED, STATUS.REMOVED].includes(to)) return { success: false, status: 400, error: 'Unknown status.' };
    if (to === STATUS.ACTIVE && ![STATUS.CLEARED, STATUS.SUSPENDED].includes(c.status) && c.status !== STATUS.ACTIVE) {
      return { success: false, status: 409, error: `A driver can be made active only after the police verification is clear (now: ${c.status}).` };
    }
    if (to === STATUS.ACTIVE && c.status === STATUS.SUSPENDED && c.police.outcome !== 'CLEARED') {
      return { success: false, status: 409, error: 'This driver never had a clear police verification.' };
    }
    move(c, to, actor.id, note);
    db.saveDb(s);
    if (db.setDriverAccessLocked) db.setDriverAccessLocked(driverId, to !== STATUS.ACTIVE);
    return { success: true, case: c };
  }

  function getCase(driverId) { return findCase(load(), driverId); }

  function listCases({ status } = {}) {
    const s = load();
    const wanted = status && status !== 'ALL' ? String(status).toUpperCase() : null;
    return s.driver_onboarding.filter(c => !wanted || c.status === wanted)
      .sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
  }

  function inbox(driverId) {
    return load().driver_messages.filter(m => m.driverId === driverId).sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 50);
  }

  /** Nudges drivers who stopped part-way: once at 1, 3 and 7 days of no activity. */
  function runReminders() {
    const s = load();
    let sent = 0;
    for (const c of s.driver_onboarding) {
      if (!OPEN_STATUSES.has(c.status)) continue;
      const days = (now() - new Date(c.updatedAt)) / DAY;
      const tier = days >= 7 ? 7 : days >= 3 ? 3 : days >= 1 ? 1 : 0;
      if (!tier) continue;
      const event = `REMINDER_${tier}`;
      if (s.driver_messages.some(m => m.driverId === c.driverId && m.event === event && m.createdAt >= c.updatedAt)) continue;
      queue(s, c.driverId, event);
      sent++;
    }
    if (sent) db.saveDb(s);
    return sent;
  }

  function logAccess({ actor, driverId, action }) {
    const s = load();
    s.legal_access_log.push({ id: `ACC_${crypto.randomUUID()}`, at: stamp(), actorId: actor && actor.id || null, actorRole: actor && actor.role || null, driverId: driverId || null, action });
    if (s.legal_access_log.length > 20000) s.legal_access_log.splice(0, s.legal_access_log.length - 20000);
    db.saveDb(s);
  }

  function accessLog(driverId) { return load().legal_access_log.filter(a => !driverId || a.driverId === driverId).slice(-200).reverse(); }

  return { STATUS, started, documentChecked, refresh, saveDetails, submitToPolice, recordPoliceOutcome, setAccess, getCase, listCases, inbox, runReminders, logAccess, accessLog };
}

module.exports = { createDriverOnboarding, STATUS, REQUIRED_DOCUMENTS, LICENCE_ONLY_DOCUMENTS };
