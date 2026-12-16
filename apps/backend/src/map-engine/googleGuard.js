'use strict';
// Google Maps usage guard. Every paid Google request goes through here so that
//  - the same question is answered from a saved cache, not paid for twice,
//  - each service has a daily cap (and there is one total cap), so a test key cannot run away,
//  - the key is never written to logs or error messages.
// Counters and cache are kept on disk (apps/backend/local-data, not pushed to GitHub), so a restart does not reset them.

const fs = require('fs');
const path = require('path');
const https = require('https');

// Services that are billed by Google. One request = one call. Map loads are counted when the server hands the browser its map key.
const SERVICES = ['search', 'geocode', 'routes', 'matrix', 'maploads', 'details', 'autocomplete'];
// Typing suggestions are free when the customer then picks one (Google bills the pick, not each keystroke), so they have
// their own safety cap and do not use up the total of paid calls.
const FREE_IN_TOTAL = new Set(['autocomplete']);
// Default split of the strict 50 calls a day.
const DEFAULT_CAPS = { search: 5, geocode: 2, routes: 10, matrix: 4, maploads: 4, details: 25, autocomplete: 150 };
const DEFAULT_TOTAL_CAP = 50;
const MAX_CACHE_ENTRIES = 2000;
const MAX_CACHE_AGE_MS = 30 * 24 * 3600 * 1000; // Google's terms allow keeping coordinates for at most 30 days.

class GoogleCapError extends Error {
  constructor(service, used, cap, scope) {
    const where = scope === 'total' ? 'for all Google services' : `for Google ${service}`;
    super(`The Google Maps test limit for today is reached (${used} of ${cap} calls ${where}). It resets tomorrow. To allow more, raise GOOGLE_DAILY_CAP in apps/backend/.env and restart the server.`);
    this.name = 'GoogleCapError';
    this.code = 'GOOGLE_DAILY_CAP';
    this.service = service;
  }
}

function intEnv(name, fallback) {
  const v = Number.parseInt(process.env[name], 10);
  return Number.isFinite(v) && v >= 0 ? v : fallback;
}

function dayKey(now = Date.now()) {
  // India time, because "a day" for the person testing is an India day.
  return new Date(now + 5.5 * 3600 * 1000).toISOString().slice(0, 10);
}

class GoogleGuard {
  constructor(options = {}) {
    this.dir = options.dir || process.env.GOOGLE_STATE_DIR || path.join(__dirname, '..', '..', 'local-data');
    this.now = options.now || (() => Date.now());
    this.transport = options.transport || null; // tests replace this; it must return parsed JSON
    this.usageFile = path.join(this.dir, 'google_usage.json');
    this.cacheFile = path.join(this.dir, 'google_cache.json');
    this.usage = null;
    this.cache = null;
    this.cacheDirty = false;
    this.flushTimer = null;
    this.settle = new Map(); // latest search per client, for "wait until typing stops"
  }

  // ---- configuration ----
  getKey() {
    const k = (process.env.GOOGLE_MAPS_API_KEY || '').trim();
    return k.length > 5 ? k : '';
  }
  isConfigured() { return Boolean(this.getKey()) && process.env.GOOGLE_MAPS_DISABLED !== '1'; }
  totalCap() { return intEnv('GOOGLE_DAILY_CAP', DEFAULT_TOTAL_CAP); }
  capFor(service) {
    const fallback = DEFAULT_CAPS[service] == null ? 0 : DEFAULT_CAPS[service];
    // When only the total is raised, the per-service caps grow in the same proportion.
    const scale = this.totalCap() / DEFAULT_TOTAL_CAP;
    return intEnv(`GOOGLE_CAP_${service.toUpperCase()}`, Math.max(1, Math.round(fallback * scale)));
  }
  // 'stop' (default): when a cap is reached, Google features stop and say why. 'fallback': free providers carry on.
  atCapMode() { return process.env.GOOGLE_AT_CAP === 'fallback' ? 'fallback' : 'stop'; }

