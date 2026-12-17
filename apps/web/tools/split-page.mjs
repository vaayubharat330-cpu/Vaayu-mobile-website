// Splits a page's single big main.jsx into component files:
//   components/<Name>.jsx  one per top-level component
//   core.jsx               shared helpers, constants and setup
//   main.jsx               imports and the code that starts the page
// Usage: node tools/split-page.mjs src/pages/<page>
import fs from 'node:fs';
import path from 'node:path';
import { parse } from '@babel/parser';

const dir = path.resolve(process.argv[2]);
const srcFile = path.join(dir, 'main.jsx');
const code = fs.readFileSync(srcFile, 'utf8');
fs.writeFileSync(path.join(dir, 'main.original.jsx.txt'), code);
const ast = parse(code, { sourceType: 'module', plugins: ['jsx'], attachComment: true });
const body = ast.program.body;

const patNames = (p, out = []) => {
  if (!p) return out;
  if (p.type === 'Identifier') out.push(p.name);
  else if (p.type === 'ObjectPattern') p.properties.forEach(x => patNames(x.type === 'RestElement' ? x.argument : x.value, out));
  else if (p.type === 'ArrayPattern') p.elements.forEach(x => patNames(x, out));
  else if (p.type === 'AssignmentPattern') patNames(p.left, out);
  else if (p.type === 'RestElement') patNames(p.argument, out);
  return out;
};
const declared = s => {
  if (s.type === 'FunctionDeclaration' || s.type === 'ClassDeclaration') return [s.id.name];
  if (s.type === 'VariableDeclaration') return s.declarations.flatMap(d => patNames(d.id));
  return [];
};
const walk = (n, f) => {
  if (!n || typeof n.type !== 'string') return;
  f(n);
  for (const k of Object.keys(n)) {
    if (k === 'loc' || k === 'leadingComments' || k === 'trailingComments' || k === 'innerComments') continue;
    const v = n[k];
    if (Array.isArray(v)) v.forEach(c => walk(c, f)); else if (v && typeof v.type === 'string') walk(v, f);
  }
};
const refs = s => {
  const set = new Set(); const assigned = new Set(); const assigns = [];
  walk(s, n => {
    if (n.type === 'AssignmentExpression' && n.operator === '=' && n.left.type === 'Identifier') assigns.push(n);
    if (n.type === 'Identifier') set.add(n.name);
    else if (n.type === 'JSXIdentifier' && /^[A-Z]/.test(n.name)) set.add(n.name);
    else if (n.type === 'AssignmentExpression' && n.left.type === 'Identifier') assigned.add(n.left.name);
    else if (n.type === 'UpdateExpression' && n.argument.type === 'Identifier') assigned.add(n.argument.name);
  });
  return { set, assigned, assigns };
};
const hasJsx = s => { let j = false; walk(s, n => { if (n.type.startsWith('JSX')) j = true; }); return j; };

const imports = body.filter(s => s.type === 'ImportDeclaration');
const stmts = body.filter(s => s.type !== 'ImportDeclaration');
const isComponentShape = s => {
  const names = declared(s);
  if (names.length !== 1) return false;
  const n = names[0];
  if (!/^[A-Z]/.test(n) || !/[a-z]/.test(n)) return false;
  if (s.type === 'FunctionDeclaration' || s.type === 'ClassDeclaration') return true;
  const init = s.declarations[0].init;
  return !!init && ['ArrowFunctionExpression', 'FunctionExpression', 'CallExpression'].includes(init.type);
};
const info = stmts.map((s, i) => ({ s, i, names: declared(s), ...refs(s), comp: isComponentShape(s), home: null }));
const homeOf = new Map(); // name -> info
info.forEach(x => x.names.forEach(n => homeOf.set(n, x)));
// Top-level variables that get reassigned (let/var) must stay with the code that assigns them.
const mutable = new Set();
info.forEach(x => { if (x.s.type === 'VariableDeclaration' && x.s.kind !== 'const') x.names.forEach(n => mutable.add(n)); });

const setter = n => 'set' + n[0].toUpperCase() + n.slice(1);
info.forEach(x => {
  x.edits = [];
  for (const a of x.assigns) {
    if (!mutable.has(a.left.name) || x.names.includes(a.left.name)) continue;
    x.edits.push({ start: a.start, end: a.end, rep: `${setter(a.left.name)}(${code.slice(a.right.start, a.right.end)})` });
    x.set.add(setter(a.left.name));
  }
  // assignments that are now calls to the setter no longer count as assigning the variable
  const left = new Set(x.assigns.filter(a => x.edits.some(e => e.start === a.start)).map(a => a.left.name));
  let still = false;
  walk(x.s, n => { if (n.type === 'AssignmentExpression' && n.left.type === 'Identifier' && mutable.has(n.left.name) && !x.edits.some(e => e.start === n.start)) still = true; if (n.type === 'UpdateExpression' && n.argument.type === 'Identifier' && mutable.has(n.argument.name)) still = true; });
  x.assigned = still ? x.assigned : new Set();
});
info.forEach(x => { x.names.filter(n => mutable.has(n)).forEach(n => homeOf.set(setter(n), x)); });
info.forEach(x => { x.home = x.comp ? 'component' : 'core'; });
// A statement that assigns a top-level variable lives in core, together with that variable.
info.forEach(x => { for (const a of x.assigned) if (mutable.has(a) && homeOf.has(a)) { x.home = 'core'; x.pinned = true; } });
let changed = true;
while (changed) {
  changed = false;
  for (const x of info) {
    if (x.home !== 'core' || x.pinned) continue;
    for (const r of x.set) {
      const h = homeOf.get(r);
      if (h && h !== x && (h.home === 'component' || h.home === 'main')) { x.home = 'main'; changed = true; break; }
    }
  }
}
// Components that assign shared variables stay in core.
// Expression statements that render the page stay in main (handled above through component references).

