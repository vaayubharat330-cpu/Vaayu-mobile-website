'use strict';

/**
 * Enterprise KYC decision engine.
 *
 * Important invariant: no single weak signal can manufacture a VERIFIED result.
 * OCR, handwriting detection, image quality, duplicate checks and ML signals
 * are evidence. Issuer verification is authoritative where required.
 */

const DECISIONS = Object.freeze({
  VERIFIED: 'VERIFIED',
  // Cleared by VAAYU's own AI checks, with no issuer (DigiLocker/VAHAN/Sarathi) confirmation yet.
  AI_APPROVED: 'AI_APPROVED',
  REJECTED: 'REJECTED',
  RETAKE: 'RETAKE',
  HUMAN_REVIEW: 'HUMAN_REVIEW',
  PENDING_PARTNER_ACCESS: 'PENDING_PARTNER_ACCESS',
});

const REJECTION_CODES = Object.freeze({
  HANDWRITTEN_CONTENT: 'HANDWRITTEN_CONTENT',
  DOCUMENT_NOT_DETECTED: 'DOCUMENT_NOT_DETECTED',
  IMAGE_TOO_POOR: 'IMAGE_TOO_POOR',
  DUPLICATE_DOCUMENT: 'DUPLICATE_DOCUMENT',
  IDENTITY_CONFLICT: 'IDENTITY_CONFLICT',
  ISSUER_REJECTED: 'ISSUER_REJECTED',
  EXPIRED_DOCUMENT: 'EXPIRED_DOCUMENT',
  CROSS_DOCUMENT_CONFLICT: 'CROSS_DOCUMENT_CONFLICT',
  FRAUD_SIGNAL: 'FRAUD_SIGNAL',
});

// Autonomous mode: nobody reviews anything, so every upload must end as VERIFIED, AI_APPROVED,
// RETAKE (fixable by the driver) or REJECTED (with the reasons). These review codes are things a
// person used to look at; with no person they simply do not block (the document type cannot be
// machine-checked, or the sample was only for audit).
const AUTONOMOUS_IGNORED_REVIEW = new Set(['PERMIT_NEEDS_PERSON', 'UNSUPPORTED_DOCUMENT', 'AUDIT_SAMPLE']);
const AUTONOMOUS_RETAKE_REVIEW = new Set(['FACE_MATCH_REQUIRED', 'FACE_UNSURE', 'LOW_CONFIDENCE', 'AI_READER_UNAVAILABLE']);

function decide(input = {}) {
  const autonomous = input.autonomous === true;
  const signals = input.signals || {};
  const issuer = input.issuer || {};
  const conflicts = Array.isArray(input.conflicts) ? input.conflicts : [];
  const missing = Array.isArray(input.missingFields) ? input.missingFields : [];
  const warnings = Array.isArray(input.warnings) ? input.warnings : [];

  const hardReject = [];
  const retake = [];
  const review = [];
  const ai = input.ai && typeof input.ai === 'object' ? input.ai : null;
  if (ai) {
    hardReject.push(...(ai.hard || []));
    retake.push(...(ai.retake || []));
    review.push(...(ai.review || []));
  }
  if (autonomous) {
    for (const code of [...review]) {
      if (AUTONOMOUS_RETAKE_REVIEW.has(code)) { retake.push(code); review.splice(review.indexOf(code), 1); }
      else if (AUTONOMOUS_IGNORED_REVIEW.has(code)) review.splice(review.indexOf(code), 1);
    }
  }

  // Handwriting is explicitly a hard fraud/invalid-capture signal for
  // identity/vehicle documents. A handwritten number is not an acceptable
  // substitute for an issuer document.
  if (signals.handwrittenLikely === true) hardReject.push(REJECTION_CODES.HANDWRITTEN_CONTENT);
  if (signals.documentLike === false) hardReject.push(REJECTION_CODES.DOCUMENT_NOT_DETECTED);
  if (signals.fraudSignal === true) hardReject.push(REJECTION_CODES.FRAUD_SIGNAL);

  if (signals.imageQuality === 'FAIL') retake.push(REJECTION_CODES.IMAGE_TOO_POOR);
  if (signals.imageQuality === 'RETAKE') retake.push(REJECTION_CODES.IMAGE_TOO_POOR);

  for (const conflict of conflicts) {
    if (conflict.severity === 'HARD' || conflict.type === 'DUPLICATE') {
      hardReject.push(conflict.code || REJECTION_CODES.DUPLICATE_DOCUMENT);
    } else {
      review.push(conflict.code || REJECTION_CODES.CROSS_DOCUMENT_CONFLICT);
    }
  }

  if (issuer.state === 'VERIFIED_REJECTED') hardReject.push(REJECTION_CODES.ISSUER_REJECTED);

  if (hardReject.length) {
    return { decision: DECISIONS.REJECTED, reasons: [...new Set(hardReject)], warnings };
  }

  if (retake.length || missing.length > 0 && signals.documentLike !== true) {
    return { decision: DECISIONS.RETAKE, reasons: [...new Set(retake.length ? retake : [REJECTION_CODES.DOCUMENT_NOT_DETECTED])], warnings };
  }

  if (autonomous && (review.length || signals.syntheticOrEditedLikely === true || signals.copyLikely === true)) {
    const reasons = review.length ? review : [REJECTION_CODES.FRAUD_SIGNAL];
    return { decision: DECISIONS.REJECTED, reasons: [...new Set(reasons)], warnings, automatic: true };
  }

  if (review.length || signals.syntheticOrEditedLikely === true || signals.copyLikely === true) {
    return { decision: DECISIONS.HUMAN_REVIEW, reasons: [...new Set(review.length ? review : [REJECTION_CODES.FRAUD_SIGNAL])], warnings };
  }

  if (issuer.state === 'VERIFIED_MATCH') {
    return { decision: DECISIONS.VERIFIED, reasons: [], warnings };
  }

  // No issuer answer, but every VAAYU check passed. Random audit samples still go to a person.
  const aiClear = ai && (ai.clear === true || (autonomous && !hardReject.length && !retake.length && !review.length));
  if (aiClear && issuer.state !== 'VERIFIED_REJECTED') {
    if (input.auditSample === true && !autonomous) return { decision: DECISIONS.HUMAN_REVIEW, reasons: ['AUDIT_SAMPLE'], warnings };
    return { decision: DECISIONS.AI_APPROVED, reasons: [], warnings };
  }

  if (autonomous) {
    // Nothing could be read or checked, and there is nobody to hand it to: ask for a better photo.
    return { decision: DECISIONS.RETAKE, reasons: [REJECTION_CODES.DOCUMENT_NOT_DETECTED], warnings, automatic: true };
  }

  if (issuer.state === 'PENDING_PARTNER_ACCESS' || issuer.state === 'UNAVAILABLE' || !issuer.state) {
    return {
      decision: DECISIONS.PENDING_PARTNER_ACCESS,
      reasons: ['AUTHORITATIVE_VERIFICATION_UNAVAILABLE'],
      warnings,
    };
  }

  return { decision: DECISIONS.HUMAN_REVIEW, reasons: ['UNCLASSIFIED_VERIFICATION_STATE'], warnings };
}

module.exports = { DECISIONS, REJECTION_CODES, decide };
