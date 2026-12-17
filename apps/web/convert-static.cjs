// One-time migration of the plain static pages to JSX components.
const fs = require('fs'), path = require('path');
const pub = path.join(__dirname, '../backend/public');
function toJsx(h) {
  return h
    .replace(/<!--([\s\S]*?)-->/g, (_, c) => `{/*${c}*/}`)
    .replace(/<(img|br|hr|input|meta|link)\b([^>]*?)\s*\/?>/gi, (_, t, a) => `<${t}${a} />`)
    .replace(/\sclass=/g, ' className=').replace(/\sfor=/g, ' htmlFor=').replace(/\stabindex=/g, ' tabIndex=')
    .replace(/\sstyle="([^"]*)"/g, (_, s) => ' style={{' + s.split(';').filter(Boolean).map(d => { const [k, ...v] = d.split(':'); const key = k.trim().replace(/-([a-z])/g, (_, c) => c.toUpperCase()); return `${key}: ${JSON.stringify(v.join(':').trim())}`; }).join(', ') + '}}');
}
function page(name, comp, opts) {
  const html = fs.readFileSync(path.join(pub, name + '.html'), 'utf8').replace(/\r\n/g, '\n');
  const head = html.match(/<head>([\s\S]*?)<\/head>/)[1];
  const bodyTag = html.match(/<body([^>]*)>/)[0];
  let body = html.match(/<body[^>]*>([\s\S]*?)<script src="\/vaayu-i18n\.js">/)[1];
  body = body.replace(opts.lang, `<LangSwitch ${opts.langProps} />`);
  const dir = path.join(__dirname, 'src/pages', name); fs.mkdirSync(dir, { recursive: true });
  const cleanHead = head.replace(/<link[^>]+href="\/(built\/(tailwind|portal)|brand|brand-v2|site)\.css"[^>]*>\s*/g, '');
  fs.writeFileSync(path.join(__dirname, name + '.html'),
    `<!DOCTYPE html>\n<html lang="en">\n<head>${cleanHead}</head>\n${bodyTag}\n<div id="root"></div>\n<script src="/vaayu-i18n.js"></script>\n<script type="module" src="/src/pages/${name}/main.jsx"></script>\n</body></html>\n`);
  fs.writeFileSync(path.join(dir, comp + '.jsx'), `import React from 'react';\nimport LangSwitch from '../../components/LangSwitch.jsx';\n\nexport default function ${comp}() {\n  return (\n    <>\n${toJsx(body.trim())}\n    </>\n  );\n}\n`);
  fs.writeFileSync(path.join(dir, 'main.jsx'), `import React from 'react';\nimport ReactDOM from 'react-dom/client';\n${opts.css.map(c => `import '../../styles/${c}';`).join('\n')}\nimport ${comp} from './${comp}.jsx';\n\nReactDOM.createRoot(document.getElementById('root')).render(<${comp} />);\n`);
  console.log(name, 'ok');
}
page('business-info', 'BusinessInfo', { lang: /<div class="v2-lang"[\s\S]*?<\/div>(?=\n  <div class="v2-top-actions")/, langProps: 'className="v2-lang" withTitles', css: ['tailwind.css', 'brand.css', 'brand-v2.css'] });
page('drive-info', 'DriveInfo', { lang: /<span class="lang"[\s\S]*?<\/span>/, langProps: 'as="span" className="lang"', css: ['site.css'] });
