'use strict';

const { assess } = require('./kycAiAssessment');
const { messagesFor } = require('./kycMessages');

/**
 * One upload through the AI KYC path:
 *   read the photo -> assess against the driver's other documents -> orchestrator decision.
 *
 * With no AI reader configured (or when it fails) the document is evaluated exactly as
 * before: nothing is approved automatically and a person reviews it.
 */

function priorDocuments(db, driverId) {
  const store = db && typeof db.getDb === 'function' ? db.getDb() : {};
  return (store.driver_documents || [])
    .filter(d => String(d.driverId) === String(driverId) && d.extractedFields && Object.keys(d.extractedFields).length)
    .map(d => ({
      documentType: String(d.docType || d.documentType || '').toUpperCase(),
      fields: { ...d.extractedFields, ...(d.kycFacts || {}) },
    }));
}

function driverProfile(db, driverId) {
  const store = db && typeof db.getDb === 'function' ? db.getDb() : {};
  return (store.driver_profiles || []).find(d => d.id === driverId || d.userId === driverId) || null;
}

async function processUpload({ db, orchestrator, reader, driverId, documentId, documentType, imageBytes, mime, legacy = {}, faceMatch = null, now = new Date() }) {
  let reading = null;
  let readerError = null;
  if (reader && reader.configured) {
    try { reading = await reader.read({ bytes: imageBytes, mime, expectedType: documentType }); }
    catch (error) { readerError = error.message; }
  }

  const profile = driverProfile(db, driverId);
  let aiAssessment = null;
  let fields = legacy.fields || {};
  let signals = legacy.signals || {};

  if (reading) {
    aiAssessment = assess({
      documentType,
      reading,
      priorDocs: priorDocuments(db, driverId),
      registeredName: profile && profile.name || null,
      vehicleId: profile && profile.vehicleId || null,
      vehicleNumberOnProfile: profile && profile.vehicleNumber || null,
      faceMatch,
      now,
    });
    fields = reading.fields;
    signals = {
      ...signals,
      ...reading.signals,
      documentDetected: reading.signals.documentLike,
      ocrConfidence: reading.confidence,
    };
  }

  const verification = await orchestrator.evaluate({
    driverId, documentId, documentType, fields, signals,
    officialVerification: legacy.officialVerification || null,
    aiAssessment,
  });

  const reasons = [...new Set([...(verification.reasons || []), ...(aiAssessment ? [...aiAssessment.retake, ...aiAssessment.review, ...aiAssessment.hard] : [])])];
  return {
    verification,
    reading,
    aiAssessment,
    readerError,
    messages: messagesFor(reasons),
    reviewAttached: ['HUMAN_REVIEW', 'PENDING_PARTNER_ACCESS'].includes(verification.decision),
  };
}

module.exports = { processUpload, priorDocuments };
