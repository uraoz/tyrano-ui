#!/usr/bin/env node
// Emitter/parser smoke test (no browser). Round-trips the stock project through
// parse -> model -> emit and asserts key invariants + the DESIGN §6 acceptance
// checks. Complements tools/verify (which checks rendered geometry in a real engine).
//
//   node tools/selftest.mjs

import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';

import { defaultTitleModel, defaultCgModel, defaultReplayModel, defaultConfigModel, defaultMenuScreenModel, defaultSysScreenModel, computeConfigX } from '../app/src/models.js';
import { emitTitle, emitConfig, emitCg, emitReplay, emitSysScreen } from '../app/src/emit.js';
import { parseTitle, parseConfig, parseCg, parseReplay, parseSysScreen } from '../app/src/parse.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(HERE, '..', 'tyranoscript_v603b');
const SCEN = path.join(ROOT, 'data', 'scenario');
const TEMPLATE = path.join(HERE, '..', 'app', 'src', 'templates', 'config.template.ks');
const TPL_DIR = path.join(HERE, '..', 'app', 'src', 'templates');

let fails = 0;
const ok = (cond, msg) => { console.log(`${cond ? '✓' : '✗'} ${msg}`); if (!cond) fails++; };

const read = (f) => readFile(path.join(SCEN, f), 'utf8');

