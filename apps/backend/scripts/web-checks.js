'use strict';
// Quick web checks against a running server (use the test server on port 4100, never the real one):
//   node scripts/web-checks.js            security headers on every page + a short load test
// Prints a plain report and exits 1 when a security header is missing or the load test shows errors.
const base = process.env.VAAYU_TEST_BASE || 'http://127.0.0.1:4100';
const pages = ['/', '/merchant.html', '/admin.html', '/public-track.html', '/driver/', '/api/health'];
const wanted = [
  ['content-security-policy', (v) => /default-src|script-src/.test(v)],
  ['x-content-type-options', (v) => /nosniff/i.test(v)],
  ['x-frame-options', (v) => /deny|sameorigin/i.test(v)],
  ['referrer-policy', (v) => v.length > 0],
  ['strict-transport-security', null], // only expected behind HTTPS in production
];
const pct = (a, p) => a.length ? a[Math.min(a.length - 1, Math.floor(a.length * p))] : 0;
const body = JSON.stringify({ pickupLat: 17.45, pickupLng: 78.38, dropLat: 17.43, dropLng: 78.39, vehicleId: 'v_ace' });

async function load(name, make, seconds, concurrency) {
  const lat = []; let ok = 0; let limited = 0; let bad = 0; const until = Date.now() + seconds * 1000;
  await Promise.all(Array.from({ length: concurrency }, async () => {
    while (Date.now() < until) {
      const t = process.hrtime.bigint();
      try { const r = await make(); await r.arrayBuffer(); if (r.status === 429) limited++; else if (r.status < 400) ok++; else bad++; } catch (_) { bad++; }
      lat.push(Number(process.hrtime.bigint() - t) / 1e6);
    }
  }));
  lat.sort((a, b) => a - b);
  console.log(`${name}: ${lat.length} requests in ${seconds}s (${Math.round(lat.length / seconds)}/s), ok ${ok}, rate-limited ${limited}, errors ${bad}; p50 ${pct(lat, 0.5).toFixed(0)} ms, p95 ${pct(lat, 0.95).toFixed(0)} ms, p99 ${pct(lat, 0.99).toFixed(0)} ms`);
  return { bad, limited, total: lat.length };
}

(async () => {
  let failed = false;
  console.log(`Security headers on ${base}`);
  for (const p of pages) {
    const r = await fetch(base + p); await r.arrayBuffer();
    const missing = wanted.filter(([h, ok]) => ok && !(r.headers.get(h) && ok(r.headers.get(h)))).map(([h]) => h);
    const extra = ['server', 'x-powered-by'].filter((h) => r.headers.get(h) && /express|node|\d+\.\d+/i.test(r.headers.get(h)));
    console.log(`  ${p} -> ${r.status} ${missing.length ? 'MISSING ' + missing.join(', ') : 'headers ok'}${extra.length ? ' | reveals ' + extra.join(', ') : ''}`);
    if (missing.length) failed = true;
  }
  const cors = await fetch(base + '/api/health', { headers: { Origin: 'https://evil.example' } }); await cors.arrayBuffer();
  console.log(`  CORS for a foreign origin: ${cors.headers.get('access-control-allow-origin') || 'not allowed (good)'}`);
  if (cors.headers.get('access-control-allow-origin') === '*' || cors.headers.get('access-control-allow-origin') === 'https://evil.example') failed = true;

  console.log('Load');
  const a = await load('GET /api/health, 40 at once', () => fetch(base + '/api/health'), 8, 40);
  const b = await load('POST /api/trips/estimate, 15 at once', () => fetch(base + '/api/trips/estimate', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body }), 8, 15);
  const c = await load('GET / (customer page), 30 at once', () => fetch(base + '/'), 6, 30);
  if (a.bad + c.bad > 0 || b.bad > 0) failed = true;
  console.log(failed ? 'RESULT: needs attention' : 'RESULT: ok');
  process.exit(failed ? 1 : 0);
})();
