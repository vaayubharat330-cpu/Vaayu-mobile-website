// One-time migration: turns apps/backend/portal-src/*.html (JSX inside HTML) into a Vite multi-page React project.
const fs = require('fs'), path = require('path');
const src = path.join(__dirname, '../backend/portal-src');
const babelBlock = /<script\b[^>]*type=["']text\/babel["'][^>]*>([\s\S]*?)<\/script>/i;
const styleBlock = /<style\b[^>]*>([\s\S]*?)<\/style>/gi;
const rootIds = {};
for (const f of fs.readdirSync(src).filter(n => n.endsWith('.html')).sort()) {
  const name = f.replace(/\.html$/, '');
  let html = fs.readFileSync(path.join(src, f), 'utf8').replace(/\r\n/g, '\n');
  const m = html.match(babelBlock);
  if (!m) throw new Error(f + ': no babel block');
  let css = '';
  html = html.replace(styleBlock, (_, c) => { css += c.trim() + '\n'; return ''; });
  html = html.replace(babelBlock, `<script type="module" src="/src/pages/${name}/main.jsx"></script>`);
  html = html.replace(/\s*<!--\s*Tailwind CSS CDN\s*-->\s*/gi, '\n')
    .replace(/<script\b[^>]+src=["']https:\/\/cdn\.tailwindcss\.com["'][^>]*><\/script>/gi, '')
    .replace(/\s*<!--\s*Babel Compiler CDN for JSX\s*-->\s*/gi, '\n')
    .replace(/<script\b[^>]+src=["']https:\/\/unpkg\.com\/@babel\/standalone[^"']*["'][^>]*><\/script>/gi, '')
    .replace(/<script\b[^>]+src=["']https:\/\/unpkg\.com\/react(-dom)?@18[^"']*["'][^>]*><\/script>/gi, '')
    .replace(/\s*<!--\s*React 18[^>]*-->\s*/gi, '\n')
    .replace(/<link[^>]+href=["']\/built\/(tailwind|portal)\.css["'][^>]*>\s*/gi, '')
    .replace(/\n{3,}/g, '\n\n');
  const code = m[1].replace(/\r\n/g, '\n');
  const dir = path.join(__dirname, 'src/pages', name);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(__dirname, name + '.html'), html);
  fs.writeFileSync(path.join(dir, 'page.css'), css);
  const header = `import React from 'react';\nimport ReactDOM from 'react-dom/client';\nimport '../../styles/tailwind.css';\nimport './page.css';\nwindow.React = React;\nwindow.ReactDOM = ReactDOM;\n`;
  fs.writeFileSync(path.join(dir, 'main.jsx'), header + code);
  console.log(name, 'html', html.length, 'jsx', code.split('\n').length, 'lines', 'css', css.length);
}
