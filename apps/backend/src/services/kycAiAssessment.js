'use strict';

const checks = require('./kycIdChecks');

/**
 * Turns an AI reading plus VAAYU's own checks into one assessment:
 *   { clear, hard[], retake[], review[], checks[] }
 *
 * clear === true only when every check passed. Anything doubtful goes to `review`
 * (a person looks), anything unreadable or wrong goes to `retake`, and a document that
 * is expired or shows fraud signals goes to `hard`. The assessment never approves by
 * itself; the decision engine combines it with the capture gate, uniqueness and the
 * issuer check, and the orchestrator applies random audit sampling.
 */

// Fields that must be readable for each document type before AI may approve it.
const REQUIRED = Object.freeze({
  DRIVING_LICENSE: ['licenseNumber', 'name', 'dob', 'validUntil'],
  RC: ['vehicleNumber', 'ownerName'],
  INSURANCE: ['policyNumber', 'vehicleNumber', 'validUntil'],
  PAN: ['panNumber', 'name'],
  BANK_PASSBOOK: ['ifsc', 'accountLast4', 'name'],
  PUC: ['vehicleNumber', 'validUntil'],
  AADHAAR: ['aadhaarLast4', 'name'],
  PROFILE_PHOTO: [],
  VEHICLE_PHOTO: ['vehicleNumber'],
  PERMIT: [],
});

const MIN_CONFIDENCE = 0.75;

