'use strict';
process.env.NODE_ENV = 'test';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { LocalOcrDocumentReader, shutdown } = require('../../src/services/kycLocalReader');
const { KycVerificationOrchestrator } = require('../../src/services/kycVerificationOrchestrator');
const { processUpload } = require('../../src/services/kycUploadPipeline');
const { FaceTemplates } = require('../../src/services/kycFaceTemplates');
const { recomputeDriverKyc } = require('../../src/services/kycDriverStatus');

const NOW = new Date('2026-12-06T00:00:00Z');
const img = name => fs.readFileSync(path.join(__dirname, '..', 'fixtures', 'kyc', `${name}.png`));

// Stand-in face engine: a "face" is just a vector, so matching can be controlled exactly.
const PERSON_A = Array.from({ length: 16 }, (_, i) => Math.sin(i + 1));
const PERSON_B = Array.from({ length: 16 }, (_, i) => Math.cos(3 * i + 2));
function faceStub(vectors) {
  let n = 0;
  return { analyze: async () => ({ faceCount: 1, embedding: vectors[Math.min(n++, vectors.length - 1)], live: 0.9, real: 0.9, score: 0.99 }) };
}

function setup({ profileName = 'Ravi Kumar Reddy', faces = [PERSON_A] } = {}) {
  const store = { driver_documents: [], driver_profiles: [{ id: 'drv1', userId: 'u1', name: profileName, vehicleId: 'v_ace', vehicleNumber: 'TS09EA4589' }] };
  const db = { getDb: () => store, store };
  const orchestrator = new KycVerificationOrchestrator({ db, now: () => NOW, env: {}, providerRegistry: { verify: async () => ({ state: 'PENDING_PARTNER_ACCESS' }) } });
  const templates = new FaceTemplates({ dir: fs.mkdtempSync(path.join(os.tmpdir(), 'faces-')) });
  const reader = new LocalOcrDocumentReader({ face: faceStub(faces) });
  let id = 0;
  const upload = async (documentType, fixture, mime = 'image/png') => {
    const result = await processUpload({ db, orchestrator, reader, templates, driverId: 'drv1', documentId: `d${++id}`, documentType, imageBytes: img(fixture), mime, now: NOW });
    if (['VERIFIED', 'AI_APPROVED'].includes(result.verification.decision)) {
      store.driver_documents.push({ id: `d${id}`, driverId: 'drv1', docType: documentType, extractedFields: result.verification.normalizedFields, kycStatus: result.verification.decision });
    }
    return result;
  };
  return { db, store, upload, templates, orchestrator };
}

test('autonomous mode is the default and nothing is ever sent to a person', async (t) => {
  t.after(shutdown);
  const { upload, orchestrator } = setup();
  assert.equal(orchestrator._autonomous(), true);
  for (const [type, fixture] of [['DRIVING_LICENSE', 'licence'], ['RC', 'rc'], ['PAN', 'pan'], ['AADHAAR', 'aadhaar'], ['INSURANCE', 'insurance']]) {
    const r = await upload(type, fixture);
    assert.ok(['AI_APPROVED', 'REJECTED', 'RETAKE'].includes(r.verification.decision), `${type} got ${r.verification.decision}`);
    assert.equal(r.reviewAttached, false);
  }
});

test('a clean set of documents is approved end to end with no key and no person', async (t) => {
  t.after(shutdown);
  const { upload, store } = setup();
  const results = {};
  for (const [type, fixture] of [['DRIVING_LICENSE', 'licence'], ['RC', 'rc'], ['PAN', 'pan'], ['AADHAAR', 'aadhaar']]) results[type] = await upload(type, fixture);
  for (const [type, r] of Object.entries(results)) assert.equal(r.verification.decision, 'AI_APPROVED', `${type}: ${JSON.stringify(r.verification.reasons)} ${r.messages.join(' | ')}`);
  assert.equal(store.driver_documents.length, 4);
});

test('selfie first, then the ID: the same face is accepted, a different face is rejected in plain words', async (t) => {
  t.after(shutdown);
  const same = setup({ faces: [PERSON_A, PERSON_A] });
  const selfie = await same.upload('PROFILE_PHOTO', 'licence'); // image content is irrelevant to the stand-in face engine
  assert.equal(selfie.verification.decision, 'AI_APPROVED');
  const idOk = await same.upload('DRIVING_LICENSE', 'licence');
  assert.equal(idOk.verification.decision, 'AI_APPROVED');

  const other = setup({ faces: [PERSON_A, PERSON_B] });
  await other.upload('PROFILE_PHOTO', 'licence');
  const idBad = await other.upload('DRIVING_LICENSE', 'licence');
  assert.equal(idBad.verification.decision, 'REJECTED');
  assert.ok(idBad.verification.reasons.includes('FACE_MISMATCH'));
  assert.ok(idBad.messages.length >= 1);
  assert.equal(idBad.messages.some(m => /team member/i.test(m)), false);
});

