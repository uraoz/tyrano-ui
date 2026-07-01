#!/usr/bin/env node
// TyranoScript UI layout verifier.
//
// Boots a TyranoScript project in a headless browser, jumps directly to a target
// screen via the engine API (no fragile title clicks), reads the ACTUAL rendered
// pixel position of every button, and asserts it against a model JSON.
//
// This is the deterministic counterpart to eyeballing a screenshot: the whole point
// of the designer is exact x/y, so we check x/y — not a picture. Maps to the §6
// acceptance tests in docs/DESIGN.md.
//
// Usage:
//   node verify.mjs --screen=config [--model=models/config.default.json]
//   node verify.mjs --screen=title  [--model=models/title.default.json]
//   node verify.mjs --screen=all
// Options:
//   --root=<dir>     TyranoScript project root (default: ../../tyranoscript_v603b)
//   --port=<n>       static server port (default: 8788)
//   --tol=<px>       position tolerance in px (default: 1)
//   --headed         run with a visible browser
//   --screenshot     save a PNG of each verified screen next to this script
//   --keep-open      leave the browser open after verifying (implies --headed)

import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { createReadStream, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));

// ---- args ----------------------------------------------------------------
const args = Object.fromEntries(
  process.argv.slice(2).map((a) => {
    const m = a.match(/^--([^=]+)(?:=(.*))?$/);
    return m ? [m[1], m[2] === undefined ? true : m[2]] : [a, true];
  }),
);
const SCREEN = args.screen || 'config';
const ROOT = path.resolve(HERE, args.root || '../../tyranoscript_v603b');
const PORT = Number(args.port || 8788);
const TOL = Number(args.tol ?? 1);
const HEADED = !!args.headed || !!args['keep-open'];

// ---- fixed mappings (docs/DESIGN.md §3.2 — NOT user-editable) -------------
const VOL_MAP = [0, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100]; // config_x index i -> bgmvol_/sevol_{v}
const CH_SPD = [100, 80, 50, 40, 30, 25, 20, 11, 8, 5]; // ch buttons at config_x[1..10]
const AUTO_SPD = [5000, 4500, 4000, 3500, 3000, 2500, 2000, 1300, 800, 500]; // auto buttons at config_x[1..10]

// Selected-state (c_set.png) swap — §3.2 click logic. Click one button per column,
// then assert ONLY it shows c_set.png and the column-mates reset to c_btn. The clicked
// class is also the selected class (e.g. clicking bgmvol_50 sets current_bgm_vol=50,
// which the handler uses to highlight .bgmvol_50). ch/auto highlight by set_*_speed,
// which equals the button's own speed, so the clicked class is again the selected one.
const SELECT_TESTS = [
  { col: 'bgm', click: 'bgmvol_50', members: VOL_MAP.map((v) => `bgmvol_${v}`) },
  { col: 'se', click: 'sevol_30', members: VOL_MAP.map((v) => `sevol_${v}`) },
  { col: 'auto', click: 'auto_2000', members: AUTO_SPD.map((s) => `auto_${s}`) },
  { col: 'ch', click: 'ch_50', members: CH_SPD.map((s) => `ch_${s}`) }, // last: its handler runs a sample-text wait
];

