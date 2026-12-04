'use strict';
// Sends one test email with the SMTP settings in apps/backend/.env, to check email is set up.
// Usage: node scripts/send-test-email.js [recipient]   (defaults to SMTP_USER)
// The result is printed and also written to scratch/claude_transfer/test-email-result.txt.
const path = require('path');
const fs = require('fs');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });
const mailer = require('../src/services/mailer');

const resultFile = path.join(__dirname, '..', '..', '..', 'scratch', 'claude_transfer', 'test-email-result.txt');
function report(line) {
  console.log(line);
  try {
    fs.mkdirSync(path.dirname(resultFile), { recursive: true });
    fs.writeFileSync(resultFile, `${new Date().toISOString()} ${line}\n`);
  } catch (_) {}
}

(async () => {
  if (!mailer.configured()) return report('NOT SET UP: SMTP_USER and SMTP_PASS must both be filled in apps\\backend\\.env.');
  const to = process.argv[2] || process.env.SMTP_USER;
  try {
    await mailer.sendMail({
      to,
      category: 'TRANSACTIONAL',
      subject: 'VAAYU test email',
      text: 'This is a test email from VAAYU. If you can read it, email sending is set up correctly.',
    });
    report(`SENT to ${mailer.maskEmail(to)}`);
  } catch (error) {
    report(`FAILED: ${error.message}`);
    process.exitCode = 1;
  }
})();