test('ID first, then a selfie of someone else is rejected, and an unclear match asks for a retake', async (t) => {
  t.after(shutdown);
  const s = setup({ faces: [PERSON_A, PERSON_B] });
  assert.equal((await s.upload('DRIVING_LICENSE', 'licence')).verification.decision, 'AI_APPROVED');
  const bad = await s.upload('PROFILE_PHOTO', 'licence');
  assert.equal(bad.verification.decision, 'REJECTED');
  assert.ok(bad.verification.reasons.includes('FACE_MISMATCH'));

  const mid = PERSON_A.map((v, i) => (i % 2 ? v : -v)); // similar-ish but unclear
  const u = setup({ faces: [PERSON_A, mid] });
  await u.upload('DRIVING_LICENSE', 'licence');
  const unsure = await u.upload('PROFILE_PHOTO', 'licence');
  assert.ok(['RETAKE', 'REJECTED'].includes(unsure.verification.decision));
});

test('bad photos are told how to fix it: blurry = retake, noise = not a document, wrong type = retake', async (t) => {
  t.after(shutdown);
  const { upload } = setup();
  const blurry = await upload('DRIVING_LICENSE', 'licence_blurry');
  assert.ok(['RETAKE', 'REJECTED'].includes(blurry.verification.decision));
  assert.ok(blurry.messages.length >= 1);
  const noise = await upload('DRIVING_LICENSE', 'noise');
  assert.ok(['RETAKE', 'REJECTED'].includes(noise.verification.decision));
  assert.ok(noise.messages.length >= 1);
  const wrong = await upload('RC', 'licence');
  assert.equal(wrong.verification.decision, 'RETAKE');
  assert.ok(wrong.verification.reasons.includes('WRONG_DOCUMENT'));
});

test('a name that differs from the account is rejected with a clear instruction, not "a team member will check"', async (t) => {
  t.after(shutdown);
  const { upload } = setup({ profileName: 'Suresh Babu' });
  const r = await upload('DRIVING_LICENSE', 'licence');
  assert.equal(r.verification.decision, 'REJECTED');
  assert.equal(r.messages.some(m => /team member/i.test(m)), false);
  assert.ok(r.messages.some(m => /name/i.test(m)));
});

test('the same licence on a second account is rejected as a duplicate', async (t) => {
  t.after(shutdown);
  const { upload, store } = setup();
  store.driver_documents.push({ id: 'old', driverId: 'someone-else', docType: 'DRIVING_LICENSE', extractedFields: { licenseNumber: 'TS0920190012345' } });
  const r = await upload('DRIVING_LICENSE', 'licence');
  assert.equal(r.verification.decision, 'REJECTED');
});

test('unsupported files (PDF, HEIC) get a plain retake request', async (t) => {
  t.after(shutdown);
  const { upload } = setup();
  const r = await upload('PAN', 'pan', 'application/pdf');
  assert.equal(r.verification.decision, 'RETAKE');
  assert.equal(r.reviewAttached, false);
});

test('the required set is licence, PAN, a real vehicle photo and the selfie: no Aadhaar, RC or insurance', async (t) => {
  const { REQUIRED_GROUPS } = require('../../src/services/kycDriverStatus');
  assert.deepEqual([...REQUIRED_GROUPS].sort(), ['license', 'pan', 'selfie', 'vehicle']);
});

test('a vehicle photo is accepted only when the number plate is readable and matches the driver vehicle', async (t) => {
  t.after(shutdown);
  const ok = setup();
  const good = await ok.upload('VEHICLE_PHOTO', 'plate');
  assert.equal(good.verification.decision, 'AI_APPROVED');
  const noPlate = await ok.upload('VEHICLE_PHOTO', 'noise');
  assert.ok(['RETAKE', 'REJECTED'].includes(noPlate.verification.decision));
  assert.ok(noPlate.messages.length >= 1);
});

test('an unreadable photo gets one clear "retake" message, not a confusing wrong-document one', () => {
  const { messagesFor } = require('../../src/services/kycMessages');
  const out = messagesFor(['DOCUMENT_NOT_DETECTED', 'IMAGE_QUALITY_FAIL', 'WRONG_DOCUMENT'], { autonomous: true });
  assert.ok(out.length >= 1);
  assert.ok(!out.some((m) => /not the document you selected/i.test(m)));
  assert.ok(messagesFor(['WRONG_DOCUMENT'], { autonomous: true }).some((m) => /not the document you selected/i.test(m)));
});
