// "Share the driver app": the links a person can open on a phone, and a QR code for each, made on this server.
// No third-party QR service sees the link, and no tunnel address is baked into the page.
//
// Links offered:
//   - PUBLIC_BASE_URL when it is set (the real public address once VAAYU is hosted);
//   - otherwise the address this request came in on;
//   - outside production, this machine's Wi-Fi/LAN addresses, so a phone on the same network can open the app.
// The QR endpoint only encodes one of those links, so it cannot be used as a general QR service.
const os = require('os');

const DRIVER_PATH = '/driver/';

function loadQrLibrary() {
  try { return require('qrcode'); } catch (_) { return null; }
}

function cleanBase(value) {
  if (typeof value !== 'string' || !value.trim()) return null;
  try {
    const url = new URL(value.trim());
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
    return `${url.protocol}//${url.host}`;
  } catch (_) { return null; }
}

function requestBase(req) {
  const host = String(req.headers.host || '').trim();
  if (!/^[a-z0-9.\-:[\]]+$/i.test(host)) return null;
  const forwarded = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim().toLowerCase();
  const proto = forwarded === 'https' || req.socket?.encrypted ? 'https' : 'http';
  return cleanBase(`${proto}://${host}`);
}

function lanBases(port, interfaces = os.networkInterfaces()) {
  const out = [];
  for (const list of Object.values(interfaces || {})) {
    for (const addr of list || []) {
      const v4 = addr && (addr.family === 'IPv4' || addr.family === 4);
      if (!v4 || addr.internal || String(addr.address).startsWith('169.254.')) continue;
      out.push(`http://${addr.address}:${port}`);
    }
  }
  return [...new Set(out)];
}

function shareLinks(req, { env = process.env, port = env.PORT || 4000, interfaces } = {}) {
  const links = [];
  const configured = cleanBase(env.PUBLIC_BASE_URL);
  const seen = new Set();
  const add = (kind, label, base) => {
    if (!base || seen.has(base)) return;
    seen.add(base);
    links.push({ kind, label, url: base + DRIVER_PATH });
  };
  if (configured) add('public', 'Public link', configured);
  else add('current', 'This address', requestBase(req));
  if (env.NODE_ENV !== 'production') {
    for (const base of lanBases(port, interfaces)) add('lan', 'Same Wi-Fi network', base);
  }
  return links;
}

function createShareRoutes({ qr = loadQrLibrary(), linksFor = shareLinks } = {}) {
  return async function handleShareRoute(req, res, { pathname, parsedUrl }) {
    if (pathname === '/api/public/share-info' && req.method === 'GET') {
      const links = linksFor(req);
      res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify({ success: true, links, qrAvailable: Boolean(qr) }));
      return true;
    }

    if (pathname === '/api/public/share-qr' && req.method === 'GET') {
      const wanted = parsedUrl && parsedUrl.query && typeof parsedUrl.query.url === 'string' ? parsedUrl.query.url : null;
      const allowed = linksFor(req).map(link => link.url);
      if (!wanted || !allowed.includes(wanted)) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: false, error: 'Only VAAYU share links can be turned into a QR code.' }));
        return true;
      }
      if (!qr) {
        res.writeHead(503, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: false, error: 'QR codes are unavailable: run npm install on the server.' }));
        return true;
      }
      try {
        const svg = await qr.toString(wanted, { type: 'svg', margin: 1, errorCorrectionLevel: 'M' });
        res.writeHead(200, { 'Content-Type': 'image/svg+xml', 'Cache-Control': 'no-store' });
        res.end(svg);
      } catch (_) {
        res.writeHead(500, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: false, error: 'Could not make the QR code.' }));
      }
      return true;
    }

    return false;
  };
}

module.exports = { createShareRoutes, shareLinks, lanBases, DRIVER_PATH };
