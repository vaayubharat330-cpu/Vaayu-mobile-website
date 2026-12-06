'use strict';

/**
 * Keeps each driver's face templates (lists of numbers made from a photo, never the photo)
 * so a selfie can be compared with the ID photo that arrives before or after it.
 * Biometric data: private files, owner-only permissions, never part of any API answer.
 * Deleted with the driver's data (forget).
 */

const fs = require('fs');
const path = require('path');

class FaceTemplates {
  constructor({ dir } = {}) {
    this.dir = dir || path.resolve(__dirname, '..', '..', 'private_uploads', 'face_templates');
  }

  _file(driverId) {
    const safe = String(driverId || '').replace(/[^A-Za-z0-9_-]/g, '');
    if (!safe) throw new Error('A driver id is required.');
    return path.join(this.dir, `${safe}.json`);
  }

  forDriver(driverId) {
    try { return JSON.parse(fs.readFileSync(this._file(driverId), 'utf8')); } catch (_) { return {}; }
  }

  save(driverId, source, embedding) {
    if (!Array.isArray(embedding) || !embedding.length) return false;
    fs.mkdirSync(this.dir, { recursive: true });
    const all = this.forDriver(driverId);
    all[String(source)] = embedding.map(n => Math.round(n * 1e5) / 1e5);
    fs.writeFileSync(this._file(driverId), JSON.stringify(all), { mode: 0o600 });
    return true;
  }

  forget(driverId) {
    try { fs.unlinkSync(this._file(driverId)); return true; } catch (_) { return false; }
  }
}

module.exports = { FaceTemplates, faceTemplates: new FaceTemplates() };