const nameHome = n => { const h = homeOf.get(n); return h ? (h.home === 'component' ? 'c:' + n : h.home) : null; };
const sliceEdited = (x, start, end) => {
  let out = ''; let pos = start;
  for (const e of [...(x.edits || [])].sort((a, b) => a.start - b.start)) {
    if (e.start < pos || e.end > end) continue;
    out += code.slice(pos, e.start) + e.rep; pos = e.end;
  }
  return out + code.slice(pos, end);
};
const text = x => {
  const s = x.s; const start = s.leadingComments && s.leadingComments.length ? s.leadingComments[0].start : s.start;
  return sliceEdited(x, start, s.end);
};
const exportable = x => (x.s.type === 'FunctionDeclaration' || x.s.type === 'ClassDeclaration' || x.s.type === 'VariableDeclaration');
const withExport = x => exportable(x) ? 'export ' + text(x).replace(/^(\s*(\/\/[^\n]*\n|\/\*[\s\S]*?\*\/\s*)*)/, '$1export ').replace(/export export /, 'export ') : text(x);
const exportText = x => {
  if (!exportable(x)) return text(x);
  const s = x.s; const start = s.leadingComments && s.leadingComments.length ? s.leadingComments[0].start : s.start;
  return code.slice(start, s.start) + 'export ' + sliceEdited(x, s.start, s.end);
};

const importsFor = (x, fromDir) => {
  const byFile = new Map();
  for (const r of x.set) {
    const h = homeOf.get(r); if (!h || h === x) continue;
    // A name declared locally inside the statement can shadow an outer one; over-importing is harmless.
    let file = h.home === 'component' ? (fromDir === 'components' ? `./${r}.jsx` : `./components/${r}.jsx`) : h.home === 'core' ? (fromDir === 'components' ? '../core.jsx' : './core.jsx') : (fromDir === 'components' ? '../main.jsx' : null);
    if (!file) continue;
    (byFile.get(file) || byFile.set(file, new Set()).get(file)).add(r);
  }
  return [...byFile].map(([f, names]) => `import { ${[...names].sort().join(', ')} } from '${f}';`).join('\n');
};

fs.mkdirSync(path.join(dir, 'components'), { recursive: true });
const report = { components: 0, core: 0, main: 0 };
const coreParts = [], mainParts = [];
for (const x of info) {
  if (x.home === 'component') {
    const n = x.names[0];
    const head = `import React from 'react';\n${importsFor(x, 'components')}\n\n`;
    fs.writeFileSync(path.join(dir, 'components', n + '.jsx'), head + exportText(x) + '\n');
    report.components++;
  } else if (x.home === 'core') { coreParts.push(x); report.core++; }
  else { mainParts.push(x); report.main++; }
}
// core.jsx
const coreImportsSet = new Map();
const coreBody = coreParts.map(x => exportText(x) + x.names.filter(n => mutable.has(n)).map(n => `\nexport function ${setter(n)}(v) { ${n} = v; return v; }`).join('')).join('\n\n');
let coreImports = new Set();
for (const x of coreParts) importsFor(x, 'core').split('\n').filter(Boolean).forEach(l => coreImports.add(l));
// Merge imports per file
const merge = lines => { const m = new Map(); lines.forEach(l => { const mm = l.match(/import \{ (.*) \} from '(.*)';/); if (mm) { (m.get(mm[2]) || m.set(mm[2], new Set()).get(mm[2])); mm[1].split(', ').forEach(n => m.get(mm[2]).add(n)); } }); return [...m].map(([f, s]) => `import { ${[...s].sort().join(', ')} } from '${f}';`).join('\n'); };
fs.writeFileSync(path.join(dir, 'core.jsx'), `import React from 'react';\n${merge([...coreImports])}\n\n${coreBody}\n`);
// main.jsx
const headerImports = imports.map(i => code.slice(i.start, i.end)).join('\n');
const mainStatements = mainParts.map(exportText).join('\n\n');
const mainImportLines = new Set();
for (const x of mainParts) importsFor(x, 'main').split('\n').filter(Boolean).forEach(l => mainImportLines.add(l));
// Names that components import from main must be exported (done by exportText). Names used from core by main:
const allCore = new Set(); mainParts.forEach(x => x.set.forEach(r => { const h = homeOf.get(r); if (h && h.home === 'core') allCore.add(r); }));
fs.writeFileSync(path.join(dir, 'main.jsx'), `${headerImports}\nimport './core.jsx';\n${merge([...mainImportLines])}\n\n${mainStatements}\n`);
console.log(path.basename(dir), JSON.stringify(report));
