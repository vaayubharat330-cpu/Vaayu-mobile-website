'use strict';

/**
 * In-house face checks for KYC. Runs inside the VAAYU server: no API key, no network.
 * The face models ship in node_modules (@vladmandic/human-models) and are served to the
 * engine from a tiny HTTP listener bound to 127.0.0.1 only.
 *
 *   analyze(bytes, mime) -> { faceCount, embedding, live, real, score } | null
 *   similarity(a, b)     -> 0..1 (cosine of the two face embeddings)
 *   judge(similarity)    -> 'MATCH' | 'MISMATCH' | 'UNSURE'
 *
 * Face data is biometric. Templates (the number lists, never the photo) are kept by
 * kycFaceTemplates in private storage and are never sent to the apps.
 */

const path = require('path');
const fs = require('fs');
const http = require('http');

// Starting thresholds from the face model's own guidance. They MUST be checked against real
// selfies and ID photos before launch (see the face calibration note in the KYC doc).
const THRESHOLDS = { match: Number(process.env.VAAYU_KYC_FACE_MATCH || 0.6), mismatch: Number(process.env.VAAYU_KYC_FACE_MISMATCH || 0.4) };

let enginePromise = null;
let queue = Promise.resolve();

function judge(similarity, thresholds = THRESHOLDS) {
  if (!Number.isFinite(similarity)) return 'UNSURE';
  if (similarity >= thresholds.match) return 'MATCH';
  if (similarity <= thresholds.mismatch) return 'MISMATCH';
  return 'UNSURE';
}

function cosine(a, b) {
  if (!Array.isArray(a) && !ArrayBuffer.isView(a)) return NaN;
  if (!Array.isArray(b) && !ArrayBuffer.isView(b)) return NaN;
  if (a.length !== b.length || !a.length) return NaN;
  let dot = 0, na = 0, nb = 0;
  for (let i = 0; i < a.length; i++) { dot += a[i] * b[i]; na += a[i] * a[i]; nb += b[i] * b[i]; }
  if (!na || !nb) return NaN;
  return dot / Math.sqrt(na * nb);
}

function decode(bytes, mime) {
  const type = String(mime || '').toLowerCase();
  if (/png/.test(type)) {
    const { PNG } = require('pngjs');
    const p = PNG.sync.read(Buffer.from(bytes));
    return { width: p.width, height: p.height, rgba: p.data };
  }
  if (/jpe?g/.test(type)) {
    const jpeg = require('jpeg-js');
    const j = jpeg.decode(Buffer.from(bytes), { useTArray: true, maxMemoryUsageInMB: 256 });
    return { width: j.width, height: j.height, rgba: j.data };
  }
  return null; // WebP and others: not read yet
}

async function startEngine() {
  require('@tensorflow/tfjs-backend-wasm');
  const dist = path.dirname(require.resolve('@vladmandic/human'));
  const { Human } = require(path.join(dist, 'human.node-wasm.js'));
  const modelDir = path.join(path.dirname(require.resolve('@vladmandic/human-models/package.json')), 'models');
  const server = http.createServer((req, res) => {
    const name = path.basename(String(req.url || '').split('?')[0]);
    try { res.end(fs.readFileSync(path.join(modelDir, name))); } catch (_) { res.statusCode = 404; res.end(); }
  });
  server.unref();
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const human = new Human({
    backend: 'wasm',
    wasmPath: path.join(path.dirname(require.resolve('@tensorflow/tfjs-backend-wasm/package.json')), 'dist') + path.sep,
    modelBasePath: `http://127.0.0.1:${server.address().port}/`,
    face: { enabled: true, detector: { maxDetected: 5, rotation: false }, mesh: { enabled: true }, iris: { enabled: false }, description: { enabled: true }, antispoof: { enabled: true }, liveness: { enabled: true }, emotion: { enabled: false } },
    body: { enabled: false }, hand: { enabled: false }, object: { enabled: false }, gesture: { enabled: false },
  });
  await human.load();
  await human.tf.ready();
  return human;
}

function engine() {
  if (!enginePromise) enginePromise = startEngine().catch(error => { enginePromise = null; throw error; });
  return enginePromise;
}

async function analyze(bytes, mime) {
  const image = decode(bytes, mime);
  if (!image) return null;
  const run = queue.then(async () => {
    const human = await engine();
    const rgb = new Uint8Array(image.width * image.height * 3);
    for (let i = 0, j = 0; i < image.rgba.length; i += 4) { rgb[j++] = image.rgba[i]; rgb[j++] = image.rgba[i + 1]; rgb[j++] = image.rgba[i + 2]; }
    const tensor = human.tf.tensor3d(rgb, [image.height, image.width, 3], 'int32');
    try {
      const result = await human.detect(tensor);
      // The most prominent face is the one that counts: the biggest box.
      const faces = (result.face || []).filter(f => (f.faceScore || f.score || 0) >= 0.5);
      faces.sort((a, b) => ((b.box && b.box[2] * b.box[3]) || 0) - ((a.box && a.box[2] * a.box[3]) || 0));
      const main = faces[0] || null;
      return {
        faceCount: faces.length,
        embedding: main && main.embedding ? Array.from(main.embedding) : null,
        live: main ? main.live : null,
        real: main ? main.real : null,
        score: main ? (main.faceScore || main.score || null) : null,
      };
    } finally { tensor.dispose(); }
  });
  queue = run.catch(() => {});
  return run;
}

function similarity(a, b) {
  const c = cosine(a, b);
  return Number.isFinite(c) ? Math.max(0, Math.min(1, c)) : NaN;
}

module.exports = { analyze, similarity, judge, cosine, THRESHOLDS };