async function main() {
  const template = await readFile(TEMPLATE, 'utf8');

  // --- title: parse stock -> re-emit -> re-parse, values stable ---
  const t0 = parseTitle(await read('title.ks'));
  ok(t0.buttons.length === 5, `title: parsed 5 buttons (got ${t0.buttons.length})`);
  ok(t0.buttons[0].route.kind === 'target' && t0.buttons[0].route.value === 'gamestart', 'title: btn0 -> target gamestart');
  ok(t0.buttons[1].route.kind === 'role' && t0.buttons[1].route.value === 'load', 'title: btn1 -> role load');
  ok(t0.buttons[4].route.kind === 'role' && t0.buttons[4].route.storage === 'config.ks', 'title: btn4 -> sleepgame+config.ks');
  const t1 = parseTitle(emitTitle(t0));
  ok(JSON.stringify(t0.buttons) === JSON.stringify(t1.buttons), 'title: parse->emit->parse is stable');

  // --- config: parse stock derives the default parametric surface ---
  const c0 = parseConfig(await read('config.ks'));
  const cd = defaultConfigModel();
  ok(c0.muteX === cd.muteX && c0.startX === cd.startX && c0.gap === cd.gap, `config: muteX/startX/gap = ${c0.muteX}/${c0.startX}/${c0.gap}`);
  ok(JSON.stringify(c0.rowY) === JSON.stringify(cd.rowY), 'config: rowY matches stock');
  ok(c0.skip.offX === 400 && c0.skip.w === 170 && c0.back.x === 1160, 'config: skip/back coords parsed');

  // --- config emit acceptance checks (DESIGN §6) ---
  const cfg = emitConfig(c0, template);
  const cx = computeConfigX(c0);
  ok(cx.length === 11, `config: config_x has 11 entries`);
  ok(cfg.includes(`[${cx.join(', ')}]`), 'config: emitted config_x array present');
  const noBom = cfg.charCodeAt(0) !== 0xFEFF;
  ok(noBom, 'config: no UTF-8 BOM');
  // no duplicate buttons: each name= appears once
  const names = [...cfg.matchAll(/name="([^"]+)"/g)].map((m) => m[1]);
  ok(new Set(names).size === names.length, `config: no duplicate name= (${names.length} buttons)`);
  // Each four-column group (bgmvol/sevol/ch/auto) must have a reset selector
  // $(".grp") and a dynamic highlight selector $(".grp_"+tf...). Per-value classes
  // (bgmvol_10 …) are selected dynamically, so we check the group, not each literal.
  const groups = [...new Set(names.flatMap((n) => n.split(',')).filter((n) => /_/.test(n) && !/^unread/.test(n) && !/_img_/.test(n)).map((n) => n.replace(/_[^_]+$/, '')))];
  const badGroup = groups.filter((g) => !cfg.includes(`$(".${g}")`) || !cfg.includes(`$(".${g}_"`));
  ok(badGroup.length === 0, `config: every column group has reset+highlight selectors (bad: ${badGroup.join(',') || 'none'})`);
  // no leftover template placeholders
  ok(!/\{\{\w+\}\}/.test(cfg), 'config: no unresolved template placeholders');

  // --- cg / replay round-trip ---
  const cg = parseCg(await read('cg.ks'));
  ok(cg.close.x === 1150 && cg.close.y === 40, 'cg: close button parsed (1150,40)');
  ok(/label_cg\.png/.test(cg.label.img), 'cg: label image parsed');
  ok(emitCg(cg).includes('[cg_image_button'), 'cg: emit contains grid macro calls');
  // stock cells must be the REAL ones, not the model defaults (regression: parse used to
  // discard them). Stock cg.ks: a 3-image CG then a single-image CG.
  ok(cg.cells.length === 2 && cg.cells[0].graphic === 'rouka.jpg,room.jpg,title.png' && cg.cells[1].graphic === 'room.jpg',
    `cg: stock cells parsed verbatim (got ${JSON.stringify(cg.cells)})`);
  const rp = parseReplay(await read('replay.ks'));
  ok(/label_recollection\.png/.test(rp.label.img), 'replay: label image parsed');
  ok(emitReplay(rp).includes('[replay_image_button'), 'replay: emit contains grid macro calls');
  ok(rp.cells.length === 2 && rp.cells[0].name === 'replay1' && rp.cells[0].graphic === 'cat.jpg' && rp.cells[1].name === 'replay2',
    `replay: stock cells+names parsed verbatim (got ${JSON.stringify(rp.cells)})`);

  // --- cells round-trip: an N-cell multi-row grid survives emit->parse (count, content,
  // and inferred cols/gapX/gapY). Exercises the grid-geometry inference on >1 row. ---
  const grid8 = { ...cg.grid, cols: 6, gapX: 30, gapY: 30, w: 160, h: 140, top: 130, left: 60 };
  const cells8 = Array.from({ length: 8 }, (_, i) => ({ graphic: `cg${i}.jpg,alt${i}.jpg` }));
  const rt = parseCg(emitCg({ ...cg, grid: grid8, cells: cells8 }));
  ok(JSON.stringify(rt.cells) === JSON.stringify(cells8), `cg: 8-cell multi-row cells round-trip (got ${rt.cells.length})`);
  ok(rt.grid.cols === 6 && rt.grid.gapX === 30 && rt.grid.gapY === 30, `cg: grid geometry inferred from cells (cols=${rt.grid.cols} gapX=${rt.grid.gapX} gapY=${rt.grid.gapY})`);

  // --- parse report: stock parses CLEAN (no fallback warnings); garbled input
  // warns about what a write-back would normalize or silently drop. The report
  // is a side channel — the returned model must stay identical with/without it. ---
  const rep = (fn, text) => { const r = []; fn(text, r); return r; };
  const [titleText, configText] = await Promise.all([read('title.ks'), read('config.ks')]);
  ok(rep(parseTitle, titleText).length === 0, 'report: stock title.ks parses clean');
  ok(rep(parseConfig, configText).length === 0, 'report: stock config.ks parses clean');
  ok(rep(parseCg, await read('cg.ks')).length === 0, 'report: stock cg.ks parses clean');
  ok(rep(parseReplay, await read('replay.ks')).length === 0, 'report: stock replay.ks parses clean');
  ok(rep(parseTitle, '*start\n[s]').length > 0, 'report: button-less title warns (whole-screen default)');
  const crooked = configText.replace(/tf\.config_x\s*=\s*\[[^\]]*\]/,
    'tf.config_x = [1040, 400, 460, 508, 562, 616, 670, 724, 778, 832, 886]');
  ok(rep(parseConfig, crooked).some((w) => w.includes('不均一')), 'report: non-uniform config_x warns of normalization');
  // 4th cell moved off-grid → a uniform re-emit would relocate it → must warn
  const irrCg = emitCg({ ...cg, grid: grid8, cells: cells8.slice(0, 4) }).replace('x=630 y=130', 'x=999 y=130');
  ok(rep(parseCg, irrCg).some((w) => w.includes('正規化')), 'report: irregular cg grid warns of normalization');
  const nameless = emitReplay({ ...rp, cells: [{ graphic: 'a.jpg' }] });
  ok(rep(parseReplay, nameless).some((w) => w.includes('name')), 'report: replay cell without name= warns');

  // --- model invariant (CLAUDE.md「Model invariants」/ todo #3): models are pure
  // JSON — a JSON round-trip must be lossless (no functions / undefined fields /
  // class instances / DOM refs; runtime state like the selection preview lives
  // outside the models). Checked for every default factory AND stock-parsed model. ---
  const jsonPure = {
    'default title': defaultTitleModel(), 'default cg': defaultCgModel(),
    'default replay': defaultReplayModel(), 'default config': defaultConfigModel(),
    'default menu(sys)': defaultMenuScreenModel(),
    'default save(sys)': defaultSysScreenModel('save'),
    'default backlog(sys)': defaultSysScreenModel('backlog'),
    'stock title': t0, 'stock config': c0, 'stock cg': cg, 'stock replay': rp,
  };
  for (const [name, m] of Object.entries(jsonPure))
    ok(isDeepStrictEqual(JSON.parse(JSON.stringify(m)), m), `pure-json: ${name} model survives a JSON round-trip`);

  // --- save/load/backlog(sys) PoC: stock->defaults, emit->parse round-trip ---
  for (const kind of ['save', 'load', 'backlog']) {
    const tpl = await readFile(path.join(TPL_DIR, `${kind}.template.html`), 'utf8');
    const stock = await readFile(path.join(ROOT, 'tyrano', 'html', `${kind}.html`), 'utf8');
    ok(JSON.stringify(parseSysScreen(stock, kind)) === JSON.stringify(defaultSysScreenModel(kind)),
      `${kind}: stock (no override block) parses to defaults`);
    const s0 = defaultSysScreenModel(kind);
    s0.label.x = 12; s0.close.right = 7; s0.arrowUp.left = 100; s0.arrowDown.top = 22;
    if (kind === 'backlog') s0.log.top = 99; else s0.list.top = 88;
    const out = emitSysScreen(s0, tpl);
    ok(!/\{\{\w+\}\}/.test(out), `${kind}: no unresolved template placeholders`);
    ok(out.includes(`#menu_${kind}_wrapper`) && !out.includes('!important'),
      `${kind}: style scoped to wrapper id (no !important)`);
    ok(JSON.stringify(parseSysScreen(out, kind)) === JSON.stringify(s0),
      `${kind}: emit->parse round-trip is stable`);
  }

  console.log(fails === 0 ? '\n✅ selftest PASS' : `\n❌ selftest FAIL (${fails})`);
  process.exit(fails === 0 ? 0 : 1);
}

main().catch((e) => { console.error(e); process.exit(2); });