// ---- expected-position builders ------------------------------------------
function buildConfigExpected(m) {
  const cx = [m.muteX];
  for (let i = 1; i <= 10; i++) cx.push(m.startX + (i - 1) * m.gap); // §3.3
  const W = m.btnW, H = m.btnH;
  const c = [];
  VOL_MAP.forEach((v, i) => c.push({ name: `bgm  i=${i} (${v})`, selector: `.bgmvol_${v}`, x: cx[i], y: m.rowY.bgm, w: W, h: H }));
  VOL_MAP.forEach((v, i) => c.push({ name: `se   i=${i} (${v})`, selector: `.sevol_${v}`, x: cx[i], y: m.rowY.se, w: W, h: H }));
  CH_SPD.forEach((spd, idx) => c.push({ name: `ch   i=${idx} (${spd})`, selector: `.ch_${spd}`, x: cx[idx + 1], y: m.rowY.ch, w: W, h: H }));
  AUTO_SPD.forEach((spd, idx) => c.push({ name: `auto i=${idx} (${spd})`, selector: `.auto_${spd}`, x: cx[idx + 1], y: m.rowY.auto, w: W, h: H }));
  c.push({ name: 'skip OFF', selector: '.unread_off', x: m.skip.offX, y: m.skip.offY, w: m.skip.w, h: m.skip.h });
  c.push({ name: 'skip ON', selector: '.unread_on', x: m.skip.onX, y: m.skip.onY, w: m.skip.w, h: m.skip.h });
  c.push({ name: 'back', selector: 'img[src*="c_btn_back.png"]', x: m.back.x, y: m.back.y }); // natural size, no w/h

  // Selection-highlight overlays (set1/set2, §3.4) placed by *load_img. Opt-in: the
  // stock config.ks defines *load_img but never calls it, so only assert when the
  // model declares "overlays": true. Position-only (natural image size, no w/h).
  if (m.overlays) {
    VOL_MAP.forEach((v, i) => c.push({ name: `bgm_img ${i}`, selector: `.bgm_img_${i}`, x: cx[i], y: m.rowY.bgm, overlay: true }));
    VOL_MAP.forEach((v, i) => c.push({ name: `se_img ${i}`, selector: `.se_img_${i}`, x: cx[i], y: m.rowY.se, overlay: true }));
    CH_SPD.forEach((spd, idx) => c.push({ name: `ch_img ${idx + 1}`, selector: `.ch_img_${idx + 1}`, x: cx[idx + 1], y: m.rowY.ch, overlay: true }));
    AUTO_SPD.forEach((spd, idx) => c.push({ name: `auto_img ${idx + 1}`, selector: `.auto_img_${idx + 1}`, x: cx[idx + 1], y: m.rowY.auto, overlay: true }));
  }
  return { storage: 'config.ks', controls: c, meta: { config_x: cx, overlays: !!m.overlays } };
}

function buildTitleExpected(m) {
  const c = m.buttons.map((b, i) => ({
    name: `title btn ${i} (${b.graphic})`,
    selector: `img[src*="${b.graphic}"]`,
    x: b.x,
    y: b.y,
  }));
  return { storage: 'title.ks', controls: c, meta: {} };
}

// ---- tiny static server ---------------------------------------------------
const MIME = {
  '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif',
  '.ks': 'text/plain', '.m4a': 'audio/mp4', '.ogg': 'audio/ogg', '.svg': 'image/svg+xml',
  '.woff': 'font/woff', '.woff2': 'font/woff2', '.ttf': 'font/ttf',
};
function startServer(root, port) {
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      const url = decodeURIComponent(req.url.split('?')[0]);
      let file = path.join(root, url === '/' ? '/index.html' : url);
      if (!file.startsWith(root)) { res.writeHead(403).end(); return; }
      if (!existsSync(file)) { res.writeHead(404).end('not found'); return; }
      // No-cache: each run must see freshly generated .ks/assets.
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
      res.setHeader('Content-Type', MIME[path.extname(file).toLowerCase()] || 'application/octet-stream');
      createReadStream(file).pipe(res);
    });
    server.on('error', reject);
    server.listen(port, '127.0.0.1', () => resolve(server));
  });
}

// ---- verification ---------------------------------------------------------
async function loadPlaywright() {
  try {
    return await import('playwright');
  } catch {
    console.error('\n[verify] Playwright not found. Install it in this folder:\n  cd tools/verify && npm install && npx playwright install chromium\n');
    process.exit(2);
  }
}

