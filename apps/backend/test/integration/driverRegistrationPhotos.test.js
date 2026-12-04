'use strict';
// Driver sign-up with real photos: each photo is uploaded on its own after the phone is verified, the
// application needs all four, and only admins can see them.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const dotenv = require(path.join(__dirname, '..', '..', 'node_modules', 'dotenv'));
const jwt = require(path.join(__dirname, '..', '..', 'node_modules', 'jsonwebtoken'));

const envFile = path.resolve(__dirname, '..', '..', '.env');
const parsed = fs.existsSync(envFile) ? dotenv.parse(fs.readFileSync(envFile)) : {};
const secret = process.env.VAAYU_TEST_JWT_SECRET || parsed.JWT_SECRET || '';
const base = process.env.VAAYU_TEST_BASE || 'http://127.0.0.1:4000';
const token = user => jwt.sign({ ...user, city: 'Hyderabad' }, secret, { algorithm: 'HS256', expiresIn: 600 });

async function request(method, url, auth, body) {
  const options = { method, headers: auth ? { Authorization: `Bearer ${auth}` } : {} };
  if (body !== undefined) { options.headers['Content-Type'] = 'application/json'; options.body = JSON.stringify(body); }
  const res = await fetch(base + url, options);
  const type = res.headers.get('content-type') || '';
  if (!type.includes('json')) return { status: res.status, type, bytes: Buffer.from(await res.arrayBuffer()) };
  return { status: res.status, data: await res.json() };
}

const admin = token({ id: 'adm_regphotos', name: 'Photo Admin', phone: '9999966666', role: 'ADMIN' });
// A real 1x1 JPEG.
const JPEG = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=';

test('driver sign-up sends four private photos that admins can review', async () => {
  const suffix = String(Math.floor(10000 + Math.random() * 90000));
  const phone = '97555' + suffix;
  const vehicleId = (await request('GET', '/api/vehicles')).data.vehicles[0].id;
  const sent = await request('POST', '/api/auth/send-otp', null, { phone, appType: 'DRIVER' });
  const code = (await request('GET', '/api/admin/otp/requests', admin)).data.requests.find(q => q.id === sent.data.challengeId).code;
  const verified = await request('POST', '/api/driver/register/verify-phone', null, { phone, otp: code });
  assert.equal(verified.status, 200, JSON.stringify(verified.data));
  const verificationId = verified.data.verificationId;

  const details = { name: 'Ravi Kumar', phone, vehicleId, vehicleNumber: `TS09EA${suffix.slice(0, 4)}`, licenseNumber: `TS0920${suffix}`, city: 'Hyderabad', verificationId };
  const upload = (docKey, extra = {}) => request('POST', '/api/driver/register/document', null, { phone, verificationId, docKey, image: JPEG, ...extra });

  // Refusals: unverified, unknown document, not an image, too big.
  assert.equal((await upload('rc_front', { verificationId: 'otp_nope' })).status, 401);
  assert.equal((await upload('passport')).status, 400);
  assert.equal((await upload('rc_front', { image: 'captured:live_rc_front' })).status, 400);
  const big = 'data:image/jpeg;base64,' + Buffer.alloc(720 * 1024, 7).toString('base64');
  assert.equal((await upload('rc_front', { image: big })).status, 413);

  assert.equal((await upload('license_front')).status, 201);
  const missing = await request('POST', '/api/driver/register', null, details);
  assert.equal(missing.status, 400);
  assert.match(missing.data.error, /RC \(front\).*Vehicle photo.*Selfie|Vehicle photo|RC/);
  for (const key of ['rc_front', 'vehicle_photo', 'driver_selfie']) assert.equal((await upload(key)).status, 201);
  assert.equal((await upload('rc_front')).status, 201, 'a retake replaces the earlier photo');

  const filed = await request('POST', '/api/driver/register', null, { ...details, capturedDocuments: { rc_front: 'captured:live_rc_front' } });
  assert.equal(filed.status, 201, JSON.stringify(filed.data));
  const appId = filed.data.application.id;

  const list = await request('GET', '/api/admin/driver-applications?status=PENDING', admin);
  const application = list.data.applications.find(a => a.id === appId);
  assert.deepEqual(Object.keys(application.capturedDocuments).sort(), ['driver_selfie', 'license_front', 'rc_front', 'vehicle_photo']);
  assert.equal(typeof application.capturedDocuments.rc_front, 'object', 'client-sent placeholders are ignored');

  const photo = await request('GET', `/api/admin/driver-applications/${appId}/documents/license_front`, admin);
  assert.equal(photo.status, 200);
  assert.equal(photo.type, 'image/jpeg');
  assert.equal(photo.bytes.toString('base64'), JPEG.split(',')[1].replace(/=+$/, '') ? Buffer.from(JPEG.split(',')[1], 'base64').toString('base64') : '');
  const driver = token({ id: 'drv_x', role: 'DRIVER', phone });
  assert.equal((await request('GET', `/api/admin/driver-applications/${appId}/documents/license_front`, driver)).status, 403);
  assert.equal((await request('GET', `/api/admin/driver-applications/${appId}/documents/license_front`, null)).status, 401);

  // The verification was used up by the application.
  assert.equal((await upload('rc_front')).status, 401);
});
