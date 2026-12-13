'use strict';

/** Plain-language messages for the driver app. Codes come from the KYC checks; unknown codes are skipped. */
const MESSAGES = Object.freeze({
  WRONG_DOCUMENT: 'This is not the document you selected. Choose the right type or take a photo of the correct document.',
  FIELDS_NOT_READABLE: 'We could not read all the details. Place the document flat in good light and take the photo again.',
  SELFIE_NEEDS_ONE_FACE: 'The selfie must show only your face, clearly, with nobody else in the frame.',
  EXPIRED_DOCUMENT: 'This document has expired. Upload the renewed one.',
  IMAGE_TOO_POOR: 'The photo is too blurry or dark. Take it again in good light.',
  IMAGE_BLURRY: 'The photo is blurry. Hold the phone steady, let it focus, and take it again.',
  IMAGE_TOO_DARK: 'The photo is too dark. Take it again in good light.',
  IMAGE_GLARE: 'There is glare or too much light on the photo. Tilt the document a little so the light does not shine on it, and take it again.',
  IMAGE_TOO_SMALL: 'The photo is too small or too far away. Move closer so the document fills the frame, and take it again.',
  IMAGE_LOW_CONTRAST: 'The photo looks washed out. Take it again in good light, with the document on a plain dark surface.',
  DOCUMENT_TOO_SMALL_IN_FRAME: 'The document is too small in the photo. Move closer so it fills the frame.',
  IMAGE_UNREADABLE: 'This file could not be opened as a photo. Take a new JPEG or PNG photo.',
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

// With nobody reviewing, a message must say what the driver can do, never "a team member will check".
const AUTONOMOUS_MESSAGES = Object.freeze({
  UNDERAGE: 'Drivers must be 18 or older. The date of birth on this document does not qualify.',
  NAME_DIFFERS_FROM_SIGNUP: 'The name on this document differs from the name on your account. Upload a document in your own name, or correct your name on your account.',
  LOW_CONFIDENCE: 'We could not read this photo clearly. Place the document flat in good light with all four corners visible and take it again.',
  FACE_MATCH_REQUIRED: 'We could not compare your face clearly. Take the selfie facing the camera in good light, without a cap or sunglasses.',
  FACE_UNSURE: 'We could not compare your face clearly. Take the selfie facing the camera in good light, without a cap or sunglasses.',
  FACE_MISMATCH: 'The face did not match the photo on your ID. Retake the selfie, or upload your own ID.',
  AI_READER_UNAVAILABLE: 'We could not read this file. Upload a clear JPEG or PNG photo of the document.',
  AUTHORITATIVE_VERIFICATION_UNAVAILABLE: 'We could not read this file. Upload a clear JPEG or PNG photo of the document.',
  LICENCE_CLASS_MISMATCH: 'The classes on your licence do not cover this vehicle type. Upload a licence that does.',
  LICENCE_CLASS_UNKNOWN: 'We could not read the vehicle classes on your licence. Take the photo again with the class table in view.',
  VEHICLE_NUMBER_MISMATCH: 'The vehicle number differs from your other documents. Upload documents for the same vehicle.',
  SYNTHETIC_OR_EDITED_CONTENT: 'This image looks edited or copied. Upload a fresh photo of the original document.',
  FRAUD_SIGNAL: 'This image could not be accepted. Upload a fresh photo of the original document.',
});

function messagesFor(codes = [], { autonomous = false } = {}) {
  const seen = new Set();
  const out = [];
  // When nothing could be read at all, "wrong document" would only confuse the driver: ask for a clear photo.
  const unreadable = codes.includes('DOCUMENT_NOT_DETECTED');
  for (const code of codes) {
    if (unreadable && code === 'WRONG_DOCUMENT') continue;
    let key = code;
    if (!MESSAGES[key] && /^NAME_MISMATCH_|^DOB_MISMATCH_/.test(code)) key = 'NAME_DIFFERS_FROM_SIGNUP';
    const text = (autonomous && AUTONOMOUS_MESSAGES[key]) || MESSAGES[key];
    if (text && !seen.has(text)) { seen.add(text); out.push(text); }
  }
  return out;
}

module.exports = { messagesFor, MESSAGES };
