'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { referralCodeFor, cleanReferralCode } = require('../../src/services/driverReferral');

test('a referral code is stable per driver and accepted back', () => {
  const code = referralCodeFor('usr_drv_1');
  assert.match(code, /^VP[0-9A-F]{6}$/);
  assert.strictEqual(code, referralCodeFor('usr_drv_1'));
  assert.notStrictEqual(code, referralCodeFor('usr_drv_2'));
  assert.strictEqual(cleanReferralCode(` ${code.toLowerCase()} `), code);
  assert.strictEqual(cleanReferralCode('hello'), null);
  assert.strictEqual(cleanReferralCode(''), null);
});
