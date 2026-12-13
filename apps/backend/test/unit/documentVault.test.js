'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const vault = require('../../src/services/documentVault');

const env = { VAAYU_DOC_KEY: 'a-long-test-secret-for-documents' };
const photo = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4, 5, 6, 7, 8]);

test('without a key photos are stored as they are', () => {
  assert.equal(vault.enabled({}), false);
  assert.ok(vault.seal(photo, {}).equals(photo));
  assert.ok(vault.open(photo, {}).equals(photo));
});

test('with a key the stored bytes hide the photo and open back exactly', () => {
  const sealed = vault.seal(photo, env);
  assert.ok(vault.isSealed(sealed));
  assert.ok(!sealed.includes(photo), 'the plain bytes are not inside the sealed file');
  assert.ok(vault.open(sealed, env).equals(photo));
  assert.notEqual(vault.seal(photo, env).toString('hex'), sealed.toString('hex'), 'a fresh random IV each time');
});

test('a sealed file cannot be opened with no key, a wrong key, or after tampering; old plain files still open', () => {
  const sealed = vault.seal(photo, env);
  assert.equal(vault.open(sealed, {}), null);
  assert.equal(vault.open(sealed, { VAAYU_DOC_KEY: 'another-long-secret-value-xx' }), null);
  const bad = Buffer.from(sealed); bad[bad.length - 1] ^= 1;
  assert.equal(vault.open(bad, env), null);
  assert.ok(vault.open(photo, env).equals(photo), 'a file stored before the key existed is still served');
  assert.equal(vault.enabled({ VAAYU_DOC_KEY: 'short' }), false, 'a short key is ignored');
});
