'use strict';

/**
 * Finds likely number plates in a vehicle photo so that only the plate is read.
 * Reading a whole street scene with a document reader fails; a cropped, enlarged plate works.
 * Looks for bright (white) or yellow rectangles about 2:1 to 6:1 with dark writing inside.
 * Pure JavaScript, no model and no network.
 */

const { PNG } = require('pngjs');

function decode(bytes, mime) {
  const type = String(mime || '').toLowerCase();
  if (/png/.test(type)) { const p = PNG.sync.read(Buffer.from(bytes)); return { width: p.width, height: p.height, rgba: p.data }; }
  if (/jpe?g/.test(type)) { const j = require('jpeg-js').decode(Buffer.from(bytes), { useTArray: true, maxMemoryUsageInMB: 256 }); return { width: j.width, height: j.height, rgba: j.data }; }
  return null;
}

function isPlateColour(r, g, b) {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const white = min > 150 && max - min < 45;
  const yellow = r > 170 && g > 130 && b < 120 && r - b > 70;
  return white || yellow;
}

/** Candidate boxes { x, y, w, h } in pixels, best first. */
function findPlateBoxes(image, { maxBoxes = 3 } = {}) {
  const { width, height, rgba } = image;
  const block = Math.max(4, Math.round(Math.min(width, height) / 90));
  const bw = Math.ceil(width / block);
  const bh = Math.ceil(height / block);
  const cell = new Uint8Array(bw * bh);
  for (let by = 0; by < bh; by++) {
    for (let bx = 0; bx < bw; bx++) {
      let hit = 0, dark = 0, total = 0;
      for (let y = by * block; y < Math.min(height, (by + 1) * block); y += 2) {
        for (let x = bx * block; x < Math.min(width, (bx + 1) * block); x += 2) {
          const i = (y * width + x) * 4;
          const r = rgba[i], g = rgba[i + 1], b = rgba[i + 2];
          total++;
          if (isPlateColour(r, g, b)) hit++;
          else if (r + g + b < 260) dark++;
        }
      }
      // plate body (bright) or the writing on it (dark); the writing sits inside bright areas
      cell[by * bw + bx] = total && (hit / total > 0.5 || (dark / total > 0.25 && hit / total > 0.1)) ? 1 : 0;
    }
  }
  // Connected blocks -> bounding boxes.
  const seen = new Uint8Array(cell.length);
  const boxes = [];
  for (let start = 0; start < cell.length; start++) {
    if (!cell[start] || seen[start]) continue;
    let minX = bw, minY = bh, maxX = 0, maxY = 0, count = 0;
    const stack = [start];
    seen[start] = 1;
    while (stack.length) {
      const c = stack.pop();
      const cx = c % bw, cy = (c - cx) / bw;
      count++;
      if (cx < minX) minX = cx; if (cx > maxX) maxX = cx; if (cy < minY) minY = cy; if (cy > maxY) maxY = cy;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = cx + dx, ny = cy + dy;
        if (nx < 0 || ny < 0 || nx >= bw || ny >= bh) continue;
        const n = ny * bw + nx;
        if (cell[n] && !seen[n]) { seen[n] = 1; stack.push(n); }
      }
    }
    const w = (maxX - minX + 1) * block, h = (maxY - minY + 1) * block;
    const ratio = w / h;
    const fill = count / ((maxX - minX + 1) * (maxY - minY + 1));
    if (ratio >= 1.6 && ratio <= 7 && fill > 0.55 && w * h >= width * height * 0.003 && w >= 60) {
      boxes.push({ x: Math.max(0, minX * block - block), y: Math.max(0, minY * block - block), w: Math.min(width, w + 2 * block), h: Math.min(height, h + 2 * block), score: fill * Math.sqrt(w * h) });
    }
  }
  return boxes.sort((a, b) => b.score - a.score).slice(0, maxBoxes);
}

/** Crop a box and enlarge it (nearest neighbour, whole-number scale) so the writing is tall enough to read. */
function cropPng(image, box, targetWidth = 900) {
  const scale = Math.max(1, Math.min(6, Math.ceil(targetWidth / box.w)));
  const x1 = Math.min(image.width, box.x + box.w), y1 = Math.min(image.height, box.y + box.h);
  const margin = 24; // a plain border: the reader needs space around the writing
  const iw = (x1 - box.x) * scale, ih = (y1 - box.y) * scale;
  const w = iw + 2 * margin, h = ih + 2 * margin;
  const out = new PNG({ width: w, height: h });
  out.data.fill(255);
  // Bilinear enlargement keeps the letter edges smooth; blocky edges make the reader misread characters.
  const at = (px, py, c) => {
    const cx = Math.max(0, Math.min(x1 - 1, px)), cy = Math.max(0, Math.min(y1 - 1, py));
    return image.rgba[((cy * image.width) + cx) * 4 + c];
  };
  for (let y = 0; y < ih; y++) {
    const fy = box.y + (y + 0.5) / scale - 0.5;
    const y0 = Math.floor(fy), ty = fy - y0;
    for (let x = 0; x < iw; x++) {
      const fx = box.x + (x + 0.5) / scale - 0.5;
      const x0 = Math.floor(fx), tx = fx - x0;
      const di = ((y + margin) * w + x + margin) * 4;
      for (let c = 0; c < 3; c++) {
        const top = at(x0, y0, c) * (1 - tx) + at(x0 + 1, y0, c) * tx;
        const bottom = at(x0, y0 + 1, c) * (1 - tx) + at(x0 + 1, y0 + 1, c) * tx;
        out.data[di + c] = Math.round(top * (1 - ty) + bottom * ty);
      }
      out.data[di + 3] = 255;
    }
  }
  return PNG.sync.write(out);
}

module.exports = { decode, findPlateBoxes, cropPng };