  redact(text) {
    const k = this.getKey();
    let s = String(text == null ? '' : text);
    if (k) s = s.split(k).join('[key]');
    return s.replace(/([?&]key=)[^&\s"']+/gi, '$1[key]');
  }

  // ---- saved state ----
  _load() {
    if (this.usage) return;
    this.usage = { day: dayKey(this.now()), counts: {}, total: 0, blocked: 0, cacheHits: 0 };
    this.cache = {};
    try {
      const u = JSON.parse(fs.readFileSync(this.usageFile, 'utf8'));
      if (u && u.day === this.usage.day) this.usage = { ...this.usage, ...u };
    } catch (_) { /* first run */ }
    try {
      const c = JSON.parse(fs.readFileSync(this.cacheFile, 'utf8'));
      if (c && typeof c === 'object') this.cache = c;
    } catch (_) { /* first run */ }
  }
  _rollDay() {
    this._load();
    const today = dayKey(this.now());
    if (this.usage.day !== today) this.usage = { day: today, counts: {}, total: 0, blocked: 0, cacheHits: 0 };
  }
  _saveUsage() {
    try {
      fs.mkdirSync(this.dir, { recursive: true });
      const tmp = this.usageFile + '.tmp';
      fs.writeFileSync(tmp, JSON.stringify(this.usage));
      fs.renameSync(tmp, this.usageFile);
    } catch (_) { /* keeping the count in memory is still fine */ }
  }
  _saveCacheSoon() {
    this.cacheDirty = true;
    if (this.flushTimer) return;
    this.flushTimer = setTimeout(() => { this.flushTimer = null; this.flush(); }, 2000);
    if (this.flushTimer.unref) this.flushTimer.unref();
  }
  flush() {
    if (!this.cacheDirty) return;
    try {
      fs.mkdirSync(this.dir, { recursive: true });
      const keys = Object.keys(this.cache);
      if (keys.length > MAX_CACHE_ENTRIES) {
        keys.sort((a, b) => this.cache[a].at - this.cache[b].at);
        for (const k of keys.slice(0, keys.length - MAX_CACHE_ENTRIES)) delete this.cache[k];
      }
      const tmp = this.cacheFile + '.tmp';
      fs.writeFileSync(tmp, JSON.stringify(this.cache));
      fs.renameSync(tmp, this.cacheFile);
      this.cacheDirty = false;
    } catch (_) { /* cache is an optimisation only */ }
  }

  // ---- usage ----
  status() {
    this._rollDay();
    const services = {};
    for (const s of SERVICES) services[s] = { used: this.usage.counts[s] || 0, cap: this.capFor(s) };
    return {
      configured: this.isConfigured(),
      day: this.usage.day,
      total: { used: this.usage.total, cap: this.totalCap() },
      services,
      atCap: this.atCapMode(),
      cacheEntries: Object.keys(this.cache).length,
      cacheHitsToday: this.usage.cacheHits || 0,
      blockedToday: this.usage.blocked || 0
    };
  }

  // Counts one paid call, or throws GoogleCapError. Nothing is counted when the call is refused.
  consume(service, weight = 1) {
    this._rollDay();
    const used = this.usage.counts[service] || 0;
    const cap = this.capFor(service);
    const counted = !FREE_IN_TOTAL.has(service);
    if (counted && this.usage.total + weight > this.totalCap()) { this.usage.blocked += 1; this._saveUsage(); throw new GoogleCapError(service, this.usage.total, this.totalCap(), 'total'); }
    if (used + weight > cap) { this.usage.blocked += 1; this._saveUsage(); throw new GoogleCapError(service, used, cap, 'service'); }
    this.usage.counts[service] = used + weight;
    if (counted) this.usage.total += weight;
    this._saveUsage();
  }

  // ---- cached, capped call ----
  // run('geocode', 'rev:17.4486,78.3908', 30*86400000, () => fetchSomething()) -> { value, cached }
  async run(service, cacheKey, ttlMs, fn, weight = 1) {
    if (!SERVICES.includes(service)) throw new Error(`Unknown Google service: ${service}`);
    this._rollDay();
    const hit = cacheKey ? this.cache[cacheKey] : null;
    const ttl = Math.min(ttlMs, MAX_CACHE_AGE_MS);
    if (hit && this.now() - hit.at < ttl) {
      this.usage.cacheHits = (this.usage.cacheHits || 0) + 1;
      return { value: hit.value, cached: true };
    }
    if (!this.isConfigured()) { const e = new Error('Google Maps is not configured.'); e.code = 'GOOGLE_NOT_CONFIGURED'; throw e; }
    this.consume(service, weight);
    let value;
    try {
      value = await fn();
    } catch (err) {
      err.message = this.redact(err.message);
      throw err;
    }
    if (cacheKey && value !== undefined && value !== null) {
      this.cache[cacheKey] = { at: this.now(), value };
      this._saveCacheSoon();
    }
    return { value, cached: false };
  }

  // ---- HTTPS to Google (the key travels in a header, never in a URL we could log) ----
  async request({ method = 'GET', url, body, fieldMask, keyInUrl = false, timeoutMs = 4000 }) {
    if (this.transport) return this.transport({ method, url, body, fieldMask });
    const key = this.getKey();
    return new Promise((resolve, reject) => {
      const u = new URL(url);
      if (keyInUrl) u.searchParams.set('key', key);
      const payload = body ? JSON.stringify(body) : null;
      const headers = { 'Accept': 'application/json' };
      if (!keyInUrl) headers['X-Goog-Api-Key'] = key;
      if (fieldMask) headers['X-Goog-FieldMask'] = fieldMask;
      if (payload) { headers['Content-Type'] = 'application/json'; headers['Content-Length'] = Buffer.byteLength(payload); }
      const req = https.request({ method, hostname: u.hostname, path: u.pathname + u.search, headers, timeout: timeoutMs }, (res) => {
        let text = '';
        res.on('data', (c) => { text += c; });
        res.on('end', () => {
          let json = null;
          try { json = JSON.parse(text); } catch (_) { /* not JSON */ }
          if (res.statusCode >= 200 && res.statusCode < 300) return resolve(json || {});
          const e = new Error(`Google answered ${res.statusCode}${json && json.error && json.error.status ? ' ' + json.error.status : ''}`);
          e.status = res.statusCode;
          e.googleStatus = json && json.error ? json.error.status : undefined;
          e.googleMessage = json && json.error ? this.redact(json.error.message) : undefined;
          reject(e);
        });
      });
      req.on('timeout', () => req.destroy(new Error('Google timed out')));
      req.on('error', (e) => reject(new Error(this.redact(e.message))));
      if (payload) req.write(payload);
      req.end();
    });
  }

  // "Wait until typing stops": returns true only for the latest search from this client after `waitMs`.
  async settleLatest(clientKey, query, waitMs = 650) {
    this.settle.set(clientKey, query);
    await new Promise((r) => setTimeout(r, waitMs));
    const latest = this.settle.get(clientKey) === query;
    if (latest) this.settle.delete(clientKey);
    return latest;
  }
}

const googleGuard = new GoogleGuard();
module.exports = { GoogleGuard, GoogleCapError, googleGuard, SERVICES, DEFAULT_CAPS, dayKey };
