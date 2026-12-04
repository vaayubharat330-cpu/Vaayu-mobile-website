'use strict';
// Support replies: saved on the ticket, and each reply records whether it was emailed to the customer and
// why not when it was not. (Sending itself is covered against a stand-in mail server in unit tests.)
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
  return { status: res.status, data: await res.json().catch(() => ({})) };
}
const admin = token({ id: 'adm_support_mail', name: 'Support Admin', phone: '9999955555', role: 'ADMIN' });

test('a support reply records whether the customer was emailed', async () => {
  const suffix = String(Math.floor(10000 + Math.random() * 90000));
  const phone = '96555' + suffix;
  const sent = await request('POST', '/api/auth/send-otp', null, { phone, isSignUp: true, name: 'Asha' });
  const code = (await request('GET', '/api/admin/otp/requests', admin)).data.requests.find(q => q.id === sent.data.challengeId).code;
  const customer = (await request('POST', '/api/auth/verify-otp', null, { phone, otp: code, isSignUp: true, name: 'Asha', email: 'asha@example.com' })).data.token;
  const created = await request('POST', '/api/support/tickets/create', customer, { subject: 'Parcel late', category: 'Delivery' });
  assert.ok(created.data.ticket, JSON.stringify(created.data));
  const ticketId = created.data.ticket.id;

  const replied = await request('POST', '/api/admin/support/update', admin, { ticketId, reply: 'Your parcel is on the way.', status: 'RESOLVED' });
  assert.equal(replied.status, 200);
  const reply = replied.data.ticket.replies.at(-1);
  assert.equal(reply.reply, 'Your parcel is on the way.');
  assert.equal(reply.emailStatus, 'NOT_SENT');
  assert.match(reply.emailDetail, /Email is not set up|no email address/);
});
