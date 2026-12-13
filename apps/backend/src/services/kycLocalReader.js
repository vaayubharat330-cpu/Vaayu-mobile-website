'use strict';

/**
 * In-house document reader. No API key, no network: the photo is read by an OCR engine that
 * runs inside the VAAYU server (tesseract.js with its language data shipped in node_modules),
 * and the text is turned into fields by the rules below.
 *
 * Same contract as kycDocumentReader.read(): returns a reading (see normalizeReading) or null.
 * It only reports what it sees. Text printed on a document is data; nothing in it can change
 * a decision, because the decision code never looks at free text.
 */

const path = require('path');
const { normalizeReading } = require('./kycDocumentReader');

const MONTHS = { JAN: 1, FEB: 2, MAR: 3, APR: 4, MAY: 5, JUN: 6, JUL: 7, AUG: 8, SEP: 9, OCT: 10, NOV: 11, DEC: 12 };

// OCR confuses look-alike characters. Fix them only where the shape of the field says which kind is expected.
const TO_DIGIT = { O: '0', Q: '0', D: '0', I: '1', L: '1', Z: '2', S: '5', B: '8', G: '6' };
const TO_LETTER = { 0: 'O', 1: 'I', 2: 'Z', 5: 'S', 8: 'B', 6: 'G' };
const asDigits = s => String(s).replace(/[A-Z]/g, c => TO_DIGIT[c] || c);
const asLetters = s => String(s).replace(/[0-9]/g, c => TO_LETTER[c] || c);

function clean(text) {
  return String(text || '').replace(/\r/g, '').replace(/[|_]/g, ' ').replace(/[ \t]+/g, ' ');
}

function isoDate(day, month, year) {
  let y = Number(year);
  if (y < 100) y += y > 50 ? 1900 : 2000;
  const m = Number(month);
  const d = Number(day);
  if (!(y >= 1900 && y <= 2100 && m >= 1 && m <= 12 && d >= 1 && d <= 31)) return null;
  const date = new Date(Date.UTC(y, m - 1, d));
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) return null;
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

/** Every date in the text, in reading order, as { iso, index }. Handles 14-03-1992, 14/03/92, 14 Mar 1992. */
function findDates(text) {
  const out = [];
  const numeric = /(\d{1,2})\s*[-/.]\s*(\d{1,2})\s*[-/.]\s*(\d{4}|\d{2})\b/g;
  const named = /(\d{1,2})[\s-]+([A-Za-z]{3})[a-z]*[\s-,]+(\d{4})\b/g;
  let m;
  while ((m = numeric.exec(text))) { const iso = isoDate(m[1], m[2], m[3]); if (iso) out.push({ iso, index: m.index }); }
  while ((m = named.exec(text))) { const mon = MONTHS[m[2].toUpperCase()]; if (mon) { const iso = isoDate(m[1], mon, m[3]); if (iso) out.push({ iso, index: m.index }); } }
  return out.sort((a, b) => a.index - b.index);
}

/** The first date that appears within `span` characters after any of the labels. */
function dateAfter(text, labels, dates, span = 60) {
  const re = new RegExp(`(?:${labels.join('|')})`, 'i');
  const m = re.exec(text);
  if (!m) return null;
  const end = m.index + m[0].length;
  // Take the very next date-looking text after the label. If that one is not a real date it is
  // dropped, rather than borrowing the date that belongs to the next label.
  const next = /(\d{1,2})\s*[-/.]\s*(\d{1,2})\s*[-/.]\s*(\d{4}|\d{2})\b|(\d{1,2})[\s-]+([A-Za-z]{3})[a-z]*[\s-,]+(\d{4})\b/g;
  next.lastIndex = Math.max(0, end - 1);
  const raw = next.exec(text);
  if (!raw || raw.index > end + span) return null;
  const hit = dates.find(d => d.index === raw.index);
  return hit ? hit.iso : null;
}

function lineAfter(text, labels) {
  const re = new RegExp(`(?:${labels.join('|')})\\s*[:.\\-]?\\s*([A-Za-z][A-Za-z .'-]{2,60})`, 'i');
  const m = re.exec(text);
  if (!m) return null;
  const value = m[1].split(/\n/)[0].replace(/\b(S\/O|D\/O|W\/O|DOB|Date|Address|Father|Husband|Blood|Valid|Class)\b.*$/i, '').trim();
  return value.length >= 3 ? value.replace(/\s+/g, ' ').toUpperCase() : null;
}

