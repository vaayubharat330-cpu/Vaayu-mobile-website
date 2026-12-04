// MSG91 SMS delivery against a local stand-in for MSG91: sign-in codes through the OTP API, the receiver's delivery
// PIN through the flow API, and failures reported without leaking the auth key or the code.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs');

const backend = path.join(__dirname, '..', '..');
const dataFile = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'vaayu-msg91-')), 'store.json');
process.env.VAAYU_DATA_FILE = dataFile;
process.env.OTP_HASH_SECRET = 'unit-test-otp-pepper-that-is-at-least-32-chars!';
process.env.MSG91_AUTH_KEY = 'test-authkey-123';
process.env.MSG91_OTP_TEMPLATE_ID = 'tmpl_otp_1';
process.env.MSG91_DELIVERY_TEMPLATE_ID = 'tmpl_pin_1';

const calls = [];
let reply = { status: 200, body: { type: 'success', request_id: 'req_abc' } };
let server;
before(async () => {
  server = http.createServer((req, res) => {
    let body = '';
    req.on('data', c => { body += c; });
    req.on('end', () => {
      calls.push({ method: req.method, url: new URL(req.url, 'http://x'), authkey: req.headers.authkey, body: body ? JSON.parse(body) : null });
      res.writeHead(reply.status, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(reply.body));
    });
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  process.env.MSG91_BASE_URL = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());

const msg91 = require(path.join(backend, 'src', 'services', 'msg91Client'));

test('sign-in code goes through the OTP API with the template, number and our code', async () => {
  calls.length = 0;
  reply = { status: 200, body: { type: 'success', request_id: 'req_abc' } };
  const result = await msg91.sendOtp('+91 98765 43210', '482916', { length: 6, expiryMinutes: 5 });
  assert.equal(result.requestId, 'req_abc');
  const call = calls[0];
  assert.equal(call.method, 'POST');
  assert.equal(call.url.pathname, '/api/v5/otp');
  assert.equal(call.authkey, 'test-authkey-123');
  assert.equal(call.url.searchParams.get('template_id'), 'tmpl_otp_1');
  assert.equal(call.url.searchParams.get('mobile'), '919876543210');
  assert.equal(call.url.searchParams.get('otp'), '482916');
  assert.equal(call.url.searchParams.get('otp_length'), '6');
  assert.equal(call.url.searchParams.get('otp_expiry'), '5');
});

test('delivery PIN goes through the flow API with otp and order variables', async () => {
  calls.length = 0;
  reply = { status: 200, body: { type: 'success', message: 'flow_req_9' } };
  await msg91.sendDeliveryPin('9876543210', '4821', 'TRIP_1234567890ABC');
  const call = calls[0];
  assert.equal(call.url.pathname, '/api/v5/flow');
  assert.deepEqual(call.body, { template_id: 'tmpl_pin_1', short_url: '0', recipients: [{ mobiles: '919876543210', otp: '4821', order: '234567890ABC' }] });
});

test('a refusal is reported with MSG91\'s reason, never the key or code', async () => {
  reply = { status: 200, body: { type: 'error', message: 'Template not approved' } };
  await assert.rejects(msg91.sendOtp('9876543210', '111222', { length: 6, expiryMinutes: 5 }), (error) => {
    assert.match(error.message, /Template not approved/);
    assert.doesNotMatch(error.message, /test-authkey-123|111222/);
    return true;
  });
  reply = { status: 401, body: {} };
  await assert.rejects(msg91.sendOtp('9876543210', '111222', { length: 6, expiryMinutes: 5 }), /HTTP 401/);
  await assert.rejects(msg91.sendOtp('12345', '111222', { length: 6, expiryMinutes: 5 }), /10-digit/);
});

test('production refuses a non-HTTPS MSG91 address', async () => {
  const saved = process.env.NODE_ENV;
  process.env.NODE_ENV = 'production';
  try {
    await assert.rejects(msg91.sendOtp('9876543210', '111222', { length: 6, expiryMinutes: 5 }), /HTTPS/);
  } finally { process.env.NODE_ENV = saved; }
});

test('sign-in OTP challenges use MSG91 when it is configured, and verify the code we sent', async () => {
  calls.length = 0;
  reply = { status: 200, body: { type: 'success', request_id: 'req_live' } };
  const { otpChallenges } = require(path.join(backend, 'src', 'services', 'otpChallengeService'));
  assert.equal(otpChallenges.mode(), 'MSG91');
  const sent = await otpChallenges.send({ phone: '9876500001', appType: 'CUSTOMER' });
  assert.ok(sent.challengeId);
  assert.equal(sent.code, undefined, 'the code is never returned');
  const code = calls[0].url.searchParams.get('otp');
  assert.match(code, /^\d{6}$/);
  const list = otpChallenges.listForOperator();
  assert.ok(!JSON.stringify(list).includes(code), 'the code is not readable from the console in MSG91 mode');
  const verified = otpChallenges.verify({ phone: '9876500001', code });
  assert.ok(verified);

  // A provider failure fails the send and kills the challenge.
  reply = { status: 200, body: { type: 'error', message: 'Insufficient balance' } };
  await assert.rejects(otpChallenges.send({ phone: '9876500002', appType: 'CUSTOMER' }), (error) => error.code === 'OTP_DELIVERY_FAILED' && /Insufficient balance/.test(error.message));
});
