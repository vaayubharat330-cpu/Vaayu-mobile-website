'use strict';

/**
 * Pure KYC checks used by the AI approval tier. Nothing here calls the network.
 *
 * Each check returns { code, ok, level, detail }:
 *   level 'HARD'   - the document cannot be accepted (expired, invalid, underage)
 *   level 'REVIEW' - a person should look (names differ, unusual format)
 *   level 'INFO'   - passed or only a note
 * A check never decides alone; kycAiAssessment combines them.
 */

const DAY_MS = 24 * 60 * 60 * 1000;

function clean(value) {
  return String(value == null ? '' : value).toUpperCase().replace(/[^A-Z0-9]/g, '');
}

function parseDate(value) {
  if (!value) return null;
  const text = String(value).trim();
  let m = text.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (m) return makeDate(+m[1], +m[2], +m[3]);
  m = text.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/);
  if (m) return makeDate(+m[3], +m[2], +m[1]);
  return null;
}

function makeDate(y, mo, d) {
  const date = new Date(Date.UTC(y, mo - 1, d));
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== mo - 1 || date.getUTCDate() !== d) return null;
  return date;
}

function nameTokens(value) {
  return String(value || '').toUpperCase().replace(/[^A-Z\s]/g, ' ').split(/\s+/).filter(Boolean);
}

/**
 * Compare two person names tolerant of order, initials and a missing middle name.
 * Returns 'MATCH', 'PARTIAL' (some words shared) or 'MISMATCH'.
 */
function compareNames(a, b) {
  const ta = nameTokens(a);
  const tb = nameTokens(b);
  if (!ta.length || !tb.length) return 'UNKNOWN';
  const [short, long] = ta.length <= tb.length ? [ta, tb] : [tb, ta];
  const pool = [...long];
  let matched = 0;
  for (const token of short) {
    let idx = pool.findIndex(p => p === token);
    if (idx < 0 && token.length === 1) idx = pool.findIndex(p => p.startsWith(token));
    if (idx < 0 && token.length > 1) idx = pool.findIndex(p => p.length === 1 && token.startsWith(p));
    if (idx < 0 && token.length >= 5) idx = pool.findIndex(p => p.length >= 5 && editDistance(p, token) <= 1);
    if (idx >= 0) { matched += 1; pool.splice(idx, 1); }
  }
  if (matched === short.length) return 'MATCH';
  if (matched > 0) return 'PARTIAL';
  return 'MISMATCH';
}

function editDistance(a, b) {
  const dp = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) dp[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
  }
  return dp[a.length][b.length];
}

function checkPan(value) {
  const pan = clean(value);
  const ok = /^[A-Z]{5}[0-9]{4}[A-Z]$/.test(pan);
  return { code: 'PAN_FORMAT', ok, level: ok ? 'INFO' : 'HARD', detail: ok ? 'PAN number format is valid.' : 'PAN number is not in the valid format.' };
}

function checkIfsc(value) {
  const ifsc = clean(value);
  const ok = /^[A-Z]{4}0[A-Z0-9]{6}$/.test(ifsc);
  return { code: 'IFSC_FORMAT', ok, level: ok ? 'INFO' : 'HARD', detail: ok ? 'Bank IFSC code is in the valid format.' : 'The bank IFSC code could not be read. Show the IFSC line clearly.' };
}

function checkAccountLast4(value) {
  const ok = /^[0-9]{4}$/.test(String(value || '').trim());
  return { code: 'ACCOUNT_LAST4', ok, level: ok ? 'INFO' : 'HARD', detail: ok ? 'Bank account number read.' : 'The bank account number could not be read. Show the account number clearly.' };
}

function checkAadhaarLast4(value) {
  const ok = /^[0-9]{4}$/.test(String(value || '').trim());
  return { code: 'AADHAAR_LAST4', ok, level: ok ? 'INFO' : 'REVIEW', detail: ok ? 'Aadhaar last four digits read.' : 'Could not read the Aadhaar last four digits.' };
}

