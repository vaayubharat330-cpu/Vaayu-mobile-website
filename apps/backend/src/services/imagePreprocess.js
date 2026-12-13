'use strict';

/**
 * Preprocessing for photos of documents, done before anything is read from them:
 *   inspect()  measures the photo (size, sharpness, brightness, glare, how much of the frame the document fills)
 *   gate()     turns the measurements into plain reasons to retake (too small, blurry, dark, glare)
 *   enhance()  straightens a phone photo (EXIF rotation), scales it to a size the reader likes and stretches the
 *              contrast, so a slightly dull photo still reads
 * Pure JavaScript (jpeg-js and pngjs), no native packages. Nothing here decides approval: it only says "retake" early.
 */

const { PNG } = require('pngjs');

const MAX_PIXELS = 40e6; // refuse absurd images before decoding them

function exifOrientation(buf) {
  // JPEG only: find the APP1 Exif block and read the orientation tag (1..8).
  if (buf.length < 12 || buf[0] !== 0xff || buf[1] !== 0xd8) return 1;
  let p = 2;
  while (p + 4 < buf.length) {
    if (buf[p] !== 0xff) break;
    const marker = buf[p + 1];
    const len = buf.readUInt16BE(p + 2);
    if (marker === 0xe1 && buf.toString('ascii', p + 4, p + 8) === 'Exif') {
      const t = p + 10; // start of the TIFF header
      const le = buf.toString('ascii', t, t + 2) === 'II';
      const u16 = (o) => (le ? buf.readUInt16LE(o) : buf.readUInt16BE(o));
      const u32 = (o) => (le ? buf.readUInt32LE(o) : buf.readUInt32BE(o));
      const ifd = t + u32(t + 4);
      if (ifd + 2 > buf.length) return 1;
      const n = u16(ifd);
      for (let i = 0; i < n; i++) {
        const e = ifd + 2 + i * 12;
        if (e + 12 > buf.length) return 1;
        if (u16(e) === 0x0112) { const v = u16(e + 8); return v >= 1 && v <= 8 ? v : 1; }
      }
      return 1;
    }
    if (marker === 0xda) break;
    p += 2 + len;
  }
  return 1;
}

function decode(bytes, mime) {
  const buf = Buffer.from(bytes);
  const type = String(mime || '').toLowerCase();
  if (/png/.test(type)) {
    const p = PNG.sync.read(buf);
    if (p.width * p.height > MAX_PIXELS) throw new Error('IMAGE_TOO_LARGE');
    return { width: p.width, height: p.height, rgba: p.data, orientation: 1 };
  }
  if (/jpe?g/.test(type)) {
    const j = require('jpeg-js').decode(buf, { useTArray: true, maxMemoryUsageInMB: 384, formatAsRGBA: true });
    if (j.width * j.height > MAX_PIXELS) throw new Error('IMAGE_TOO_LARGE');
    return { width: j.width, height: j.height, rgba: j.data, orientation: exifOrientation(buf) };
  }
  return null;
}

/** Applies EXIF orientation 1..8 to an RGBA image. */
function orient(img) {
  const o = img.orientation || 1;
  if (o === 1) return img;
  const { width: w, height: h, rgba } = img;
  const swap = o >= 5;
  const nw = swap ? h : w;
  const nh = swap ? w : h;
  const out = new Uint8Array(nw * nh * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let nx; let ny;
      switch (o) {
        case 2: nx = w - 1 - x; ny = y; break;
        case 3: nx = w - 1 - x; ny = h - 1 - y; break;
        case 4: nx = x; ny = h - 1 - y; break;
        case 5: nx = y; ny = x; break;
        case 6: nx = h - 1 - y; ny = x; break;
        case 7: nx = h - 1 - y; ny = w - 1 - x; break;
        default: nx = y; ny = w - 1 - x; break; // 8
      }
      const s = (y * w + x) * 4; const d = (ny * nw + nx) * 4;
      out[d] = rgba[s]; out[d + 1] = rgba[s + 1]; out[d + 2] = rgba[s + 2]; out[d + 3] = 255;
    }
  }
  return { width: nw, height: nh, rgba: out, orientation: 1 };
}