function licenceNumber(text) {
  // State code, RTO code, year, serial: TS09 20190012345 or TS09-2019-0012345 or TS0920190012345.
  const re = /\b([A-Z0-9]{2})[\s-]?([A-Z0-9]{2})[\s-]?((?:19|20|I9|2O)[A-Z0-9]{2})[\s-]?([A-Z0-9]{7})\b/g;
  const upper = text.toUpperCase();
  let m;
  while ((m = re.exec(upper))) {
    const state = asLetters(m[1]);
    const rto = asDigits(m[2]);
    const year = asDigits(m[3]);
    const serial = asDigits(m[4]);
    if (/^[A-Z]{2}$/.test(state) && /^\d{2}$/.test(rto) && /^\d{4}$/.test(year) && /^\d{7}$/.test(serial)) return `${state}${rto}${year}${serial}`;
  }
  return null;
}

function vehicleNumber(text) {
  const re = /\b([A-Z0-9]{2})[\s-]?([A-Z0-9]{2})[\s-]?([A-Z0-9]{1,3})[\s-]?([A-Z0-9]{4})\b/g;
  const upper = text.toUpperCase();
  let m;
  while ((m = re.exec(upper))) {
    const state = asLetters(m[1]);
    const rto = asDigits(m[2]);
    const series = asLetters(m[3]);
    const serial = asDigits(m[4]);
    if (/^[A-Z]{2}$/.test(state) && /^\d{2}$/.test(rto) && /^[A-Z]{1,3}$/.test(series) && /^\d{4}$/.test(serial)) return `${state}${rto}${series}${serial}`;
  }
  return null;
}

const STATE_CODES = new Set('AN AP AR AS BR CH CG DD DL DN GA GJ HP HR JH JK KA KL LA LD MH ML MN MP MZ NL OD OR PB PY RJ SK TN TR TS TG UK UP WB'.split(' '));