async function gotoScreen(page, storage) {
  // Wait until the engine has booted AND settled idle at the title's [s] (its button
  // placed). Jumping before this is racy — the jump can land mid first.ks->title.ks
  // transition and get dropped.
  await page.waitForFunction(
    () => {
      if (!(window.TYRANO?.kag?.ftag?.startTag)) return false;
      if (window.TYRANO?.kag?.stat?.current_scenario !== 'title.ks') return false;
      const t = document.querySelector('img[src*="button_start.png"]');
      return !!t && t.style && t.style.left !== '';
    },
    { timeout: 20000 },
  );
  if (storage !== 'title.ks') {
    await page.evaluate((s) => window.TYRANO.kag.ftag.startTag('jump', { storage: s }), storage);
  }
  // Wait until the target scenario is current AND its buttons are positioned.
  await page.waitForFunction(
    (s) => {
      if (window.TYRANO?.kag?.stat?.current_scenario !== s) return false;
      const probe = s === 'config.ks' ? document.querySelector('.bgmvol_100') : document.querySelector('img[src*="button_start.png"]');
      return !!probe && probe.style && probe.style.left !== '';
    },
    storage,
    { timeout: 20000 },
  );
}

async function readPositions(page, controls) {
  return page.evaluate((ctrls) => {
    return ctrls.map((c) => {
      const el = document.querySelector(c.selector);
      if (!el) return { ...c, found: false };
      const left = parseFloat(el.style.left);
      const top = parseFloat(el.style.top);
      const rect = el.getBoundingClientRect();
      return {
        ...c,
        found: true,
        left: Number.isFinite(left) ? left : null,
        top: Number.isFinite(top) ? top : null,
        rw: Math.round(rect.width),
        rh: Math.round(rect.height),
      };
    });
  }, controls);
}

// Overlays (set1/set2) are placed by the *load_img subroutine, which the stock
// config.ks defines but never calls. Invoke it on demand so overlay layout is
// verifiable; no-op if they're already present (e.g. the project calls it itself).
async function ensureOverlays(page) {
  const has = await page.evaluate(() => { const e = document.querySelector('.bgm_img_0'); return !!e && e.style.left !== ''; });
  if (has) return;
  // jump (not call) — *load_img's trailing [return] would synchronously fail a `call`
  // with no caller frame; jumping to the label runs its [image] placements then no-ops.
  await page.evaluate(() => window.TYRANO.kag.ftag.startTag('jump', { target: '*load_img' }));
  await page.waitForFunction(
    () => { const e = document.querySelector('.bgm_img_0'); return !!e && e.style && e.style.left !== ''; },
    { timeout: 10000 },
  );
}

// Click one button per column and verify the c_set.png selected-state swap (§3.2).
// Runs on a freshly loaded config screen so the starting highlight is deterministic.
async function checkSelection(page) {
  const out = [];
  for (const t of SELECT_TESTS) {
    const clicked = await page.evaluate((cls) => {
      const e = document.querySelector('.' + cls);
      if (!e) return false;
      e.click();
      return true;
    }, t.click);
    if (clicked) {
      await page.waitForFunction(
        (cls) => { const e = document.querySelector('.' + cls); return !!e && /c_set\.png/.test(e.getAttribute('src') || ''); },
        t.click,
        { timeout: 6000 },
      ).catch(() => {});
    }
    const r = await page.evaluate((tt) => {
      const isSet = (el) => /c_set\.png/.test((el && el.getAttribute('src')) || '');
      const sel = document.querySelector('.' + tt.click);
      const stray = tt.members.filter((m) => m !== tt.click && isSet(document.querySelector('.' + m)));
      return { col: tt.col, click: tt.click, found: !!sel, selOk: isSet(sel), stray };
    }, t);
    out.push(r);
  }
  return out;
}

function reportSelection(results) {
  let pass = 0;
  const lines = [];
  for (const r of results) {
    const ok = r.found && r.selOk && r.stray.length === 0;
    if (ok) { pass++; lines.push(`  ✓ ${r.col.padEnd(5)} click ${r.click} → c_set.png, column reset`); continue; }
    const why = !r.found ? `${r.click} NOT FOUND`
      : !r.selOk ? `${r.click} did not become c_set.png`
        : `${r.stray.length} stray c_set on: ${r.stray.join(', ')}`;
    lines.push(`  ✗ ${r.col.padEnd(5)} ${why}`);
  }
  console.log(`\n[config selection]  ${pass}/${results.length} columns select correctly`);
  console.log(lines.join('\n'));
  return pass === results.length;
}