/** Grey image, shrunk by box averaging so its longest side is at most `max` (never enlarged). */
function toGrey(img, max) {
  const { width: w, height: h, rgba } = img;
  const k = Math.max(1, Math.ceil(Math.max(w, h) / max));
  const gw = Math.floor(w / k); const gh = Math.floor(h / k);
  const g = new Uint8Array(gw * gh);
  for (let y = 0; y < gh; y++) {
    for (let x = 0; x < gw; x++) {
      let sum = 0;
      for (let dy = 0; dy < k; dy++) for (let dx = 0; dx < k; dx++) { const i = ((y * k + dy) * w + (x * k + dx)) * 4; sum += rgba[i] * 0.299 + rgba[i + 1] * 0.587 + rgba[i + 2] * 0.114; }
      g[y * gw + x] = Math.round(sum / (k * k));
    }
  }
  return { width: gw, height: gh, grey: g, scale: k };
}

/** Sharpness: variance of the Laplacian of the 800px grey image, scaled so that ~1 is a crisp photo of print. */
function sharpness(g) {
  const { width: w, height: h, grey } = g;
  if (w < 3 || h < 3) return 0;
  let sum = 0; let sumSq = 0; let n = 0;
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      const lap = 4 * grey[i] - grey[i - 1] - grey[i + 1] - grey[i - w] - grey[i + w];
      sum += lap; sumSq += lap * lap; n++;
    }
  }
  const mean = sum / n;
  return (sumSq / n - mean * mean) / 1000;
}

function percentile(hist, total, p) {
  let acc = 0; const target = total * p;
  for (let v = 0; v < 256; v++) { acc += hist[v]; if (acc >= target) return v; }
  return 255;
}

function inspect(bytes, mime) {
  const decoded = decode(bytes, mime);
  if (!decoded) return null;
  const img = orient(decoded);
  const g = toGrey(img, 800);
  const hist = new Uint32Array(256);
  for (let i = 0; i < g.grey.length; i++) hist[g.grey[i]]++;
  const total = g.grey.length;
  let mean = 0; for (let v = 0; v < 256; v++) mean += v * hist[v]; mean /= total;
  const lo = percentile(hist, total, 0.02); const hi = percentile(hist, total, 0.98);
  let blown = 0; let dark = 0;
  for (let v = 250; v < 256; v++) blown += hist[v];
  for (let v = 0; v < 25; v++) dark += hist[v];

  // How much of the frame the document fills: blocks that carry detail (edges or text) versus blank blocks.
  const bs = Math.max(8, Math.round(Math.min(g.width, g.height) / 40));
  let active = 0; let cells = 0; let minX = 1e9; let maxX = -1; let minY = 1e9; let maxY = -1;
  for (let by = 0; by + bs <= g.height; by += bs) {
    for (let bx = 0; bx + bs <= g.width; bx += bs) {
      let s = 0; let ss = 0;
      for (let y = 0; y < bs; y++) for (let x = 0; x < bs; x++) { const v = g.grey[(by + y) * g.width + bx + x]; s += v; ss += v * v; }
      const m = s / (bs * bs); const variance = ss / (bs * bs) - m * m;
      cells++;
      if (variance > 120) { active++; minX = Math.min(minX, bx); maxX = Math.max(maxX, bx + bs); minY = Math.min(minY, by); maxY = Math.max(maxY, by + bs); }
    }
  }
  const boxArea = active ? ((maxX - minX) * (maxY - minY)) / (g.width * g.height) : 0;
  return {
    width: img.width, height: img.height, orientationFixed: (decoded.orientation || 1) !== 1,
    sharpness: Number(sharpness(g).toFixed(3)),
    brightness: Number((mean / 255).toFixed(3)),
    contrast: Number(((hi - lo) / 255).toFixed(3)),
    glareRatio: Number((blown / total).toFixed(3)),
    darkRatio: Number((dark / total).toFixed(3)),
    detailRatio: Number((active / Math.max(1, cells)).toFixed(3)),
    coverage: Number(boxArea.toFixed(3)),
  };
}

