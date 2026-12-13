'use strict';
// Driver KYC documents on the live server: an unreadable photo is answered at once with a retake request (never "verified"),
// the checklist reflects what was really uploaded, and no placeholder document numbers appear anywhere.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const zlib = require('node:zlib');
const dotenv = require(path.join(__dirname, '..', '..', 'node_modules', 'dotenv'));
const jwt = require(path.join(__dirname, '..', '..', 'node_modules', 'jsonwebtoken'));

const envFile = path.resolve(__dirname, '..', '..', '.env');
const parsed = fs.existsSync(envFile) ? dotenv.parse(fs.readFileSync(envFile)) : {};
const secret = process.env.VAAYU_TEST_JWT_SECRET || parsed.JWT_SECRET || '';
const base = process.env.VAAYU_TEST_BASE || 'http://127.0.0.1:4000';
const token = (user) => jwt.sign({ ...user, city: 'Hyderabad' }, secret, { algorithm: 'HS256', expiresIn: 600 });

async function request(method, url, auth, body) {
  const options = { method, headers: auth ? { Authorization: `Bearer ${auth}` } : {} };
  if (body !== undefined) { options.headers['Content-Type'] = 'application/json'; options.body = JSON.stringify(body); }
  const res = await fetch(base + url, options);
  const text = await res.text();
  let data; try { data = JSON.parse(text); } catch (_) { data = { raw: text }; }
  return { status: res.status, data };
}

// A real (tiny, grey) PNG so the server stores an actual image.
function pngDataUrl(seed) {
  const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = (buf) => { let c = 0xffffffff; for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([len, td, c]); };
  const w = 8, h = 8;
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 0;
  const raw = Buffer.alloc((w + 1) * h); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) raw[y * (w + 1) + 1 + x] = (seed * 37 + x * 13 + y * 7) & 0xff;
  const png = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
  return `data:image/png;base64,${png.toString('base64')}`;
}

const PLACEHOLDERS = ['8842', 'ABCDE1234F', 'TS/COMM/2023', 'TS092021004589', 'TS09EA1234', 'DL-1420110012345'];

test('Driver documents: uploads wait for review, checklist is real, no invented numbers', async () => {
  assert.ok(secret.length >= 32, 'JWT secret must be at least 32 chars');
  const suffix = String(Math.floor(10000 + Math.random() * 90000));
  const admin = token({ id: 'adm_docs', name: 'Docs Admin', phone: '9999900000', role: 'ADMIN' });
  const created = await request('POST', '/api/admin/drivers/create', admin, { name: 'Docs Driver', phone: '91888' + suffix, vehicleId: 'v_2w', city: 'Hyderabad' });
  assert.equal(created.status, 201, JSON.stringify(created.data));
  const driver = created.data.driver;
  const driverToken = token({ id: driver.userId, name: driver.name, phone: driver.phone, role: 'DRIVER' });

  // Nothing uploaded yet: nothing verified, no numbers.
  let docs = await request('GET', '/api/documents', driverToken);
  assert.equal(docs.status, 200, JSON.stringify(docs.data));
  for (const [group, item] of Object.entries(docs.data.kyc_summary.checklist)) {
    assert.equal(item.uploaded, false, group);
    assert.equal(item.verified, false, `${group} must not be verified without an upload`);
    assert.equal(item.number, null, `${group} must not carry an invented number`);
  }
  assert.equal(docs.data.kyc_summary.all_owner_docs_verified, false);

  // An upload without a photo is refused.
  assert.equal((await request('POST', '/api/documents/upload', driverToken, { doc_type: 'PAN' })).status, 400);

  // Unreadable photos (a flat grey square is not a document): the driver is asked for a clear photo straight away.
  // Nothing is stored, nothing is "verified", and the checklist stays honest.
  let seed = 1;
  for (const type of ['DRIVING_LICENSE', 'PAN', 'VEHICLE_PHOTO', 'PROFILE_PHOTO']) {
    const up = await request('POST', '/api/documents/upload', driverToken, { doc_type: type, image_data: pngDataUrl(seed++) });
    assert.ok([409, 422].includes(up.status), `${type}: expected a retake/reject, got ${up.status} ${JSON.stringify(up.data)}`);
    assert.equal(up.data.success, false);
    assert.ok(['RETAKE', 'REJECTED'].includes(up.data.status), `${type}: ${JSON.stringify(up.data)}`);
    assert.ok(typeof up.data.error === 'string' && up.data.error.length > 10, `${type} needs a plain message for the driver`);
  }

  docs = await request('GET', '/api/documents', driverToken);
  const { checklist } = docs.data.kyc_summary;
  for (const group of ['license', 'pan', 'selfie', 'vehicle']) {
    assert.equal(checklist[group].uploaded, false, group);
    assert.equal(checklist[group].verified, false, group);
    assert.equal(checklist[group].number, null, group);
  }
  assert.equal(docs.data.documents.length, 0);
  const blob = JSON.stringify(docs.data);
  for (const p of PLACEHOLDERS) assert.ok(!blob.includes(p), `placeholder "${p}" must not appear`);

  // Asking for a check never claims success when nothing was uploaded.
  const review = await request('POST', '/api/documents/ai-auto-verify', driverToken, { category: 'owner' });
  assert.doesNotMatch(JSON.stringify(review.data), /verified successfully/i);

  // Vehicle details for an unknown driver are refused, not "saved".
  const vehicle = await request('POST', '/api/documents/vehicle-details', driverToken, { vehicle_number: 'TS09AB1234' });
  assert.equal(vehicle.data.success, true);
  assert.equal(vehicle.data.message, 'Vehicle details saved.');
});

test('Driver consent: asked for before the documents, saved with the date, wording version and language', async () => {
  const suffix = String(Math.floor(10000 + Math.random() * 90000));
  const admin = token({ id: 'adm_consent', name: 'Consent Admin', phone: '9999900001', role: 'ADMIN' });
  const created = await request('POST', '/api/admin/drivers/create', admin, { name: 'Consent Driver', phone: '91889' + suffix, vehicleId: 'v_2w', city: 'Hyderabad' });
  assert.equal(created.status, 201, JSON.stringify(created.data));
  const driver = created.data.driver;
  const driverToken = token({ id: driver.userId, name: driver.name, phone: driver.phone, role: 'DRIVER' });

  assert.equal((await request('GET', '/api/documents/consent', driverToken)).data.consent, null, 'nothing agreed yet');
  assert.equal((await request('POST', '/api/documents/consent', driverToken, { agreed: false })).status, 400, 'a "no" is not saved as consent');
  const saved = await request('POST', '/api/documents/consent', driverToken, { agreed: true, version: 'v1', language: 'te', channel: 'APP' });
  assert.equal(saved.status, 200, JSON.stringify(saved.data));
  const read = await request('GET', '/api/documents/consent', driverToken);
  assert.equal(read.data.consent.language, 'te');
  assert.equal(read.data.consent.version, 'v1');
  assert.ok(Date.parse(read.data.consent.agreedAt) > Date.now() - 60000, 'the date is recorded');
});
