// Outgoing email over SMTP. Testing uses a Gmail account with an app password; any SMTP service
// (Resend, Amazon SES, Zoho, ...) works later by changing the settings below, with no code change.
//
// Settings:
//   SMTP_USER   the sending account, e.g. vaayu.app@gmail.com
//   SMTP_PASS   its app password (Google Account > Security > App passwords). Never the real password.
//   SMTP_HOST   default smtp.gmail.com
//   SMTP_PORT   default 465 (TLS). 587 uses STARTTLS.
//   MAIL_FROM   default "VAAYU <SMTP_USER>"
//   MAIL_FROM_<CATEGORY>  optional sender per category, e.g. MAIL_FROM_SUPPORT, MAIL_FROM_PROMOTIONS
//
// Categories keep different kinds of mail apart so each can later get its own sender or provider:
// OTP, TRANSACTIONAL (receipts, order updates), SUPPORT (customer care replies), PROMOTIONS.
const nodemailer = require('nodemailer');

const CATEGORIES = new Set(['OTP', 'TRANSACTIONAL', 'SUPPORT', 'PROMOTIONS']);
const EMAIL_PATTERN = /^[^\s@<>()",;:]+@[^\s@<>()",;:]+\.[^\s@<>()",;:]{2,}$/;

class MailError extends Error {
  constructor(message) {
    super(message);
    this.name = 'MailError';
  }
}

function configured() {
  return Boolean(process.env.SMTP_USER && process.env.SMTP_PASS);
}

function isValidEmail(value) {
  const text = String(value || '').trim();
  return text.length <= 254 && EMAIL_PATTERN.test(text);
}

function normalizeEmail(value) {
  return String(value || '').trim().toLowerCase();
}

// s****@gmail.com
function maskEmail(value) {
  const [local, domain] = normalizeEmail(value).split('@');
  if (!local || !domain) return '';
  return `${local[0]}${'*'.repeat(Math.max(3, local.length - 1))}@${domain}`;
}

let transport = null;
let transportKey = '';
function getTransport() {
  const host = process.env.SMTP_HOST || 'smtp.gmail.com';
  const port = Number(process.env.SMTP_PORT || 465);
  const key = `${host}|${port}|${process.env.SMTP_USER}`;
  if (!transport || key !== transportKey) {
    transport = nodemailer.createTransport({
      host,
      port,
      secure: port === 465,
      requireTLS: port !== 465 && process.env.NODE_ENV === 'production',
      auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
      connectionTimeout: 10000,
      greetingTimeout: 10000,
      socketTimeout: 15000,
    });
    transportKey = key;
  }
  return transport;
}

function senderFor(category) {
  return process.env[`MAIL_FROM_${category}`] || process.env.MAIL_FROM || `VAAYU <${process.env.SMTP_USER}>`;
}

// Sends one email. Resolves with { messageId }. Errors never include the password.
async function sendMail({ to, subject, text, html, category = 'TRANSACTIONAL' }) {
  if (!configured()) throw new MailError('Email is not set up on this server.');
  const kind = CATEGORIES.has(category) ? category : 'TRANSACTIONAL';
  if (!isValidEmail(to)) throw new MailError('A valid email address is required.');
  try {
    const info = await getTransport().sendMail({
      from: senderFor(kind),
      to: normalizeEmail(to),
      subject: String(subject || '').slice(0, 200),
      text,
      ...(html ? { html } : {}),
      headers: { 'X-Vaayu-Category': kind },
    });
    return { messageId: info.messageId || null };
  } catch (error) {
    const reason = error && error.responseCode === 535
      ? 'The email account rejected the sign-in. Check SMTP_USER and the app password.'
      : `Email could not be sent (${(error && (error.code || error.responseCode)) || 'unknown error'}).`;
    throw new MailError(reason);
  }
}

module.exports = { MailError, configured, isValidEmail, normalizeEmail, maskEmail, sendMail, CATEGORIES };
