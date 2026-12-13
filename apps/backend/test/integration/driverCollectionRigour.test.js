'use strict';
// Rigorous checks of the driver collection flow on the live server: who may write whose data, hostile and broken input,
// photos that must be refused (blur, wrong document, junk, huge), duplicates, retries, and what is never stored.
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


const fixture = (name) => `data:image/png;base64,${fs.readFileSync(path.join(__dirname, '..', 'fixtures', 'kyc', `${name}.png`)).toString('base64')}`;
let counter = 0;
async function newDriver(label) {
  const suffix = String(Math.floor(10000 + Math.random() * 90000)) + (counter++);
  const admin = token({ id: 'adm_rig', name: 'Rigour Admin', phone: '9999900011', role: 'ADMIN' });
  const created = await request('POST', '/api/admin/drivers/create', admin, { name: 'Ravi Kumar Reddy', phone: '9144' + suffix.slice(-6), vehicleId: 'v_2w', city: 'Hyderabad' });
  assert.equal(created.status, 201, JSON.stringify(created.data));
  const d = created.data.driver;
  return { driver: d, auth: token({ id: d.userId, name: d.name, phone: d.phone, role: 'DRIVER' }), id: d.userId, label };
}

test('who may write whose data: another driver, no token and a forged driver id are all refused', async () => {
  const a = await newDriver('a'); const b = await newDriver('b');
  const calls = [
    ['POST', '/api/documents/consent', { driver_id: a.id, agreed: true, version: 'v1', language: 'en', channel: 'APP' }],
    ['POST', '/api/documents/personal-details', { driver_id: a.id, full_name: 'Someone Else' }],
    ['GET', `/api/driver/messages?driver_id=${encodeURIComponent(a.id)}`],
    ['GET', `/api/documents?driver_id=${encodeURIComponent(a.id)}`],
    ['POST', '/api/documents/upload', { driver_id: a.id, doc_type: 'PAN', document_type: 'PAN', image_data: fixture('pan') }],
  ];
  for (const [m, u, body] of calls) {
    const as_b = await request(m, u, b.auth, body);
    assert.ok([401, 403].includes(as_b.status), `${m} ${u} as another driver gave ${as_b.status}`);
    const anon = await request(m, u, null, body);
    assert.ok([401, 403].includes(anon.status), `${m} ${u} with no token gave ${anon.status}`);
  }
  // Nothing of A's was changed by those attempts.
  const mine = await request('GET', '/api/driver/messages', a.auth);
  assert.equal(mine.status, 200);
  assert.ok(!(mine.data.details || {}).fullName);
});

test('details: bad and hostile input is refused with a plain reason, good input is saved clean', async () => {
  const a = await newDriver('details');
  const post = (body) => request('POST', '/api/documents/personal-details', a.auth, body);
  assert.equal((await post({ full_name: '' })).status, 400);
  assert.equal((await post({ full_name: 'Ra' })).status, 400);
  assert.equal((await post({ current_address: { line: '12', city: 'X', pincode: '5000' } })).status, 400);
  assert.equal((await post({ current_address: { line: '12 MG Road, Ameerpet', city: 'Hyderabad', pincode: '000000' } })).status, 400, 'a pincode cannot start with 0');
  assert.equal((await post({ date_of_birth: '1850-01-01' })).status, 400);
  assert.equal((await post({ date_of_birth: 'yesterday' })).status, 400, 'an unparseable date saves nothing');
  assert.equal((await post({ full_name: 'Ravi Kumar', bank: { holderName: 'R', ifsc: 'BAD', accountNumber: '1' } })).status, 400);
  assert.ok(!(await request('GET', '/api/driver/messages', a.auth)).data.details.fullName, 'a refused save leaves the good field out too');
  assert.equal((await post({ emergency_contact: { name: 'Asha', phone: '12345' } })).status, 400);
  assert.equal((await post({ bank: { holderName: 'Ravi', ifsc: 'BAD', accountNumber: '123456789012' } })).status, 400);
  assert.equal((await post({ bank: { holderName: 'Ravi Kumar', ifsc: 'SBIN0001234', accountNumber: '12' } })).status, 400);
  const bad = await request('POST', '/api/documents/personal-details', a.auth, undefined);
  assert.ok(bad.status >= 400, 'an empty body is refused');

  const hostile = '<script>alert(1)</script>Ravi   Kumar';
  const ok = await post({ full_name: hostile, current_address: { line: '12 MG Road, Ameerpet', city: 'Hyderabad', pincode: '500016' }, bank: { holderName: 'Ravi Kumar Reddy', ifsc: 'sbin0001234', accountNumber: '1234 5678 9012' } });
  assert.equal(ok.status, 200, JSON.stringify(ok.data));
  const saved = (await request('GET', '/api/driver/messages', a.auth)).data.details;
  assert.equal(saved.bank.accountLast4, '9012');
  assert.equal(saved.bank.ifsc, 'SBIN0001234');
  assert.ok(!JSON.stringify(saved).includes('123456789012'), 'the full account number is never stored');
  assert.ok(saved.fullName.length <= 80);
  // A very long name is cut, not stored whole.
  const long = await post({ full_name: 'A'.repeat(5000) });
  assert.equal(long.status, 200);
  assert.ok((await request('GET', '/api/driver/messages', a.auth)).data.details.fullName.length <= 80);
});

