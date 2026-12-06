// Sign-in codes by email (testing channel) against a local stand-in SMTP server.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs');

const backend = path.join(__dirname, '..', '..');
process.env.VAAYU_DATA_FILE = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'vaayu-email-otp-')), 'store.json');
process.env.OTP_HASH_SECRET = 'unit-test-otp-pepper-that-is-at-least-32-chars!';
// Hermetic: a developer's .env (production, OTP console) must not change what this test sees.
process.env.NODE_ENV = 'test';
process.env.VAAYU_OTP_CONSOLE = 'false';
process.env.VAAYU_OTP_EMAIL = 'true';
process.env.MSG91_AUTH_KEY = '';
process.env.OTP_DELIVERY_WEBHOOK_URL = '';
process.env.SMTP_USER = 'vaayu.test@gmail.com';
process.env.SMTP_PASS = 'app-password-123';
process.env.SMTP_HOST = '127.0.0.1';

const mails = [];
let rejectAuth = false;
let server;
before(async () => {
  server = net.createServer((socket) => {
    let inData = false; let data = ''; let mail = { rcpt: [] }; let buffer = '';
    socket.write('220 fake smtp\r\n');
    socket.on('data', (chunk) => {
      buffer += chunk.toString();
      let index;
      while ((index = buffer.indexOf('\r\n')) >= 0) {
        const line = buffer.slice(0, index); buffer = buffer.slice(index + 2);
        if (inData) {
          if (line === '.') { inData = false; mail.data = data; mails.push(mail); mail = { rcpt: [] }; data = ''; socket.write('250 queued as abc123\r\n'); }
          else data += `${line}\n`;
          continue;
        }
        const cmd = line.slice(0, 4).toUpperCase();
        if (cmd === 'EHLO') socket.write('250-fake\r\n250 AUTH PLAIN LOGIN\r\n');
        else if (cmd === 'AUTH') {
          if (rejectAuth) { socket.write('535 bad credentials\r\n'); continue; }
          mail.auth = Buffer.from(line.split(' ')[2] || '', 'base64').toString();
          socket.write('235 ok\r\n');
        }
        else if (cmd === 'MAIL') socket.write('250 ok\r\n');
        else if (cmd === 'RCPT') { mail.rcpt.push(line); socket.write('250 ok\r\n'); }
        else if (cmd === 'DATA') { inData = true; socket.write('354 go\r\n'); }
        else if (cmd === 'QUIT') { socket.write('221 bye\r\n'); socket.end(); }
        else socket.write('250 ok\r\n');
      }
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  process.env.SMTP_PORT = String(server.address().port);
});
after(() => server.close());

const db = require(path.join(backend, 'src', 'db', 'database'));
const { otpChallenges } = require(path.join(backend, 'src', 'services', 'otpChallengeService'));
const mailer = require(path.join(backend, 'src', 'services', 'mailer'));

function codeIn(mail) {
  return (mail.data.match(/sign-in code is (\d{6})/) || [])[1];
}

test('email is the channel when SMTP is set and no SMS provider is', () => {
  assert.equal(otpChallenges.mode(), 'EMAIL');
  assert.equal(mailer.maskEmail('suraj@gmail.com'), 's****@gmail.com');
});

test('a number with no account asks for an email, then the code arrives there and verifies', async () => {
  await assert.rejects(otpChallenges.send({ phone: '9876511111', appType: 'CUSTOMER' }), (e) => e.code === 'EMAIL_REQUIRED' && e.status === 400);
  await assert.rejects(otpChallenges.send({ phone: '9876511111', appType: 'CUSTOMER', email: 'not-an-email' }), (e) => e.code === 'INVALID_EMAIL');
  mails.length = 0;
  const sent = await otpChallenges.send({ phone: '9876511111', appType: 'CUSTOMER', email: 'New.User@Example.com' });
  assert.equal(sent.channel, 'EMAIL');
  assert.equal(sent.maskedEmail, 'n*******@example.com');
  assert.equal(sent.code, undefined);
  assert.equal(mails.length, 1);
  assert.match(mails[0].rcpt[0], /new\.user@example\.com/);
  assert.match(mails[0].auth, /vaayu\.test@gmail\.com/);
  const code = codeIn(mails[0]);
  assert.match(code, /^\d{6}$/);
  const row = otpChallenges.listForOperator().find((r) => r.id === sent.challengeId);
  assert.equal(row.code, null, 'admins cannot read emailed codes');
  assert.equal(row.deliveryStatus, 'SENT');
  assert.ok(otpChallenges.verify({ phone: '9876511111', code }));
});

test('an account\'s own email wins over one typed in, and verifying saves the email to accounts without one', async () => {
  const data = db.getDb();
  data.users = data.users || [];
  data.users.push({ id: 'USR_mail_1', phone: '+91 98765 22222', role: 'CUSTOMER', name: 'Owner', email: 'owner@example.com' });
  data.users.push({ id: 'USR_mail_2', phone: '+91 98765 33333', role: 'DRIVER', name: 'No Mail' });
  db.saveDb(data);

  mails.length = 0;
  const sent = await otpChallenges.send({ phone: '9876522222', appType: 'CUSTOMER', email: 'attacker@example.com' });
  assert.equal(sent.maskedEmail, 'o****@example.com');
  assert.match(mails[0].rcpt[0], /owner@example\.com/);
  assert.doesNotMatch(mails[0].rcpt.join(), /attacker/);

  mails.length = 0;
  await otpChallenges.send({ phone: '9876533333', appType: 'DRIVER', email: 'driver@example.com' });
  assert.match(mails[0].data, /VAAYU Partner sign-in code/);
  otpChallenges.verify({ phone: '9876533333', code: codeIn(mails[0]) });
  assert.equal(db.getDb().users.find((u) => u.id === 'USR_mail_2').email, 'driver@example.com');
});

test('a refused Gmail sign-in fails the send with a clear reason and kills the challenge', async () => {
  rejectAuth = true;
  try {
    await assert.rejects(otpChallenges.send({ phone: '9876544444', appType: 'CUSTOMER', email: 'x@example.com' }), (e) => {
      assert.equal(e.code, 'OTP_DELIVERY_FAILED');
      assert.match(e.message, /app password/);
      assert.doesNotMatch(e.message, /app-password-123/);
      return true;
    });
    const row = otpChallenges.listForOperator().find((r) => r.maskedPhone === '******4444');
    assert.equal(row.status, 'INVALIDATED');
  } finally { rejectAuth = false; }
});

test('VAAYU_OTP_EMAIL=false turns email off outside production; production needs it switched on', () => {
  process.env.VAAYU_OTP_EMAIL = 'false';
  assert.equal(otpChallenges.mode(), 'CONSOLE');
  delete process.env.VAAYU_OTP_EMAIL;
  const saved = process.env.NODE_ENV;
  process.env.NODE_ENV = 'production';
  try {
    assert.equal(otpChallenges.mode(), 'NONE');
    process.env.VAAYU_OTP_EMAIL = 'true';
    assert.equal(otpChallenges.mode(), 'EMAIL');
  } finally { process.env.NODE_ENV = saved; delete process.env.VAAYU_OTP_EMAIL; }
});
