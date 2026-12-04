'use strict';
// The driver app's share screen: links come from the server, the QR code is made here, and the QR endpoint
// only encodes VAAYU's own share links.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createShareRoutes, shareLinks } = require('../../src/http/shareRoutes');

const lan = { eth0: [{ family: 'IPv4', address: '192.168.1.20', internal: false }, { family: 'IPv6', address: 'fe80::1', internal: false }], lo: [{ family: 'IPv4', address: '127.0.0.1', internal: true }], ll: [{ family: 'IPv4', address: '169.254.3.3', internal: false }] };
const req = (host, extra = {}) => ({ headers: { host, ...extra }, socket: {} });

test('share links: this address and the Wi-Fi address while testing', () => {
  const links = shareLinks(req('localhost:4000'), { env: { NODE_ENV: 'development' }, port: 4000, interfaces: lan });
  assert.deepEqual(links.map(l => [l.kind, l.url]), [
    ['current', 'http://localhost:4000/driver/'],
    ['lan', 'http://192.168.1.20:4000/driver/'],
  ]);
});

test('share links: PUBLIC_BASE_URL wins, and production never lists Wi-Fi addresses', () => {
  const links = shareLinks(req('evil.example', { 'x-forwarded-proto': 'https' }), { env: { NODE_ENV: 'production', PUBLIC_BASE_URL: 'https://app.vaayu.example/ignored-path' }, interfaces: lan });
  assert.deepEqual(links.map(l => l.url), ['https://app.vaayu.example/driver/']);
});

test('share links: https behind a proxy, and a junk Host header is ignored', () => {
  assert.equal(shareLinks(req('vaayu.test', { 'x-forwarded-proto': 'https' }), { env: { NODE_ENV: 'production' }, interfaces: {} })[0].url, 'https://vaayu.test/driver/');
  assert.deepEqual(shareLinks(req('bad host"<x>'), { env: { NODE_ENV: 'production' }, interfaces: {} }), []);
});

function fakeRes() {
  const res = { status: 0, headers: {}, body: '' };
  res.writeHead = (status, headers) => { res.status = status; res.headers = headers || {}; };
  res.end = (body) => { res.body = body || ''; };
  return res;
}

test('QR endpoint: SVG for a share link, refused for anything else', async () => {
  const handle = createShareRoutes({ linksFor: () => [{ kind: 'current', label: 'x', url: 'http://localhost:4000/driver/' }] });
  const ok = fakeRes();
  assert.equal(await handle({ method: 'GET', headers: {} }, ok, { pathname: '/api/public/share-qr', parsedUrl: { query: { url: 'http://localhost:4000/driver/' } } }), true);
  assert.equal(ok.status, 200);
  assert.equal(ok.headers['Content-Type'], 'image/svg+xml');
  assert.match(ok.body, /^<svg/);

  const bad = fakeRes();
  await handle({ method: 'GET', headers: {} }, bad, { pathname: '/api/public/share-qr', parsedUrl: { query: { url: 'https://evil.example/' } } });
  assert.equal(bad.status, 400);

  const info = fakeRes();
  await handle({ method: 'GET', headers: {} }, info, { pathname: '/api/public/share-info', parsedUrl: { query: {} } });
  const data = JSON.parse(info.body);
  assert.equal(data.success, true);
  assert.equal(data.qrAvailable, true);
  assert.equal(data.links[0].url, 'http://localhost:4000/driver/');

  assert.equal(await handle({ method: 'GET', headers: {} }, fakeRes(), { pathname: '/api/other', parsedUrl: { query: {} } }), false);
});

test('QR endpoint: clear message when the QR library is not installed', async () => {
  const handle = createShareRoutes({ qr: null, linksFor: () => [{ url: 'http://localhost:4000/driver/' }] });
  const res = fakeRes();
  await handle({ method: 'GET', headers: {} }, res, { pathname: '/api/public/share-qr', parsedUrl: { query: { url: 'http://localhost:4000/driver/' } } });
  assert.equal(res.status, 503);
  assert.match(res.body, /npm install/);
});