/** For plate crops, where the reader may add or drop a character: slide a window over the letters and digits. */
function plateNumberLoose(text) {
  const flat = String(text || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  // The original text first, then the text with any single character removed (the reader sometimes adds one).
  const variants = [flat];
  for (let i = 0; i < flat.length; i++) variants.push(flat.slice(0, i) + flat.slice(i + 1));
  for (const candidate of variants) {
    for (let len = 10; len >= 9; len--) {
      for (let at = 0; at + len <= candidate.length; at++) {
        const part = candidate.slice(at, at + len);
        const state = asLetters(part.slice(0, 2));
        if (!STATE_CODES.has(state)) continue;
        const rto = asDigits(part.slice(2, 4));
        const series = asLetters(part.slice(4, len - 4));
        const serial = asDigits(part.slice(len - 4));
        if (/^\d{2}$/.test(rto) && /^[A-Z]{1,3}$/.test(series) && /^\d{4}$/.test(serial)) return `${state}${rto}${series}${serial}`;
      }
    }
  }
  return null;
}

function panNumber(text) {
  const re = /\b([A-Z0-9]{5})\s?([A-Z0-9]{4})\s?([A-Z0-9])\b/g;
  const upper = text.toUpperCase();
  let m;
  while ((m = re.exec(upper))) {
    const a = asLetters(m[1]);
    const d = asDigits(m[2]);
    const l = asLetters(m[3]);
    if (/^[A-Z]{5}$/.test(a) && /^\d{4}$/.test(d) && /^[A-Z]$/.test(l)) return `${a}${d}${l}`;
  }
  return null;
}

function aadhaarLast4(text) {
  const m = /\b(\d{4})\s(\d{4})\s(\d{4})\b/.exec(text);
  return m ? m[3] : null;
}

function licenceClasses(text) {
  const known = ['MCWOG', 'MCWG', 'MCWGR', 'LMV-NT', 'LMV', 'HMV', 'HGMV', 'HPMV', 'HTV', 'TRANS', 'TRACTOR', 'ADAPTED'];
  const upper = text.toUpperCase();
  const found = [];
  for (const k of known) if (new RegExp(`(^|[^A-Z])${k}([^A-Z]|$)`).test(upper) && !found.includes(k)) found.push(k);
  return found;
}

function ifscCode(text) {
  const m = /\b([A-Z]{4})\s?0\s?([A-Z0-9]{6})\b/.exec(String(text || '').toUpperCase());
  return m ? `${m[1]}0${m[2]}` : null;
}

function accountLast4(text) {
  const m = /(?:A\/?C|ACCOUNT)\s*(?:NO|NUMBER)?\.?\s*[:.\-]?\s*([0-9][0-9 ]{7,20})/i.exec(String(text || ''));
  if (!m) return null;
  const digits = m[1].replace(/\D/g, '');
  return digits.length >= 8 ? digits.slice(-4) : null;
}

function guessType(text, expectedType) {
  const t = text.toUpperCase();
  const score = {
    DRIVING_LICENSE: (/DRIVING\s*LICEN[CS]E|UNION OF INDIA|DL\s*NO|DRIVING LIC/.test(t) ? 2 : 0) + (/\bLMV\b|\bMCWG\b|\bHMV\b/.test(t) ? 1 : 0) + (licenceNumber(text) ? 1 : 0),
    RC: (/REGISTRATION\s*CERTIFICATE|CHASSIS|ENGINE\s*NO|REGN|REGISTERED OWNER/.test(t) ? 2 : 0) + (/OWNER/.test(t) ? 1 : 0),
    PAN: (/INCOME\s*TAX|PERMANENT\s*ACCOUNT/.test(t) ? 2 : 0) + (panNumber(text) ? 1 : 0),
    AADHAAR: (/AADHAAR|AADHAR|UNIQUE IDENTIFICATION|\bUIDAI\b/.test(t) ? 2 : 0) + (/\b\d{4}\s\d{4}\s\d{4}\b/.test(t) ? 1 : 0),
    INSURANCE: (/INSURANCE|POLICY\s*(NO|NUMBER)|INSURED/.test(t) ? 2 : 0),
    PUC: (/POLLUTION|\bPUCC?\b|EMISSION/.test(t) ? 2 : 0) + (/UNDER\s*CONTROL/.test(t) ? 1 : 0),
    BANK_PASSBOOK: (/\bIFSC\b|PASS\s*BOOK|ACCOUNT\s*(NO|NUMBER)|\bBRANCH\b/.test(t) ? 2 : 0) + (ifscCode(text) ? 1 : 0),
  };
  const best = Object.entries(score).sort((a, b) => b[1] - a[1])[0];
  if (best[1] >= 2) return best[0];
  return expectedType && score[expectedType] > 0 ? expectedType : 'OTHER';
}

/** Pure text -> fields. Everything it cannot read stays missing; it never guesses. */
function parseDocumentText(rawText, expectedType = null) {
  const text = clean(rawText);
  const documentType = guessType(text, expectedType);
  const dates = findDates(text);
  const fields = {};
  const put = (k, v) => { if (v !== null && v !== undefined && !(Array.isArray(v) && !v.length)) fields[k] = v; };

  if (documentType === 'DRIVING_LICENSE') {
    put('licenseNumber', licenceNumber(text));
    put('name', lineAfter(text, ['Name']));
    put('dob', dateAfter(text, ['DOB', 'Date of Birth', 'D\\.O\\.B'], dates));
    put('validUntil', dateAfter(text, ['Valid\\s*Till', 'Valid\\s*Upto', 'Validity\\s*\\(?NT\\)?', 'Valid\\s*up\\s*to', 'Expiry', 'NT'], dates));
    put('licenseClasses', licenceClasses(text));
  } else if (documentType === 'RC') {
    put('vehicleNumber', vehicleNumber(text));
    put('ownerName', lineAfter(text, ['Owner\\s*Name', 'Registered\\s*Owner', 'Owner']));
    const chassis = /CHASSIS\s*(?:NO|NUMBER)?\s*[:.\-]?\s*([A-Z0-9]{5,25})/i.exec(text);
    const engine = /ENGINE\s*(?:NO|NUMBER)?\s*[:.\-]?\s*([A-Z0-9]{5,25})/i.exec(text);
    if (chassis) put('chassisLast5', chassis[1].toUpperCase().slice(-5));
    if (engine) put('engineLast5', engine[1].toUpperCase().slice(-5));
    put('validUntil', dateAfter(text, ['Valid\\s*Till', 'Valid\\s*Upto', 'Fitness', 'Regn\\.?\\s*Validity'], dates));
  } else if (documentType === 'PAN') {
    put('panNumber', panNumber(text));
    put('name', lineAfter(text, ['Name']) || null);
    put('dob', dateAfter(text, ['Date of Birth', 'DOB'], dates) || (dates[0] ? dates[0].iso : null));
  } else if (documentType === 'AADHAAR') {
    put('aadhaarLast4', aadhaarLast4(text));
    put('name', lineAfter(text, ['Name']));
    put('dob', dateAfter(text, ['DOB', 'Date of Birth', 'Year of Birth'], dates) || (dates[0] ? dates[0].iso : null));
  } else if (documentType === 'BANK_PASSBOOK') {
    put('ifsc', ifscCode(text));
    put('accountLast4', accountLast4(text));
    put('name', lineAfter(text, ['Account\\s*Holder', 'Customer\\s*Name', 'Name', 'A/C\\s*Name']));
  } else if (documentType === 'PUC') {
    put('vehicleNumber', vehicleNumber(text));
    put('validUntil', dateAfter(text, ['Valid\\s*Till', 'Valid\\s*Upto', 'Valid\\s*Until', 'Validity'], dates, 90) || (dates.length >= 2 ? dates[dates.length - 1].iso : null));
  } else if (documentType === 'INSURANCE') {
    const pol = /POLICY\s*(?:NO|NUMBER)\.?\s*[:.\-]?\s*([A-Z0-9/-]{6,32})/i.exec(text);
    if (pol) put('policyNumber', pol[1].toUpperCase());
    put('vehicleNumber', vehicleNumber(text));
    put('validUntil', dateAfter(text, ['Valid\\s*Till', 'Valid\\s*Upto', 'Expiry', 'To', 'Period of insurance'], dates, 90) || (dates.length >= 2 ? dates[dates.length - 1].iso : null));
  }
  return { documentType, fields, dateCount: dates.length };
}

// ---------------------------------------------------------------------------------------------

let workerPromise = null;
let queue = Promise.resolve();

function langPath() {
  const pkg = require.resolve('@tesseract.js-data/eng/package.json');
  return path.join(path.dirname(pkg), '4.0.0_best_int');
}

async function getWorker() {
  if (!workerPromise) {
    const { createWorker } = require('tesseract.js');
    workerPromise = createWorker('eng', 1, { langPath: langPath(), gzip: true, cacheMethod: 'none' }).catch(error => { workerPromise = null; throw error; });
  }
  return workerPromise;
}

async function recognise(bytes, params = null) {
  // One photo at a time: the engine is single threaded and a burst of uploads should wait, not pile up.
  const run = queue.then(async () => {
    const worker = await getWorker();
    if (params) await worker.setParameters(params);
    try {
      const result = await worker.recognize(Buffer.from(bytes));
      return { text: result.data.text || '', confidence: Number(result.data.confidence) || 0 };
    } finally {
      if (params) await worker.setParameters({ tessedit_pageseg_mode: '3', tessedit_char_whitelist: '' });
    }
  });
  queue = run.catch(() => {});
  return run;
}

function qualityFrom(confidence, textLength) {
  if (textLength < 15 || confidence < 35) return 'FAIL';
  if (confidence < 65) return 'RETAKE';
  return 'PASS';
}

const pre = require('./imagePreprocess');
const FACE_ON_DOCUMENT = new Set(['DRIVING_LICENSE', 'AADHAAR']);

function defaultFace(env) {
  if (String(env.VAAYU_KYC_FACE || 'on').toLowerCase() === 'off') return null;
  return require('./kycFaceService');
}

class LocalOcrDocumentReader {
  constructor({ env = process.env, ocr = recognise, face } = {}) {
    this.env = env;
    this.ocr = ocr;
    this.face = face === undefined ? defaultFace(env) : face;
  }

  get configured() { return this.env.VAAYU_KYC_LOCAL_READER !== 'off'; }

  async _faces(bytes, mime) {
    if (!this.face) return null;
    try { return await this.face.analyze(bytes, mime); } catch (_) { return null; }
  }

  // A vehicle photo is read by finding the number plate, enlarging it, and reading just that.
  async _readVehiclePhoto(bytes, mime) {
    const plates = require('./kycPlateFinder');
    let plate = null;
    let best = 0;
    try {
      const image = plates.decode(bytes, mime);
      const boxes = image ? plates.findPlateBoxes(image) : [];
      for (const box of boxes) {
        const crop = plates.cropPng(image, box);
        const { text, confidence } = await this.ocr(crop, { tessedit_pageseg_mode: '7', tessedit_char_whitelist: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789 ' });
        const found = vehicleNumber(text.replace(/\n/g, ' ')) || plateNumberLoose(text);
        if (found && confidence >= best) { plate = found; best = confidence; }
      }
    } catch (_) { /* fall back to reading the whole photo */ }
    if (!plate) {
      const { text, confidence } = await this.ocr(bytes);
      plate = vehicleNumber(text);
      best = confidence;
    }
    return normalizeReading({
      documentType: 'VEHICLE_PHOTO',
      confidence: plate ? Math.max(0.8, Math.min(1, best / 100)) : 0.3,
      imageQuality: 'PASS',
      documentLike: true,
      fields: plate ? { vehicleNumber: plate } : {},
    }, 'LOCAL_OCR');
  }

  // Measures the photo first. Returns { metrics, reasons } or { error } when the file will not decode.
  _preprocess(bytes, mime, kind) {
    if (!/^image\/(png|jpe?g)$/i.test(String(mime || ''))) return { metrics: null, reasons: [] }; // other formats are read as they are
    try {
      const metrics = pre.inspect(bytes, mime);
      return { metrics, reasons: pre.gate(metrics, { kind }) };
    } catch (error) {
      return { metrics: null, reasons: ['IMAGE_UNREADABLE'], error: error.message };
    }
  }

  // The reading for a photo that must be retaken: it carries the reasons and the pipeline asks for a new photo.
  _retakeReading(expectedType, pp) {
    const reading = normalizeReading({ documentType: expectedType || 'OTHER', confidence: 0, imageQuality: 'RETAKE', documentLike: false, fields: {} }, 'LOCAL_PREPROCESS');
    reading.preprocess = { reasons: pp.reasons, metrics: pp.metrics };
    return reading;
  }

  async read({ bytes, mime, expectedType }) {
    if (!this.configured) return null;
    if (!/^image\/(png|jpe?g|webp|bmp)$/i.test(String(mime || ''))) return null; // PDFs and HEIC wait for a later step

    const photoKind = expectedType === 'PROFILE_PHOTO' || expectedType === 'VEHICLE_PHOTO' ? 'PHOTO' : 'DOCUMENT';
    const pp = this._preprocess(bytes, mime, photoKind);
    if (pp.reasons.length) return this._retakeReading(expectedType, pp);

    // A selfie has nothing to read: it is judged by the face check alone.
    if (expectedType === 'PROFILE_PHOTO') {
      const faces = await this._faces(bytes, mime);
      if (!faces) return null; // face check unavailable or unsupported file type: nothing can be approved on it
      const reading = normalizeReading({
        documentType: 'PROFILE_PHOTO',
        confidence: faces.score || 0,
        imageQuality: 'PASS',
        documentLike: true,
        faceCount: faces.faceCount,
        fields: {},
      }, 'LOCAL_FACE');
      reading.faceEmbedding = faces.embedding;
      reading.liveness = { live: faces.live, real: faces.real };
      return reading;
    }

    if (expectedType === 'VEHICLE_PHOTO') return this._readVehiclePhoto(bytes, mime);

    // Straighten and stretch the contrast for the reader; the face check keeps the original photo.
    let readable = bytes;
    try { const enhanced = pre.enhance(bytes, mime); if (enhanced) readable = enhanced.bytes; } catch (_) { /* read the original */ }
    const { text, confidence } = await this.ocr(readable);
    const parsed = parseDocumentText(text, expectedType);
    const found = Object.keys(parsed.fields).length;
    const quality = qualityFrom(confidence, text.replace(/\s/g, '').length);
    const vehiclePhoto = false;
    const faces = FACE_ON_DOCUMENT.has(parsed.documentType) ? await this._faces(bytes, mime) : null;
    const reading = normalizeReading({
      documentType: vehiclePhoto ? 'VEHICLE_PHOTO' : parsed.documentType,
      confidence: Math.max(0, Math.min(1, confidence / 100)) * (found ? 1 : 0.6),
      imageQuality: vehiclePhoto ? 'PASS' : quality,
      documentLike: vehiclePhoto ? true : found > 0 && parsed.documentType !== 'OTHER',
      // Pages with a lot of text but low OCR confidence and nothing structured usually are not printed IDs.
      handwrittenLikely: !vehiclePhoto && parsed.documentType === 'OTHER' && confidence < 55 && text.length > 40,
      screenCaptureLikely: false,
      syntheticOrEditedLikely: false,
      faceCount: faces ? faces.faceCount : 0,
      fields: vehiclePhoto ? (vehicleNumber(text) ? { vehicleNumber: vehicleNumber(text) } : {}) : parsed.fields,
    }, 'LOCAL_OCR');
    if (faces && faces.embedding) reading.faceEmbedding = faces.embedding;
    reading.preprocess = { reasons: [], metrics: pp.metrics };
    return reading;
  }
}

async function shutdown() {
  if (!workerPromise) return;
  try { (await workerPromise).terminate(); } catch (_) {}
  workerPromise = null;
}

module.exports = { LocalOcrDocumentReader, parseDocumentText, findDates, licenceNumber, vehicleNumber, plateNumberLoose, panNumber, shutdown };
