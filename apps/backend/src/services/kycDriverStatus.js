'use strict';

/**
 * Driver-level KYC status from the documents on file. A driver is APPROVED only when every required
 * document group has a verified document (by AI checks, an issuer, or an admin). Any rejected or
 * action-required document makes it ACTION_REQUIRED; otherwise it stays PENDING.
 */
// Decided 6 Dec: licence, PAN, a real photo of the vehicle (number plate visible) and the selfie face check.
// Aadhaar, RC and insurance can still be uploaded but are not required.
const REQUIRED_GROUPS = ['license', 'pan', 'selfie', 'vehicle'];

function recomputeDriverKyc(db, driverId) {
  if (!db || !driverId || typeof db.getKycSummary !== 'function') return null;
  const summary = db.getKycSummary(driverId);
  const checklist = summary.checklist || {};
  const docs = typeof db.getDriverDocuments === 'function' ? db.getDriverDocuments(driverId) : [];
  const hasRejected = docs.some(d => d.status === 'REJECTED' || d.status === 'ACTION_REQUIRED' || d.status === 'RETAKE');
  const allRequired = REQUIRED_GROUPS.every(group => checklist[group] && checklist[group].verified);
  if (summary.status === 'APPROVED' && !hasRejected) return { status: 'APPROVED', allRequired, driver: null, unchanged: true };
  const status = hasRejected ? 'ACTION_REQUIRED' : allRequired ? 'APPROVED' : 'PENDING';
  const driver = typeof db.updateDriverKyc === 'function' ? db.updateDriverKyc(driverId, status) : null;
  if (typeof db.updateKycStep === 'function') db.updateKycStep(driverId, allRequired ? 4 : 2, status, driver ? driver.name : 'Driver');
  return { status, allRequired, driver };
}

module.exports = { recomputeDriverKyc, REQUIRED_GROUPS };