function checkLicenceNumber(value) {
  const dl = clean(value);
  // Modern format: 2 letters state, 2 digits RTO, 4 digits year, 7 digits serial (15 chars).
  const modern = /^[A-Z]{2}[0-9]{13}$/.test(dl);
  // Older licences use other shapes; accept a plausible one but ask a person to look.
  const plausible = /^[A-Z]{2}[A-Z0-9]{8,14}$/.test(dl);
  if (modern) return { code: 'LICENCE_FORMAT', ok: true, level: 'INFO', detail: 'Licence number format is valid.' };
  if (plausible) return { code: 'LICENCE_FORMAT', ok: false, level: 'REVIEW', detail: 'Licence number is in an older or unusual format.' };
  return { code: 'LICENCE_FORMAT', ok: false, level: 'HARD', detail: 'Licence number is not in a valid format.' };
}

function checkVehicleNumber(value) {
  const v = clean(value);
  const standard = /^[A-Z]{2}[0-9]{1,2}[A-Z]{0,3}[0-9]{1,4}$/.test(v);
  const bharat = /^[0-9]{2}BH[0-9]{4}[A-Z]{1,2}$/.test(v);
  const ok = standard || bharat;
  return { code: 'VEHICLE_NUMBER_FORMAT', ok, level: ok ? 'INFO' : 'HARD', detail: ok ? 'Vehicle number format is valid.' : 'Vehicle number is not in a valid format.' };
}

function checkAge(dobValue, now = new Date()) {
  const dob = parseDate(dobValue);
  if (!dob) return { code: 'DOB_READABLE', ok: false, level: 'REVIEW', detail: 'Date of birth could not be read.' };
  let age = now.getUTCFullYear() - dob.getUTCFullYear();
  const beforeBirthday = now.getUTCMonth() < dob.getUTCMonth() || (now.getUTCMonth() === dob.getUTCMonth() && now.getUTCDate() < dob.getUTCDate());
  if (beforeBirthday) age -= 1;
  if (age < 18) return { code: 'UNDERAGE', ok: false, level: 'HARD', detail: 'Driver must be at least 18 years old.' };
  if (age > 70) return { code: 'AGE_OVER_70', ok: false, level: 'REVIEW', detail: 'Driver age is above 70; a person should confirm.' };
  return { code: 'AGE_OK', ok: true, level: 'INFO', detail: 'Age is within the allowed range.' };
}

function checkNotExpired(validUntil, label, now = new Date()) {
  const date = parseDate(validUntil);
  if (!date) return { code: `${label}_VALIDITY_READABLE`, ok: false, level: 'REVIEW', detail: 'Validity date could not be read.' };
  if (date.getTime() < now.getTime() - DAY_MS) return { code: 'EXPIRED_DOCUMENT', ok: false, level: 'HARD', detail: 'This document has expired.' };
  if (date.getTime() < now.getTime() + 30 * DAY_MS) return { code: `${label}_EXPIRES_SOON`, ok: false, level: 'REVIEW', detail: 'This document expires within 30 days.' };
  return { code: `${label}_VALID`, ok: true, level: 'INFO', detail: 'Document is within its validity period.' };
}

function vehicleKind(vehicleId) {
  const id = String(vehicleId || '').toLowerCase();
  if (id === 'v_2w' || /bike|scooter|2w/.test(id)) return 'TWO_WHEELER';
  return 'GOODS_VEHICLE';
}

/** Does the licence class list allow the driver's vehicle? Unknown or empty list => REVIEW. */
function checkLicenceClass(classes, vehicleId) {
  const list = (Array.isArray(classes) ? classes : String(classes || '').split(/[,\s/]+/)).map(c => clean(c)).filter(Boolean);
  if (!list.length) return { code: 'LICENCE_CLASS_UNKNOWN', ok: false, level: 'REVIEW', detail: 'Licence vehicle classes could not be read.' };
  const kind = vehicleKind(vehicleId);
  const twoWheeler = list.some(c => /^(MC|M50|FVG|50CC)/.test(c));
  const fourOrThree = list.some(c => /^(LMV|TRANS|LGV|MGV|HGV|HMV|HPMV|HTV)/.test(c));
  if (kind === 'TWO_WHEELER') {
    return twoWheeler
      ? { code: 'LICENCE_CLASS_OK', ok: true, level: 'INFO', detail: 'Licence class covers a two-wheeler.' }
      : { code: 'LICENCE_CLASS_MISMATCH', ok: false, level: 'REVIEW', detail: 'Licence class does not clearly cover a two-wheeler.' };
  }
  return fourOrThree
    ? { code: 'LICENCE_CLASS_OK', ok: true, level: 'INFO', detail: 'Licence class covers a goods vehicle.' }
    : { code: 'LICENCE_CLASS_MISMATCH', ok: false, level: 'REVIEW', detail: 'Licence class does not clearly cover a goods vehicle.' };
}

