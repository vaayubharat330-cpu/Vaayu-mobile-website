'use strict';
// Encryption at rest for stored driver document photos.
// With VAAYU_DOC_KEY set (any long secret; keep it in .env, never in git) every new photo is sealed with AES-256-GCM.
// Files written before the key was set stay readable: open() passes plain files through unchanged.
const crypto = require('crypto');

const MAGIC = Buffer.from('VDOC1');

function keyFrom(env = process.env) {
  const secret = String(env.VAAYU_DOC_KEY || '');
  if (secret.length < 16) return null;
  return crypto.createHash('sha256').update(secret).digest();
}

function enabled(env = process.env) { return !!keyFrom(env); }

function seal(bytes, env = process.env) {
  const key = keyFrom(env);
  if (!key) return bytes;
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const body = Buffer.concat([cipher.update(bytes), cipher.final()]);
  return Buffer.concat([MAGIC, iv, cipher.getAuthTag(), body]);
}

function isSealed(buf) { return Buffer.isBuffer(buf) && buf.length > MAGIC.length + 28 && buf.subarray(0, MAGIC.length).equals(MAGIC); }

// Returns the original bytes, or null when the file is sealed and cannot be opened (no key, wrong key, tampered).
function open(buf, env = process.env) {
  if (!isSealed(buf)) return buf;
  const key = keyFrom(env);
  if (!key) return null;
  try {
    const iv = buf.subarray(MAGIC.length, MAGIC.length + 12);
    const tag = buf.subarray(MAGIC.length + 12, MAGIC.length + 28);
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(buf.subarray(MAGIC.length + 28)), decipher.final()]);
  } catch (_) { return null; }
}

module.exports = { seal, open, isSealed, enabled };
