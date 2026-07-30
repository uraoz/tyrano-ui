#!/usr/bin/env node
// Bundles app/index.html + app/src/*.js + app/src/templates/* into ONE
// self-contained HTML file that opens directly via file:// (no server, no
// fetch, no ES module graph).
//
// Why this exists: app/index.html is native ESM — its <script type="module">
// `import`s app/src/*.js, and boot() `fetch()`es the config/system-screen
// templates. Both require http(s); browsers refuse `fetch()` (and, in
// Chrome, module `import`) against file:// URLs. That's fine for local dev
// (`npx serve app`) but not for handing someone a single file.
//
// Approach: each app/src/*.js module is wrapped in its own IIFE (assigned to
// a `__mod_*` const) rather than flattened into one scope — flattening would
// collide (e.g. emit.js and parse.js each declare their own top-level
// `SYS_LABEL_CLASS`). `import {a,b} from '.../x.js'` becomes
// `const {a,b} = __mod_x;`, and `export <decl>` becomes `<decl>` plus an
// entry in that module's returned `{ ... }` object — i.e. a minimal,
// special-cased (not general-purpose) ESM-to-IIFE transform good for exactly
// the import/export shapes this repo's five src files use. Templates are
// embedded as JS string literals keyed by the same `templateUrl` strings the
// SCREENS registry already uses, so boot() only needs its fetch() call
// swapped for a TEMPLATES[] lookup — no other index.html change.
//
// Usage: node tools/build.mjs [--out=app/dist/index.html]
//
// Verify the output actually boots (no console errors, templates present,
// screens render) with a headless open — see tools/verify's playwright
// install, or just open the file in a browser and check the console.

import { readFile, writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(HERE, '..');
const APP = path.join(ROOT, 'app');
const SRC = path.join(APP, 'src');

const MODULE_ORDER = ['models', 'emit', 'parse', 'project', 'zip']; // dependency order
const MODULE_VAR = Object.fromEntries(MODULE_ORDER.map((k) => [k, `__mod_${k}`]));

// `import { a, b } from '.../name.js'` -> `const {a, b} = __mod_name;`
// Matches both './name.js' (used inside app/src/*.js) and './src/name.js'
// (used from app/index.html) — only the basename is looked up.
function rewriteImports(src, label) {
  return src.replace(/import\s*\{([^}]*)\}\s*from\s*['"]([^'"]+)['"]\s*;?/g, (whole, names, from) => {
    const base = path.basename(from, '.js');
    const modVar = MODULE_VAR[base];
    if (!modVar) throw new Error(`build.mjs: unresolved import "${from}" in ${label} (${whole})`);
    return `const {${names}} = ${modVar};`;
  });
}

// Strips `export` off the top-level declaration forms actually used in
// app/src/*.js (function/async function/class/const/let) and records the
// exported names. Any other export form throws rather than silently
// dropping something — this is a special-cased transform, not a real parser.
function stripExports(src, label) {
  if (/export\s+default\b/.test(src)) throw new Error(`build.mjs: ${label}: "export default" is not supported`);
  if (/export\s*\{/.test(src)) throw new Error(`build.mjs: ${label}: "export { ... }" list form is not supported`);
  const exported = [];
  const strip = (re) => (body) => body.replace(re, (whole, name) => {
    exported.push(name);
    return whole.replace(/^export\s+/, '');
  });
  let body = src;
  body = strip(/export\s+(?:async\s+function|function|class)\s+([\w$]+)/g)(body);
  body = strip(/export\s+(?:const|let)\s+([\w$]+)/g)(body);
  return { body, exported };
}

function wrapModule(key, rawSrc) {
  const noImports = rewriteImports(rawSrc, `${key}.js`);
  const { body, exported } = stripExports(noImports, `${key}.js`);
  if (!exported.length) throw new Error(`build.mjs: ${key}.js yielded no exports — did its export style change?`);
  return `// ---- src/${key}.js ----\nconst ${MODULE_VAR[key]} = (function () {\n${body}\nreturn { ${exported.join(', ')} };\n})();\n`;
}

const TEMPLATE_FILES = [
  './src/templates/config.template.ks',
  './src/templates/menu.template.html',
  './src/templates/save.template.html',
  './src/templates/load.template.html',
  './src/templates/backlog.template.html',
];

// JSON.stringify does not escape "<", so a template containing a literal
// "</script" (menu/save/load/backlog.template.html each carry the stock
// hover <script>) would prematurely close the OUTER <script> tag once
// embedded — the HTML tokenizer looks for "</script" regardless of it being
// inside a JS string literal. Escaping every "<" as < sidesteps that
// (and any other tag-like sequence) while still round-tripping to the exact
// original string at runtime.
function jsonForScript(value) {
  return JSON.stringify(value).replace(/</g, '\\u003C');
}

async function buildTemplatesConst() {
  const entries = await Promise.all(TEMPLATE_FILES.map(async (rel) => {
    const text = await readFile(path.join(APP, rel), 'utf8');
    return `  ${jsonForScript(rel)}: ${jsonForScript(text)},`;
  }));
  return `// Inlined templates, keyed by the same templateUrl strings the SCREENS\n// registry uses — see the fetch()->lookup swap below.\nconst TEMPLATES = {\n${entries.join('\n')}\n};\n`;
}

async function main() {
  const outArg = process.argv.slice(2).find((a) => a.startsWith('--out='));
  const outPath = path.resolve(ROOT, outArg ? outArg.slice('--out='.length) : 'app/dist/index.html');

  const html = await readFile(path.join(APP, 'index.html'), 'utf8');
  const scriptRe = /<script type="module">\n([\s\S]*?)\n<\/script>/;
  const scriptMatch = scriptRe.exec(html);
  if (!scriptMatch) throw new Error('build.mjs: could not find the <script type="module"> block in app/index.html');
  const [whole, mainScript] = scriptMatch;

  const modulesSrc = [];
  for (const key of MODULE_ORDER) {
    const raw = await readFile(path.join(SRC, `${key}.js`), 'utf8');
    modulesSrc.push(wrapModule(key, raw));
  }

  const templatesConst = await buildTemplatesConst();

  const inlinedMain = rewriteImports(mainScript, 'index.html');
  if (inlinedMain === mainScript) throw new Error('build.mjs: no import lines rewritten in index.html — did its script change shape?');

  const fetchLoop = 'if (sc.templateUrl) sc.template = await (await fetch(sc.templateUrl)).text();';
  if (!inlinedMain.includes(fetchLoop)) throw new Error('build.mjs: expected fetch()-based template loader not found in boot() — did index.html change?');
  const finalMain = inlinedMain.replace(fetchLoop, 'if (sc.templateUrl) sc.template = TEMPLATES[sc.templateUrl];');

  const bundledScript = [
    '// ==== single-file build — generated by tools/build.mjs, do not hand-edit ====',
    ...modulesSrc,
    templatesConst,
    '// ---- index.html app code ----',
    finalMain,
  ].join('\n');

  const outHtml = html.slice(0, scriptMatch.index) + '<script>\n' + bundledScript + '\n</script>' + html.slice(scriptMatch.index + whole.length);

  await mkdir(path.dirname(outPath), { recursive: true });
  await writeFile(outPath, outHtml, 'utf8');
  console.log(`wrote ${path.relative(ROOT, outPath)} (${outHtml.length.toLocaleString()} bytes) — open directly via file://, no server needed`);
}

main().catch((e) => { console.error(e); process.exit(1); });