/**
 * Compare the new document with what the driver already submitted and with the
 * name given at sign-up. `prior` is a list of { documentType, fields }.
 * Different names are a REVIEW matter, never a rejection: an RC owner may be a
 * relative or a fleet owner.
 */
function crossDocumentChecks({ documentType, fields, prior = [], registeredName = null, vehicleNumberOnProfile = null }) {
  const checks = [];
  const myName = fields.name || fields.ownerName || null;
  const personDocs = ['DRIVING_LICENSE', 'AADHAAR', 'PAN', 'BANK_PASSBOOK'];

  if (myName && registeredName) {
    const r = compareNames(myName, registeredName);
    if (documentType !== 'RC' && documentType !== 'INSURANCE') {
      checks.push(r === 'MATCH'
        ? { code: 'NAME_MATCHES_SIGNUP', ok: true, level: 'INFO', detail: 'Name matches the name given at sign-up.' }
        : { code: 'NAME_DIFFERS_FROM_SIGNUP', ok: false, level: 'REVIEW', detail: 'Name on the document differs from the name given at sign-up.' });
    }
  }

  if (personDocs.includes(documentType) && myName) {
    for (const doc of prior.filter(p => personDocs.includes(p.documentType) && p.documentType !== documentType)) {
      const other = doc.fields.name || doc.fields.ownerName;
      if (!other) continue;
      const r = compareNames(myName, other);
      checks.push(r === 'MATCH'
        ? { code: `NAME_MATCH_${doc.documentType}`, ok: true, level: 'INFO', detail: `Name matches the ${doc.documentType.replace('_', ' ').toLowerCase()}.` }
        : { code: `NAME_MISMATCH_${doc.documentType}`, ok: false, level: 'REVIEW', detail: `Name differs from the ${doc.documentType.replace('_', ' ').toLowerCase()}.` });
    }
  }

  const myDob = parseDate(fields.dob);
  if (myDob) {
    for (const doc of prior.filter(p => p.fields && p.fields.dob)) {
      const other = parseDate(doc.fields.dob);
      if (!other) continue;
      checks.push(other.getTime() === myDob.getTime()
        ? { code: `DOB_MATCH_${doc.documentType}`, ok: true, level: 'INFO', detail: 'Date of birth matches another document.' }
        : { code: `DOB_MISMATCH_${doc.documentType}`, ok: false, level: 'REVIEW', detail: 'Date of birth differs from another document.' });
    }
  }

  if (fields.vehicleNumber) {
    const mine = clean(fields.vehicleNumber);
    const others = prior.map(p => clean(p.fields && p.fields.vehicleNumber)).filter(Boolean);
    if (vehicleNumberOnProfile) others.push(clean(vehicleNumberOnProfile));
    if (others.length) {
      checks.push(others.includes(mine)
        ? { code: 'VEHICLE_NUMBER_CONSISTENT', ok: true, level: 'INFO', detail: 'Vehicle number matches the other documents.' }
        : { code: 'VEHICLE_NUMBER_MISMATCH', ok: false, level: 'REVIEW', detail: 'Vehicle number differs from the other documents.' });
    }
  }

  return checks;
}

module.exports = {
  clean, parseDate, compareNames,
  checkPan, checkIfsc, checkAccountLast4, checkAadhaarLast4, checkLicenceNumber, checkVehicleNumber,
  checkAge, checkNotExpired, checkLicenceClass, vehicleKind, crossDocumentChecks,
};