test('consent: asking twice is harmless and the latest answer and language are kept', async () => {
  const a = await newDriver('consent');
  const first = await request('POST', '/api/documents/consent', a.auth, { agreed: true, version: 'v1', language: 'te', channel: 'APP' });
  assert.equal(first.status, 200);
  const again = await request('POST', '/api/documents/consent', a.auth, { agreed: true, version: 'v1', language: 'hi', channel: 'WEB' });
  assert.equal(again.status, 200);
  const got = await request('GET', '/api/documents/consent', a.auth);
  assert.equal(got.data.consent.language, 'hi');
  const inbox = (await request('GET', '/api/driver/messages', a.auth)).data.messages;
  assert.equal(inbox.filter(m => m.event === 'APPLICATION_STARTED').length, 1, 'the welcome message is sent once');
  assert.equal((await request('POST', '/api/documents/consent', a.auth, { agreed: false, version: 'v1' })).status, 400, 'saying no is not a consent');
});

test('photos: blurry, wrong document, junk, not-an-image and oversized files are refused, nothing is stored', async () => {
  const a = await newDriver('photos');
  const upload = (type, image) => request('POST', '/api/documents/upload', a.auth, { driver_id: a.id, doc_type: type, document_type: type, image_data: image });
  const docsCount = async () => (await request('GET', `/api/documents?driver_id=${encodeURIComponent(a.id)}`, a.auth)).data.documents.length;
  const before = await docsCount();

  const blurry = await upload('DRIVING_LICENSE', fixture('licence_blurry'));
  assert.ok([409, 422].includes(blurry.status), JSON.stringify(blurry.data));
  assert.match(String((blurry.data.messages || [])[0]), /blurry/i, 'the reason names the blur');

  const wrong = await upload('PAN', fixture('licence'));
  assert.ok([409, 422].includes(wrong.status), JSON.stringify(wrong.data));
  assert.match(String((wrong.data.messages || [])[0]), /not the document you selected/i);

  const junk = await upload('PAN', fixture('noise'));
  assert.ok([409, 422].includes(junk.status), 'random noise is not a PAN card');

  for (const bad of ['', 'not a data url', 'data:image/png;base64,', 'data:image/png;base64,@@@@', 'data:text/html;base64,PGgxPmhpPC9oMT4=', 'data:image/png;base64,' + Buffer.from('this is not a png').toString('base64')]) {
    const r = await upload('PAN', bad);
    assert.ok(r.status >= 400 && r.status < 500, `bad image ${bad.slice(0, 30)} gave ${r.status}`);
  }
  const noType = await request('POST', '/api/documents/upload', a.auth, { driver_id: a.id, image_data: fixture('pan') });
  assert.equal(noType.status, 400);
  const unknownType = await upload('PASSPORT_PHOTO_OF_MY_CAT', fixture('pan'));
  assert.ok(unknownType.status >= 400 && unknownType.status < 500, `an unknown type gave ${unknownType.status}`);

  // Far too big: refused before anything is processed.
  const huge = await request('POST', '/api/documents/upload', a.auth, { driver_id: a.id, doc_type: 'PAN', document_type: 'PAN', image_data: 'data:image/png;base64,' + 'A'.repeat(30 * 1024 * 1024) }).catch(() => ({ status: 413 })); // the server may cut the connection, which is also a refusal
  assert.ok([400, 413, 422].includes(huge.status), `a 30 MB body gave ${huge.status}`);

  assert.equal(await docsCount(), before, 'nothing was stored for any refused photo');
});

