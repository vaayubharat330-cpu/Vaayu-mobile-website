'use strict';
const crypto = require('crypto');

// A driver's referral code: "VP" plus six hex characters worked out from their user id, so nothing needs storing.
function referralCodeFor(userId) {
  return 'VP' + crypto.createHash('sha1').update(String(userId)).digest('hex').slice(0, 6).toUpperCase();
}

// The code a new applicant typed, or null when it is blank or not shaped like a code.
function cleanReferralCode(raw) {
  const code = String(raw || '').trim().toUpperCase();
  return /^VP[0-9A-F]{6}$/.test(code) ? code : null;
}

module.exports = { referralCodeFor, cleanReferralCode };
