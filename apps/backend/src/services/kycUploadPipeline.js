'use strict';

const { assess } = require('./kycAiAssessment');
const { messagesFor } = require('./kycMessages');
const { faceTemplates: defaultTemplates } = require('./kycFaceTemplates');
const { similarity, judge } = require('./kycFaceService');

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

async function processUpload({ db, orchestrator, reader, driverId, documentId, documentType, imageBytes, mime, legacy = {}, faceMatch: faceMatchGiven = null, templates = defaultTemplates, now = new Date() }) {
  let reading = null;
  let readerError = null;
  if (reader && reader.configured) {
    try { reading = await reader.read({ bytes: imageBytes, mime, expectedType: documentType }); }
    catch (error) { readerError = error.message; }
  }

  const profile = driverProfile(db, driverId);

  // Face comparison: a selfie against the face on the ID, or an ID against the selfie, whichever came first.
  let faceMatch = faceMatchGiven;
  if (reading && reading.faceEmbedding && templates) {
    const isSelfie = documentType === 'PROFILE_PHOTO';
    const own = templates.forDriver(driverId);
    const others = Object.entries(own).filter(([source]) => (isSelfie ? source !== 'PROFILE_PHOTO' : source === 'PROFILE_PHOTO')).map(([, vec]) => vec);
    if (others.length) {
      const best = Math.max(...others.map(vec => similarity(reading.faceEmbedding, vec)).filter(Number.isFinite), -1);
      faceMatch = best < 0 ? 'UNSURE' : judge(best);
    } else if (isSelfie) {
      faceMatch = 'DEFERRED';
    }
  }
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

  // Photos that failed the preprocessing gate are asked for again with the specific reason first.
  const preReasons = reading && reading.preprocess ? reading.preprocess.reasons : [];
  if (preReasons.length && aiAssessment) {
    aiAssessment.retake = [...new Set([...preReasons, ...aiAssessment.retake])];
    aiAssessment.clear = false;
    aiAssessment.checks.unshift({ code: 'PHOTO_QUALITY', ok: false, level: 'HARD', detail: `Photo quality: ${preReasons.join(', ')}.` });
  }

  const verification = await orchestrator.evaluate({
    driverId, documentId, documentType, fields, signals,
    officialVerification: legacy.officialVerification || null,
    aiAssessment,
  });

  if (reading && reading.faceEmbedding && templates && ['VERIFIED', 'AI_APPROVED'].includes(verification.decision)) {
    try { templates.save(driverId, documentType, reading.faceEmbedding); } catch (_) {}
  }

  const reasons = [...new Set([...preReasons, ...(verification.reasons || []), ...(aiAssessment ? [...aiAssessment.retake, ...aiAssessment.review, ...aiAssessment.hard] : [])])];
  return {
    verification,
    reading,
    aiAssessment,
    readerError,
    messages: messagesFor(reasons, { autonomous: Boolean(orchestrator._autonomous && orchestrator._autonomous()) }),
    reviewAttached: ['HUMAN_REVIEW', 'PENDING_PARTNER_ACCESS'].includes(verification.decision),
  };
}

module.exports = { processUpload, priorDocuments };