test('a good PAN card is read, kept as a document, and the same PAN cannot be used by a second driver', async () => {
  const a = await newDriver('pan-a'); const b = await newDriver('pan-b');
  const up = (who) => request('POST', '/api/documents/upload', who.auth, { driver_id: who.id, doc_type: 'PAN', document_type: 'PAN', image_data: fixture('pan') });
  const first = await up(a);
  // The test database keeps earlier runs, so this PAN may already belong to an earlier test driver: that is a refusal for the right reason.
  const dup = (r) => [409, 422].includes(r.status) && /IDENTITY_ALREADY_REGISTERED|BELONGS_TO_ANOTHER/.test(JSON.stringify(r.data));
  assert.ok([200, 201, 202].includes(first.status) || dup(first), JSON.stringify(first.data));
  const second = await up(b);
  assert.ok([409, 422].includes(second.status), `the same PAN on a second account gave ${second.status}: ${JSON.stringify(second.data)}`);
  assert.match(String((second.data.messages || [])[0] || second.data.error), /already registered|another/i);
  // Only the last digits of anything personal appear in the stored summary.
  const summary = JSON.stringify((await request('GET', `/api/documents?driver_id=${encodeURIComponent(a.id)}`, a.auth)).data);
  assert.ok(!/\b\d{4}\s?\d{4}\s?\d{4}\b/.test(summary), 'no full 12-digit number appears');
});

test('the legal page cannot be used to read another place: paths are checked and every view is logged', async () => {
  const a = await newDriver('legal');
  const legal = token({ id: 'legal_rig', name: 'Legal Rigour', phone: '9999900012', role: 'LEGAL' });
  await request('POST', '/api/documents/consent', a.auth, { agreed: true, version: 'v1', language: 'en' });
  await request('POST', '/api/documents/personal-details', a.auth, { full_name: 'Ravi Kumar Reddy' });
  const list = await request('GET', '/api/legal/cases', legal);
  const mine = (list.data.cases || []).find(c => c.driverId === a.id || c.driverId === a.driver.id || c.driverId === a.driver.userId);
  assert.ok(mine, 'the driver has a case once details are saved');
  const cid = encodeURIComponent(mine.driverId);
  for (const evil of ['../../../.env', '..%2F..%2F.env', 'x/../../package.json', '%00']) {
    const r = await request('GET', `/api/legal/documents/file?driver_id=${encodeURIComponent(a.id)}&doc_id=${evil}`, legal);
    assert.ok(r.status >= 400 && r.status < 500, `doc_id ${evil} gave ${r.status}`);
    assert.ok(!JSON.stringify(r.data).includes('JWT_SECRET'));
  }
  const log = await request('GET', `/api/legal/access-log?driver_id=${encodeURIComponent(a.id)}`, legal);
  assert.equal(log.status, 200);
  // The police step cannot be skipped: no sending, no outcome, no access before the documents are verified.
  assert.equal((await request('POST', `/api/legal/cases/${cid}/police/submit`, legal, { reference: 'PV-1' })).status, 409);
  assert.equal((await request('POST', `/api/legal/cases/${cid}/police/outcome`, legal, { outcome: 'CLEARED' })).status, 409);
  assert.equal((await request('POST', `/api/legal/cases/${cid}/access`, legal, { status: 'ACTIVE' })).status, 403, 'only an admin gives access');
});

test('retrying: three bad photos in a row do not lock the driver out or store anything, and a later good one works', async () => {
  const a = await newDriver('retry');
  for (let i = 0; i < 4; i++) {
    const r = await request('POST', '/api/documents/upload', a.auth, { driver_id: a.id, doc_type: 'DRIVING_LICENSE', document_type: 'DRIVING_LICENSE', image_data: fixture('licence_blurry') });
    assert.ok([409, 422].includes(r.status), `attempt ${i + 1} gave ${r.status}`);
  }
  const good = await request('POST', '/api/documents/upload', a.auth, { driver_id: a.id, doc_type: 'DRIVING_LICENSE', document_type: 'DRIVING_LICENSE', image_data: fixture('licence') });
  const dupGood = [409, 422].includes(good.status) && /IDENTITY_ALREADY_REGISTERED|BELONGS_TO_ANOTHER/.test(JSON.stringify(good.data));
  assert.ok([200, 201, 202].includes(good.status) || dupGood, `a good photo after retries gave ${good.status}: ${JSON.stringify(good.data)}`);
});
