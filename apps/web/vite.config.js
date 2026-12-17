import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { readdirSync } from 'node:fs';
import { resolve } from 'node:path';

const pages = readdirSync(__dirname).filter(f => f.endsWith('.html')).map(f => f.replace('.html', ''));
pages.push('driver/index');
const api = process.env.VAAYU_API || 'http://127.0.0.1:4100';

// The backend serves '/' as the customer page; mirror that for dev and preview.
const rootToCustomer = () => {
  const mw = (req, _res, next) => { if (req.url === '/' || req.url.startsWith('/?')) req.url = '/customer-v2.html' + req.url.slice(1); next(); };
  return { name: 'root-to-customer', configureServer(s) { s.middlewares.use(mw); }, configurePreviewServer(s) { s.middlewares.use(mw); } };
};

export default defineConfig({
  plugins: [react(), rootToCustomer()],
  build: { rollupOptions: { input: Object.fromEntries(pages.map(p => [p, resolve(__dirname, p + '.html')])) } },
  server: { port: 5173, proxy: { '/api': api, '/ws': { target: api, ws: true } } },
  preview: { port: 5174, proxy: { '/api': api, '/ws': { target: api, ws: true } } },
});
