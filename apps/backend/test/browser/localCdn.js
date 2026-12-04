// Optional: serve the portals' CDN libraries (unpkg, cdnjs) from a local npm folder when the test machine
// has no internet. Set VAAYU_LOCAL_CDN to a folder whose node_modules holds the same package versions.
const fs = require('fs');
const path = require('path');

async function useLocalCdn(context) {
  const root = process.env.VAAYU_LOCAL_CDN;
  if (!root) return;
  const modules = path.join(root, 'node_modules');
  const types = { '.js': 'application/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.woff': 'font/woff' };
  const serve = (route, file) => fs.existsSync(file)
    ? route.fulfill({ status: 200, body: fs.readFileSync(file), headers: { 'content-type': types[path.extname(file)] || 'application/octet-stream', 'access-control-allow-origin': '*' } })
    : route.fulfill({ status: 404, body: 'not in local CDN' });
  await context.route('https://unpkg.com/**', route => {
    // /react@18.3.1/umd/x.js or /@scope/pkg@1.2.3/x.js  ->  node_modules/<pkg>/x.js
    const m = /^\/((?:@[^/]+\/)?[^/@]+)(?:@[^/]+)?\/(.*)$/.exec(new URL(route.request().url()).pathname);
    return m ? serve(route, path.join(modules, m[1], m[2])) : route.fulfill({ status: 404 });
  });
  await context.route('https://cdnjs.cloudflare.com/ajax/libs/font-awesome/**', route => {
    const rest = new URL(route.request().url()).pathname.replace(/^\/ajax\/libs\/font-awesome\/[^/]+\//, '');
    return serve(route, path.join(modules, '@fortawesome', 'fontawesome-free', rest));
  });
  await context.route(/fonts\.(googleapis|gstatic)\.com|images\.unsplash\.com/, route => route.fulfill({ status: 200, body: '' }));
}

module.exports = { useLocalCdn };