function assess({ documentType, reading, priorDocs = [], registeredName = null, vehicleId = null, vehicleNumberOnProfile = null, faceMatch = null, now = new Date() }) {
  const out = { clear: false, hard: [], retake: [], review: [], checks: [] };
  if (!reading) { out.review.push('AI_READER_UNAVAILABLE'); return out; }

  const push = check => { out.checks.push(check); };
  const apply = check => {
    push(check);
    if (check.ok) return;
    if (check.level === 'HARD') {
      if (check.code === 'EXPIRED_DOCUMENT') out.hard.push(check.code);
      else if (check.code === 'UNDERAGE') out.review.push(check.code);
      else out.retake.push(check.code);
    } else if (check.level === 'REVIEW') out.review.push(check.code);
  };

  if (reading.documentType !== documentType) {
    out.retake.push('WRONG_DOCUMENT');
    push({ code: 'DOCUMENT_TYPE', ok: false, level: 'HARD', detail: `This looks like ${String(reading.documentType).replace('_', ' ').toLowerCase()}, not the document you chose.` });
    return finish(out);
  }
  push({ code: 'DOCUMENT_TYPE', ok: true, level: 'INFO', detail: 'Document type matches what was selected.' });

  if (reading.confidence < MIN_CONFIDENCE) {
    out.review.push('LOW_CONFIDENCE');
    push({ code: 'READ_CONFIDENCE', ok: false, level: 'REVIEW', detail: 'The reader was not confident about this photo.' });
  }

  const fields = reading.fields || {};
  const missing = (REQUIRED[documentType] || []).filter(key => !fields[key]);
  if (missing.length) {
    out.retake.push('FIELDS_NOT_READABLE');
    push({ code: 'FIELDS_READABLE', ok: false, level: 'HARD', detail: `Could not read: ${missing.join(', ')}.` });
    return finish(out);
  }

  switch (documentType) {
    case 'DRIVING_LICENSE':
      apply(checks.checkLicenceNumber(fields.licenseNumber));
      apply(checks.checkAge(fields.dob, now));
      apply(checks.checkNotExpired(fields.validUntil, 'LICENCE', now));
      apply(checks.checkLicenceClass(fields.licenseClasses, vehicleId));
      if (faceMatch === 'MISMATCH') { out.review.push('FACE_MISMATCH'); push({ code: 'FACE_MATCH', ok: false, level: 'REVIEW', detail: 'The photo on this ID does not match your selfie.' }); }
      else if (faceMatch === 'MATCH') push({ code: 'FACE_MATCH', ok: true, level: 'INFO', detail: 'The photo on this ID matches your selfie.' });
      break;
    case 'RC':
      apply(checks.checkVehicleNumber(fields.vehicleNumber));
      if (fields.validUntil) apply(checks.checkNotExpired(fields.validUntil, 'RC', now));
      break;
    case 'INSURANCE':
      apply(checks.checkVehicleNumber(fields.vehicleNumber));
      apply(checks.checkNotExpired(fields.validUntil, 'INSURANCE', now));
      break;
    case 'PAN':
      apply(checks.checkPan(fields.panNumber));
      break;
    case 'BANK_PASSBOOK':
      apply(checks.checkIfsc(fields.ifsc));
      apply(checks.checkAccountLast4(fields.accountLast4));
      break;
    case 'PUC':
      apply(checks.checkVehicleNumber(fields.vehicleNumber));
      apply(checks.checkNotExpired(fields.validUntil, 'PUC', now));
      break;
    case 'AADHAAR':
      apply(checks.checkAadhaarLast4(fields.aadhaarLast4));
      if (fields.dob) apply(checks.checkAge(fields.dob, now));
      if (faceMatch === 'MISMATCH') { out.review.push('FACE_MISMATCH'); push({ code: 'FACE_MATCH', ok: false, level: 'REVIEW', detail: 'The photo on this ID does not match your selfie.' }); }
      else if (faceMatch === 'MATCH') push({ code: 'FACE_MATCH', ok: true, level: 'INFO', detail: 'The photo on this ID matches your selfie.' });
      break;
    case 'VEHICLE_PHOTO':
      apply(checks.checkVehicleNumber(fields.vehicleNumber));
      break;
    case 'PROFILE_PHOTO': {
      const faces = reading.signals && reading.signals.faceCount;
      if (faces !== 1) {
        out.retake.push('SELFIE_NEEDS_ONE_FACE');
        push({ code: 'SELFIE_ONE_FACE', ok: false, level: 'HARD', detail: 'The selfie must show exactly one face.' });
      } else {
        push({ code: 'SELFIE_ONE_FACE', ok: true, level: 'INFO', detail: 'One face is visible.' });
      }
      // Compared with the photo on the driver's ID by the in-house face check (kycFaceService).
      // DEFERRED: no ID photo is on file yet; the ID upload is checked against this selfie instead.
      if (faceMatch === 'MATCH') push({ code: 'FACE_MATCH', ok: true, level: 'INFO', detail: 'Selfie matches the ID photo.' });
      else if (faceMatch === 'DEFERRED') push({ code: 'FACE_MATCH', ok: true, level: 'INFO', detail: 'Your ID photo will be compared with this selfie when you add your ID.' });
      else if (faceMatch === 'MISMATCH') { out.review.push('FACE_MISMATCH'); push({ code: 'FACE_MATCH', ok: false, level: 'REVIEW', detail: 'Selfie does not match the ID photo.' }); }
      else if (faceMatch === 'UNSURE') { out.review.push('FACE_UNSURE'); push({ code: 'FACE_MATCH', ok: false, level: 'REVIEW', detail: 'The selfie and the ID photo could not be matched clearly.' }); }
      else { out.review.push('FACE_MATCH_REQUIRED'); push({ code: 'FACE_MATCH', ok: false, level: 'REVIEW', detail: 'The selfie could not be compared with the ID photo.' }); }
      break;
    }
    case 'PERMIT':
      out.review.push('PERMIT_NEEDS_PERSON');
      push({ code: 'PERMIT_REVIEW', ok: false, level: 'REVIEW', detail: 'Permits are checked by a person.' });
      break;
    default:
      out.review.push('UNSUPPORTED_DOCUMENT');
  }

  for (const check of checks.crossDocumentChecks({ documentType, fields, prior: priorDocs, registeredName, vehicleNumberOnProfile })) apply(check);
  return finish(out);
}

function finish(out) {
  out.hard = [...new Set(out.hard)];
  out.retake = [...new Set(out.retake)];
  out.review = [...new Set(out.review)];
  out.clear = !out.hard.length && !out.retake.length && !out.review.length;
  return out;
}

module.exports = { assess, REQUIRED, MIN_CONFIDENCE };