const LIMITS = Object.freeze({ minLongSide: 640, minShortSide: 300, minSharpness: 0.15, minBrightness: 0.18, maxBrightness: 0.93, maxGlare: 0.30, minContrast: 0.18, minCoverage: 0.25 });

/** Plain reasons to retake, from the measurements. An empty list means the photo is good enough to read. */
function gate(m, { kind = 'DOCUMENT' } = {}) {
  if (!m) return [];
  const reasons = [];
  if (Math.min(m.width, m.height) < LIMITS.minShortSide || Math.max(m.width, m.height) < LIMITS.minLongSide) reasons.push('IMAGE_TOO_SMALL');
  if (kind === 'DOCUMENT' && m.sharpness < LIMITS.minSharpness) reasons.push('IMAGE_BLURRY');
  if (m.brightness < LIMITS.minBrightness) reasons.push('IMAGE_TOO_DARK');
  if (m.brightness > LIMITS.maxBrightness || m.glareRatio > LIMITS.maxGlare) reasons.push('IMAGE_GLARE');
  if (kind === 'DOCUMENT' && !reasons.length && m.contrast < LIMITS.minContrast) reasons.push('IMAGE_LOW_CONTRAST');
  if (kind === 'DOCUMENT' && !reasons.length && m.coverage < LIMITS.minCoverage) reasons.push('DOCUMENT_TOO_SMALL_IN_FRAME');
  return reasons;
}

/** An RGBA -> PNG of the straightened, contrast-stretched photo (long side 1800 px at most, small photos enlarged x2). */
function enhance(bytes, mime) {
  const decoded = decode(bytes, mime);
  if (!decoded) return null;
  let img = orient(decoded);
  const longest = Math.max(img.width, img.height);
  const grey = toGrey(img, Math.max(1800, longest)); // k = 1 for anything up to 1800: a plain grey copy
  let g = grey; let w = g.width; let h = g.height;
  if (Math.max(w, h) < 1000) { // enlarge small photos so thin print has enough pixels
    const nw = w * 2; const nh = h * 2; const out = new Uint8Array(nw * nh);
    for (let y = 0; y < nh; y++) {
      const fy = Math.min(h - 1, y / 2); const y0 = Math.floor(fy); const y1 = Math.min(h - 1, y0 + 1); const ty = fy - y0;
      for (let x = 0; x < nw; x++) {
        const fx = Math.min(w - 1, x / 2); const x0 = Math.floor(fx); const x1 = Math.min(w - 1, x0 + 1); const tx = fx - x0;
        const a = g.grey[y0 * w + x0] * (1 - tx) + g.grey[y0 * w + x1] * tx; const b = g.grey[y1 * w + x0] * (1 - tx) + g.grey[y1 * w + x1] * tx;
        out[y * nw + x] = Math.round(a * (1 - ty) + b * ty);
      }
    }
    g = { width: nw, height: nh, grey: out }; w = nw; h = nh;
  }
  const hist = new Uint32Array(256); for (let i = 0; i < g.grey.length; i++) hist[g.grey[i]]++;
  const lo = percentile(hist, g.grey.length, 0.01); const hi = percentile(hist, g.grey.length, 0.99);
  const span = Math.max(40, hi - lo);
  const png = new PNG({ width: w, height: h });
  for (let i = 0; i < g.grey.length; i++) {
    const v = Math.max(0, Math.min(255, Math.round(((g.grey[i] - lo) * 255) / span)));
    png.data[i * 4] = v; png.data[i * 4 + 1] = v; png.data[i * 4 + 2] = v; png.data[i * 4 + 3] = 255;
  }
  return { bytes: PNG.sync.write(png, { colorType: 0, deflateLevel: 3 }), mime: 'image/png', width: w, height: h };
}

module.exports = { inspect, gate, enhance, exifOrientation, orient, decode, LIMITS };
