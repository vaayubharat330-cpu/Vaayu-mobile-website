// Sign-in accepts a mobile number or the email on the account; sign-up still needs both.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const os = require('node:os');
const fs = require('node:fs');
process.env.VAAYU_DATA_FILE = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'vaayu-login-email-')), 'store.json');
process.env.OTP_HASH_SECRET = 'unit-test-otp-pepper-that-is-at-least-32-chars!';
const { createAuthRoutes } = require('../../src/http/authRoutes');

function harness(users) {
  const sent = [];
  const db = { getDb: () => ({ users }), getUserByPhone: () => null };
  const otpChallenges = { send: async (args) => { sent.push(args); return { challengeId: 'c1', channel: 'EMAIL', maskedPhone: '******1234', maskedEmail: 'a***@x.com', expiresAt: 'x', resendAfterSeconds: 30 }; } };
  class OtpError extends Error {}
  const handle = createAuthRoutes({ db, otpChallenges, OtpError, authService: {}, logger: { error() {} }, parseJsonBody: (r, b) => JSON.parse(b), enforceAuthRateLimit: async () => true });
  async function post(body) {
    const { EventEmitter } = require('node:events');
    const req = new EventEmitter(); req.method = 'POST'; req.socket = { remoteAddress: '1.1.1.1' };
    const out = { status: 0, body: '' };
    const res = { writeHead: (s) => { out.status = s; }, end: (b) => { out.body = b; out.done(); } };
    const finished = new Promise((resolve) => { out.done = resolve; });
    await handle(req, res, { pathname: '/api/auth/send-otp', parsedUrl: {} });
    req.emit('data', JSON.stringify(body)); req.emit('end');
    await finished;
    return { status: out.status, json: JSON.parse(out.body) };
  }
  return { post, sent };
}

test('sign in with the account email finds the mobile number', async () => {
  const h = harness([{ id: 'u1', phone: '+919876512345', email: 'Ravi@Example.com', role: 'CUSTOMER' }]);
  const r = await h.post({ identifier: 'ravi@example.com', isSignUp: false, appType: 'CUSTOMER' });
  assert.equal(r.status, 200);
  assert.equal(h.sent[0].phone, '9876512345');
});

test('sign in with the mobile number still works', async () => {
  const h = harness([]);
  const r = await h.post({ phone: '98765 12345', isSignUp: false });
  assert.equal(r.status, 200);
  assert.equal(h.sent[0].phone, '9876512345');
});

test('an email nobody uses is a clear error, not a code', async () => {
  const h = harness([{ id: 'u1', phone: '9876512345', email: 'a@b.com' }]);
  const r = await h.post({ identifier: 'nobody@b.com', isSignUp: false });
  assert.equal(r.status, 404);
  assert.equal(h.sent.length, 0);
});

test('sign up still requires a mobile number', async () => {
  const h = harness([]);
  const r = await h.post({ identifier: 'new@b.com', isSignUp: true, name: 'New Person', email: 'new@b.com' });
  assert.equal(r.status, 400);
});

test('an email shared by a customer and a driver picks the account for the app signing in', async () => {
  const users = [
    { id: 'c1', phone: '+91 9876500002', email: 'shared@example.com', role: 'CUSTOMER' },
    { id: 'd1', phone: '+91 9876500004', email: 'shared@example.com', role: 'DRIVER' },
  ];
  const driver = harness(users);
  await driver.post({ identifier: 'shared@example.com', isSignUp: false, appType: 'DRIVER' });
  assert.equal(driver.sent[0].phone, '9876500004');
  const customer = harness(users);
  await customer.post({ identifier: 'shared@example.com', isSignUp: false, appType: 'CUSTOMER' });
  assert.equal(customer.sent[0].phone, '9876500002');
});
