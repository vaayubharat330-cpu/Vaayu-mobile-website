'use strict';

/** Plain-language messages for the driver app. Codes come from the KYC checks; unknown codes are skipped. */
const MESSAGES = Object.freeze({
  WRONG_DOCUMENT: 'This is not the document you selected. Choose the right type or take a photo of the correct document.',
  FIELDS_NOT_READABLE: 'We could not read all the details. Place the document flat in good light and take the photo again.',
  SELFIE_NEEDS_ONE_FACE: 'The selfie must show only your face, clearly, with nobody else in the frame.',
  EXPIRED_DOCUMENT: 'This document has expired. Upload the renewed one.',
  IMAGE_TOO_POOR: 'The photo is too blurry or dark. Take it again in good light.',
  HANDWRITTEN_CONTENT: 'Handwritten documents cannot be accepted. Upload the original printed or card document.',
  SYNTHETIC_OR_EDITED_CONTENT: 'This image looks edited. Upload a fresh photo of the original document.',
  DOCUMENT_NOT_DETECTED: 'We could not find a document in the photo. Fit the whole document in the frame.',
  PAN_FORMAT: 'The PAN number could not be read correctly. Take the photo again.',
  LICENCE_FORMAT: 'The licence number could not be read correctly. Take the photo again.',
  VEHICLE_NUMBER_FORMAT: 'The vehicle number could not be read correctly. Take the photo again.',
  UNDERAGE: 'Drivers must be 18 or older. A team member will check the date of birth.',
  NAME_DIFFERS_FROM_SIGNUP: 'The name on the document differs from the name you signed up with. A team member will check.',
  LOW_CONFIDENCE: 'A team member will check this photo because it was hard to read.',
  FACE_MATCH_REQUIRED: 'A team member will compare your selfie with your ID photo.',
  FACE_MISMATCH: 'The selfie did not clearly match the ID photo. A team member will check.',
  AUDIT_SAMPLE: 'A team member will take a quick look as a routine check.',
  AI_READER_UNAVAILABLE: 'Your document was received and a team member will verify it.',
  AUTHORITATIVE_VERIFICATION_UNAVAILABLE: 'Your document was received and a team member will verify it.',
  LICENCE_CLASS_MISMATCH: 'A team member will check that your licence covers your vehicle.',
  LICENCE_CLASS_UNKNOWN: 'A team member will check that your licence covers your vehicle.',
  VEHICLE_NUMBER_MISMATCH: 'The vehicle number differs from your other documents. A team member will check.',
  PERMIT_NEEDS_PERSON: 'Permits are checked by a team member.',
  IDENTITY_ALREADY_REGISTERED: 'This document is already registered with another VAAYU account.',
  LICENSE_BELONGS_TO_ANOTHER_DRIVER: 'This licence is already registered with another VAAYU account.',
});

function messagesFor(codes = []) {
  const seen = new Set();
  const out = [];
  for (const code of codes) {
    let key = code;
    if (!MESSAGES[key] && /^NAME_MISMATCH_|^DOB_MISMATCH_/.test(code)) key = 'NAME_DIFFERS_FROM_SIGNUP';
    const text = MESSAGES[key];
    if (text && !seen.has(text)) { seen.add(text); out.push(text); }
  }
  return out;
}

module.exports = { messagesFor, MESSAGES };
