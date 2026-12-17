// One-time migration of legal, register and otp-console: markup becomes a React component, the existing logic
// is kept as an ES module that starts once the component has rendered.
const fs = require('fs'), path = require('path');
const pub = path.join(__dirname, '../backend/public');
const toJsx = h => h
  .replace(/<!--([\s\S]*?)-->/g, (_, c) => `{/*${c}*/}`)
  .replace(/<(img|br|hr|input|meta|link)\b([^>]*?)\s*\/?>/gi, (_, t, a) => `<${t}${a} />`)
  .replace(/\sclass=/g, ' className=').replace(/\sfor=/g, ' htmlFor=').replace(/\stabindex=/g, ' tabIndex=')
  .replace(/\sautocomplete=/g, ' autoComplete=').replace(/\smaxlength=/g, ' maxLength=').replace(/\sinputmode=/g, ' inputMode=')
  .replace(/\srows="(\d+)"/g, ' rows={$1}');
function conv(name, comp, css, extra) {
  const html = fs.readFileSync(path.join(pub, name + '.html'), 'utf8').replace(/\r\n/g, '\n');
  const head = html.match(/<head>([\s\S]*?)<\/head>/)[1].replace(/<link[^>]+href="\/(built\/tailwind|legal|register)\.css"[^>]*>\s*/g, '');
  const bodyTag = html.match(/<body([^>]*)>/)[0];
  const body = html.match(/<body[^>]*>([\s\S]*?)(?:<script src="\/[a-z-]+\.js"( defer)?><\/script>)\s*<\/body>/)[1].trim();
  const dir = path.join(__dirname, 'src/pages', name); fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(__dirname, name + '.html'), `<!DOCTYPE html>\n<html lang="en">\n<head>${head}</head>\n${bodyTag}\n<div id="root"></div>\n<script type="module" src="/src/pages/${name}/main.jsx"></script>\n</body></html>\n`);
  fs.copyFileSync(path.join(pub, name + '.js'), path.join(dir, 'legacy.js'));
  fs.writeFileSync(path.join(dir, comp + '.jsx'), `import React, { useEffect } from 'react';\n\n// The page logic is in legacy.js; it starts once this markup is on screen.\nexport default function ${comp}() {\n  useEffect(() => { import('./legacy.js'); }, []);\n  return (\n    <>\n${toJsx(body)}\n    </>\n  );\n}\n`);
  fs.writeFileSync(path.join(dir, 'main.jsx'), `import React from 'react';\nimport ReactDOM from 'react-dom/client';\n${css.map(c => `import '../../styles/${c}';`).join('\n')}\nimport ${comp} from './${comp}.jsx';\n\nReactDOM.createRoot(document.getElementById('root')).render(<${comp} />);\n`);
  console.log(name, 'ok');
}
conv('legal', 'LegalConsole', ['legal.css']);
conv('register', 'DriverRegistration', ['register.css']);
conv('otp-console', 'OtpConsole', ['tailwind.css']);
