'use strict';

const crypto = require('crypto');
const { evaluateDocument } = require('./documentVerificationService');
const { buildDefaultProviderRegistry } = require('./documentVerificationProviders');
const { evaluateCapture, DOCUMENT_CAPTURE_DECISIONS } = require('./documentCapturePolicy');
const { decide } = require('./documentVerificationDecisionEngine');

/**
 * Single orchestration boundary for KYC.
 *
 * Ordering is intentional:
 *   capture quality/fraud gate -> VAAYU identity rules -> issuer verification -> final decision
 *
 * No OCR result is ever treated as authenticity proof.
 */
class KycVerificationOrchestrator {
  constructor({ db, providerRegistry = null, now = () => new Date(), random = Math.random, env = process.env } = {}) {
    this.random = random;
    this.env = env;
    this.db = db;
    this.providerRegistry = providerRegistry || buildDefaultProviderRegistry();
    this.now = now;
  }

  // On by default: no person reviews KYC. VAAYU_KYC_MODE=assisted brings back the human review queue.
  _autonomous() { return String(this.env.VAAYU_KYC_MODE || 'autonomous').toLowerCase() !== 'assisted'; }

  async evaluate({ driverId, documentId, documentType, fields, signals = {}, officialVerification = null, aiAssessment = null }) {
    const capture = evaluateCapture(signals);

    // Do not spend issuer/API quota on an obviously invalid capture. This also
    // guarantees that handwritten/self-created documents cannot become VERIFIED
    // because a provider happens to match an OCR'd number.
    if (capture.decision === DOCUMENT_CAPTURE_DECISIONS.REJECT ||
        capture.decision === DOCUMENT_CAPTURE_DECISIONS.RETAKE ||
        capture.decision === DOCUMENT_CAPTURE_DECISIONS.REVIEW) {
      return {
        verificationId: `kyc_${crypto.randomBytes(12).toString('hex')}`,
        driverId,
        documentId,
        documentType,
        decision: capture.decision === DOCUMENT_CAPTURE_DECISIONS.REJECT ? 'REJECTED'
          : capture.decision === DOCUMENT_CAPTURE_DECISIONS.RETAKE ? 'RETAKE'
            : (this._autonomous() ? 'RETAKE' : 'HUMAN_REVIEW'),
        reasons: capture.reasons,
        warnings: capture.warnings,
        captureGate: capture,
        normalizedFields: {},
        uniquenessConflicts: [],
        consistency: { warnings: [], contradictions: [] },
        issuerVerification: { state: 'NOT_ATTEMPTED_CAPTURE_GATE' },
        evaluatedAt: this.now().toISOString(),
      };
    }

    const internal = evaluateDocument({
      db: this.db,
      driverId,
      documentType,
      fields,
      currentDocumentId: documentId,
      officialVerification: officialVerification || null,
    });

    let issuer = officialVerification;
    if (!issuer && documentType !== 'PROFILE_PHOTO' && documentType !== 'VEHICLE_PHOTO' && documentType !== 'BANK_PASSBOOK' && documentType !== 'PUC') {
      issuer = await this.providerRegistry.verify(documentType, {
        driverId,
        documentId,
        documentType,
        fields: internal.normalizedFields,
      });
    }

    const final = decide({
      autonomous: this._autonomous(),
      signals,
      ai: aiAssessment,
      auditSample: Boolean(aiAssessment && aiAssessment.clear) && this.random() < this._auditRate(),
      conflicts: [
        ...internal.uniquenessConflicts.map(conflict => ({
          type: conflict.code === 'IDENTITY_ALREADY_REGISTERED' || conflict.code === 'LICENSE_BELONGS_TO_ANOTHER_DRIVER' ? 'DUPLICATE' : 'CONFLICT',
          severity: 'HARD',
          code: conflict.code,
        })),
        ...internal.consistency.contradictions.map(conflict => ({
          type: 'CONFLICT',
          severity: 'SOFT',
          code: conflict.code,
        })),
      ],
      missingFields: internal.missingRequired,
      warnings: [...capture.warnings, ...internal.consistency.warnings],
      issuer: issuer || { state: 'PENDING_PARTNER_ACCESS' },
    });

    return {
      verificationId: `kyc_${crypto.randomBytes(12).toString('hex')}`,
      driverId,
      documentId,
      documentType,
      decision: final.decision,
      reasons: final.reasons,
      warnings: final.warnings,
      captureGate: capture,
      normalizedFields: internal.normalizedFields,
      uniquenessConflicts: internal.uniquenessConflicts,
      consistency: internal.consistency,
      issuerVerification: issuer || { state: 'PENDING_PARTNER_ACCESS' },
      aiChecks: aiAssessment ? aiAssessment.checks : [],
      evaluatedAt: this.now().toISOString(),
    };
  }

  // Share of clear AI approvals that a person re-checks anyway (default 10%).
  _auditRate() {
    const pct = Number(this.env.KYC_AI_AUDIT_SAMPLE_PCT);
    return (Number.isFinite(pct) && pct >= 0 && pct <= 100 ? pct : 10) / 100;
  }
}

module.exports = { KycVerificationOrchestrator };