function report(label, results, tol) {
  let pass = 0;
  const lines = [];
  for (const r of results) {
    if (!r.found) { lines.push(`  ✗ ${r.name.padEnd(18)} NOT FOUND  (${r.selector})`); continue; }
    const dx = r.left == null ? NaN : Math.abs(r.left - r.x);
    const dy = r.top == null ? NaN : Math.abs(r.top - r.y);
    const posOk = dx <= tol && dy <= tol;
    const checkSize = r.w != null && r.h != null;
    const dw = checkSize ? Math.abs(r.rw - r.w) : 0;
    const dh = checkSize ? Math.abs(r.rh - r.h) : 0;
    const sizeOk = !checkSize || (dw <= tol && dh <= tol);
    const sizeStr = checkSize ? ` ${r.rw}x${r.rh}` : '';
    if (posOk && sizeOk) { pass++; lines.push(`  ✓ ${r.name.padEnd(18)} (${r.left},${r.top})${sizeStr}`); continue; }
    const why = [];
    if (!posOk) why.push(`pos got (${r.left},${r.top}) exp (${r.x},${r.y})`);
    if (!sizeOk) why.push(`size got ${r.rw}x${r.rh} exp ${r.w}x${r.h}`);
    lines.push(`  ✗ ${r.name.padEnd(18)} ${why.join('  ')}`);
  }
  console.log(`\n[${label}]  ${pass}/${results.length} controls match (tol ±${tol}px)`);
  console.log(lines.join('\n'));
  return pass === results.length;
}

async function main() {
  const { chromium } = await loadPlaywright();
  const indexPath = path.join(ROOT, 'index.html');
  if (!existsSync(indexPath)) {
    console.error(`[verify] No index.html at ${ROOT}. Pass --root=<project dir>.`);
    process.exit(2);
  }

  const screens = SCREEN === 'all' ? ['config', 'title'] : [SCREEN];
  const server = await startServer(ROOT, PORT);
  const base = `http://127.0.0.1:${PORT}/index.html`;
  const browser = await chromium.launch({ headless: !HEADED });
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
  const page = await context.newPage();

  let allOk = true;
  try {
    for (const screen of screens) {
      const modelPath = path.resolve(HERE, args.model || `models/${screen}.default.json`);
      const model = JSON.parse(await readFile(modelPath, 'utf8'));
      const expected = screen === 'config' ? buildConfigExpected(model) : buildTitleExpected(model);

      await page.goto(base, { waitUntil: 'domcontentloaded' });
      await gotoScreen(page, expected.storage);
      if (expected.meta.overlays) await ensureOverlays(page);
      const results = await readPositions(page, expected.controls);
      const ok = report(`${screen}  (model: ${path.relative(HERE, modelPath)})`, results, TOL);
      allOk = allOk && ok;

      if (args.screenshot) {
        const out = path.join(HERE, `verify-${screen}.png`);
        await page.screenshot({ path: out });
        console.log(`  screenshot -> ${path.relative(process.cwd(), out)}`);
      }

      // §3.2 selected-state swap — config only, on by default. Fresh load so the
      // click starts from the deterministic default highlight. Runs last because it
      // mutates button src (and ch's handler triggers a sample-text wait).
      if (screen === 'config' && !args['no-select']) {
        await page.goto(base, { waitUntil: 'domcontentloaded' });
        await gotoScreen(page, 'config.ks');
        const selOk = reportSelection(await checkSelection(page));
        allOk = allOk && selOk;
      }
    }
  } finally {
    if (args['keep-open']) {
      console.log('\n[verify] --keep-open: leaving browser up. Ctrl+C to exit.');
      await new Promise(() => {});
    }
    await browser.close();
    server.close();
  }

  console.log(allOk ? '\n✅ PASS' : '\n❌ FAIL');
  process.exit(allOk ? 0 : 1);
}

main().catch((e) => { console.error(e); process.exit(2); });
