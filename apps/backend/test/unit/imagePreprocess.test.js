'use strict';
process.env.NODE_ENV = 'test';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { PNG } = require('pngjs');
const jpeg = require('jpeg-js');
const pre = require('../../src/services/imagePreprocess');
const { LocalOcrDocumentReader, shutdown } = require('../../src/services/kycLocalReader');

test.after(() => shutdown && shutdown());

const fixture = (name) => fs.readFileSync(path.join(__dirname, '..', 'fixtures', 'kyc', `${name}.png`));

function png(w, h, pixel) {
  const p = new PNG({ width: w, height: h });
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const [r, g, b] = pixel(x, y); const i = (y * w + x) * 4; p.data[i] = r; p.data[i + 1] = g; p.data[i + 2] = b; p.data[i + 3] = 255; }
  return PNG.sync.write(p);
}
// Text-like detail: thin dark bars on a light page.
const page = (x, y) => ((Math.floor(y / 6) % 3 === 0 && (x * 7 + y) % 11 < 6) ? [20, 20, 20] : [235, 235, 235]);

test('a crisp printed page passes; blur, darkness, glare, tiny size and a blank frame are each named', () => {
  assert.deepEqual(pre.gate(pre.inspect(png(900, 600, page), 'image/png')), []);
  assert.deepEqual(pre.gate(pre.inspect(png(900, 600, () => [128, 128, 128]), 'image/png')).includes('IMAGE_BLURRY'), true, 'a flat grey frame has no detail');
  assert.ok(pre.gate(pre.inspect(png(900, 600, (x, y) => page(x, y).map(v => Math.round(v * 0.12))), 'image/png')).includes('IMAGE_TOO_DARK'));
  assert.ok(pre.gate(pre.inspect(png(900, 600, (x, y) => (x < 500 ? [255, 255, 255] : page(x, y))), 'image/png')).includes('IMAGE_GLARE'));
  assert.ok(pre.gate(pre.inspect(png(200, 150, page), 'image/png')).includes('IMAGE_TOO_SMALL'));
});

test('the blurry sample licence is refused and the sharp one passes', () => {
  assert.deepEqual(pre.gate(pre.inspect(fixture('licence'), 'image/png')), []);
  assert.deepEqual(pre.gate(pre.inspect(fixture('licence_blurry'), 'image/png')), ['IMAGE_BLURRY']);
});

test('a selfie or vehicle photo is not judged on text sharpness', () => {
  const m = pre.inspect(png(900, 600, () => [120, 110, 100]), 'image/png');
  assert.deepEqual(pre.gate(m, { kind: 'PHOTO' }), []);
});

function withExif(jpegBytes, orientation) {
  // APP1 "Exif" block with one IFD entry: orientation (little endian).
  const tiff = Buffer.alloc(8 + 2 + 12 + 4);
  tiff.write('II', 0, 'ascii'); tiff.writeUInt16LE(42, 2); tiff.writeUInt32LE(8, 4);
  tiff.writeUInt16LE(1, 8); tiff.writeUInt16LE(0x0112, 10); tiff.writeUInt16LE(3, 12); tiff.writeUInt32LE(1, 14); tiff.writeUInt16LE(orientation, 18);
  const body = Buffer.concat([Buffer.from('Exif\0\0', 'binary'), tiff]);
  const seg = Buffer.alloc(4); seg[0] = 0xff; seg[1] = 0xe1; seg.writeUInt16BE(body.length + 2, 2);
  return Buffer.concat([jpegBytes.subarray(0, 2), seg, body, jpegBytes.subarray(2)]);
}

test('a phone photo taken sideways is turned upright using its EXIF orientation', () => {
  const w = 120; const h = 80;
  const raw = { width: w, height: h, data: Buffer.alloc(w * h * 4, 255) };
  const jpg = jpeg.encode(raw, 90).data;
  assert.equal(pre.exifOrientation(jpg), 1);
  const rotated = withExif(jpg, 6);
  assert.equal(pre.exifOrientation(rotated), 6);
  const m = pre.inspect(rotated, 'image/jpeg');
  assert.equal(m.orientationFixed, true);
  assert.deepEqual([m.width, m.height], [80, 120], 'width and height swap for a quarter turn');
});

test('garbage and oversized files fail cleanly, never crash', () => {
  assert.throws(() => pre.inspect(Buffer.from('not an image at all'), 'image/png'));
  assert.equal(pre.inspect(Buffer.from([1, 2, 3]), 'application/pdf'), null);
});

test('enhance gives a straight, grey, contrast-stretched PNG of a size the reader likes', () => {
  const dull = png(700, 400, (x, y) => page(x, y).map(v => 90 + Math.round(v * 0.2))); // low contrast photo
  const out = pre.enhance(dull, 'image/png');
  assert.equal(out.mime, 'image/png');
  assert.ok(out.width >= 1000, 'a small photo is enlarged');
  const back = pre.inspect(out.bytes, 'image/png');
  assert.ok(back.contrast > pre.inspect(dull, 'image/png').contrast, 'contrast is stretched');
});

test('the reader asks for a retake of a blurry document without running OCR, with the reason', async () => {
  let ocrRuns = 0;
  const reader = new LocalOcrDocumentReader({ env: {}, ocr: async () => { ocrRuns++; return { text: '', confidence: 0 }; }, face: null });
  const reading = await reader.read({ bytes: fixture('licence_blurry'), mime: 'image/png', expectedType: 'DRIVING_LICENSE' });
  assert.equal(ocrRuns, 0);
  assert.deepEqual(reading.preprocess.reasons, ['IMAGE_BLURRY']);
  assert.equal(reading.signals.imageQuality, 'RETAKE');
});

test('a clear document is read from the enhanced copy and still parses', async () => {
  let sawPng = false;
  const reader = new LocalOcrDocumentReader({ env: {}, face: null, ocr: async (bytes) => { sawPng = Buffer.from(bytes).subarray(1, 4).toString() === 'PNG'; return { text: 'INCOME TAX DEPARTMENT\nPermanent Account Number\nABCDE1234F\nName: RAVI KUMAR', confidence: 90 }; } });
  const reading = await reader.read({ bytes: fixture('pan'), mime: 'image/png', expectedType: 'PAN' });
  assert.equal(sawPng, true);
  assert.equal(reading.fields.panNumber, 'ABCDE1234F');
  assert.deepEqual(reading.preprocess.reasons, []);
});
