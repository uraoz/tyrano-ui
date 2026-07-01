#!/usr/bin/env node
// Template-asset diff check: does regenerating the four screens reproduce the STOCK
// template's on-screen layout?
//
// For each of title/config/cg/replay it takes the template project's `.ks`, runs it
// through parse -> model -> emit, then compares the RENDERED geometry of the stock file
// against the regenerated one and asserts they're identical.
//
// The geometry is extracted here by an INDEPENDENT regex scanner (not parse.js), so this
// genuinely cross-checks what the two files put on screen — button/cell x/y/w/h, config_x,
// routing attrs, image paths — rather than trusting the parser. It compares structured
// VALUES (numbers/strings), so the known-benign text noise (trailing blank lines, double
// spaces, the full-width space in the stock config_x) is ignored by design; a real move
// (e.g. a grid cell shifting y=130 -> y=100) fails it.
//
// Complements tools/selftest.mjs (parse/emit invariants) and tools/verify (rendered px in
// a live engine). This one needs no browser and asserts template fidelity specifically.
//
// Usage:
//   node tools/template-diff.mjs [--root=<project dir>]
// Exit 0 = every screen's regenerated layout matches the template. If the template tree
// is absent (it's gitignored) the check SKIPS with exit 0 unless --require is passed.

import { readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { parseTitle, parseConfig, parseCg, parseReplay } from '../app/src/parse.js';
import { emitTitle, emitConfig, emitCg, emitReplay } from '../app/src/emit.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const args = Object.fromEntries(
  process.argv.slice(2).map((a) => {
    const m = a.match(/^--([^=]+)(?:=(.*))?$/);
    return m ? [m[1], m[2] === undefined ? true : m[2]] : [a, true];
  }),
);
const ROOT = path.resolve(HERE, args.root || '../tyranoscript_v603b');
const SCEN = path.join(ROOT, 'data', 'scenario');
const TEMPLATE = path.join(HERE, '..', 'app', 'src', 'templates', 'config.template.ks');

// ---- independent geometry extractor (NOT parse.js) ------------------------

/** attr="v" | attr='v' | attr=bareToken -> map. */
function attrs(inner) {
  const out = {};
  const re = /([\w]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|(\S+))/g;
  let m;
  while ((m = re.exec(inner)) !== null) out[m[1]] = m[2] ?? m[3] ?? m[4];
  return out;
}
const nums = (s) => (s ?? '').split(/[,\s　]+/).map((x) => parseInt(x, 10)).filter(Number.isFinite);
const int = (v) => (v === undefined ? undefined : parseInt(v, 10));
const buttonTags = (t) => [...t.matchAll(/\[button\b([^\]]*)\]/g)].map((m) => attrs(m[1]));

function routeOf(a) {
  if (a.target !== undefined) return `target:${a.target.replace(/^\*/, '')}`;
  if (a.role !== undefined) return a.storage !== undefined ? `role:${a.role}+${a.storage}` : `role:${a.role}`;
  if (a.storage !== undefined) return `storage:${a.storage}`;
  return null;
}

function titleGeom(t) {
  const s = t.search(/\*start\b/);
  const region = s >= 0 ? t.slice(s) : t;
  const e = region.search(/\[s\]/);
  const scoped = e >= 0 ? region.slice(0, e) : region;
  return buttonTags(scoped)
    .filter((a) => a.graphic !== undefined && routeOf(a))
    .map((a) => ({ x: int(a.x), y: int(a.y), graphic: a.graphic, enterimg: a.enterimg ?? '', route: routeOf(a) }));
}

function configGeom(t) {
  const btns = buttonTags(t);
  const off = btns.find((a) => a.name === 'unread_off') ?? {};
  const on = btns.find((a) => a.name === 'unread_on') ?? {};
  const back = btns.find((a) => typeof a.graphic === 'string' && /c_btn_back\.png/.test(a.graphic)) ?? {};
  return {
    config_x: nums(t.match(/tf\.config_x\s*=\s*\[([^\]]*)\]/)?.[1]),
    config_y: {
      bgm: int(t.match(/tf\.config_y_bgm\s*=\s*(\d+)/)?.[1]),
      se: int(t.match(/tf\.config_y_se\s*=\s*(\d+)/)?.[1]),
      ch: int(t.match(/tf\.config_y_ch\s*=\s*(\d+)/)?.[1]),
      auto: int(t.match(/tf\.config_y_auto\s*=\s*(\d+)/)?.[1]),
    },
    btn_w: int(t.match(/tf\.btn_w\s*=\s*(\d+)/)?.[1]),
    btn_h: int(t.match(/tf\.btn_h\s*=\s*(\d+)/)?.[1]),
    img_path: t.match(/tf\.img_path\s*=\s*['"]([^'"]*)['"]/)?.[1],
    skip: {
      off: { x: int(off.x), y: int(off.y), w: int(off.width), h: int(off.height) },
      on: { x: int(on.x), y: int(on.y), w: int(on.width), h: int(on.height) },
    },
    back: { x: int(back.x), y: int(back.y) },
    // guard against reindex/dup: the ordered list of four-column classes
    columns: [...t.matchAll(/name="((?:bgmvol|sevol|ch|auto)_[^",]+)"/g)].map((m) => m[1]),
  };
}

function menuGeom(t, macro) {
  const labelTag = (t.match(/\[image\b[^\]]*\]/g) || []).find((x) => /label_/.test(x));
  const label = labelTag ? attrs(labelTag.replace(/^\[image/, '')) : {};
  const close = buttonTags(t).find((a) => a.target === '*backtitle') ?? {};
  const cells = [...t.matchAll(new RegExp(`\\[${macro}\\b([^\\]]*)\\]`, 'g'))].map((m) => {
    const a = attrs(m[1]);
    return { x: int(a.x), y: int(a.y), w: int(a.width), h: int(a.height), graphic: a.graphic, name: a.name ?? '' };
  });
  return {
    bg: t.match(/\[bg\s+storage\s*=\s*["']([^"']+)["']/)?.[1],
    label: { img: label.storage, x: int(label.left), y: int(label.top) },
    close: { x: int(close.x), y: int(close.y), graphic: close.graphic, enterimg: close.enterimg },
    cells,
  };
}

// ---- diff reporting -------------------------------------------------------

function firstDiff(a, b, trail = '') {
  if (a === b) return null;
  const ta = a && typeof a, tb = b && typeof b;
  if (ta === 'object' && tb === 'object' && a && b) {
    const keys = [...new Set([...Object.keys(a), ...Object.keys(b)])];
    for (const k of keys) {
      const d = firstDiff(a[k], b[k], trail ? `${trail}.${k}` : k);
      if (d) return d;
    }
    return null;
  }
  return { at: trail || '(root)', stock: a, emitted: b };
}

async function main() {
  if (!existsSync(SCEN)) {
    const msg = `[template-diff] template project not found at ${ROOT} (gitignored). `;
    if (args.require) { console.error(msg + 'Pass --root=<project> or drop the runtime in place.'); process.exit(2); }
    console.log(msg + 'SKIP (pass --require to make this a failure).');
    process.exit(0);
  }

  const template = await readFile(TEMPLATE, 'utf8');
  const read = (f) => readFile(path.join(SCEN, f), 'utf8');

  const screens = [
    { name: 'title', extract: titleGeom, regen: (t) => emitTitle(parseTitle(t)) },
    { name: 'config', extract: configGeom, regen: (t) => emitConfig(parseConfig(t), template) },
    { name: 'cg', extract: (t) => menuGeom(t, 'cg_image_button'), regen: (t) => emitCg(parseCg(t)) },
    { name: 'replay', extract: (t) => menuGeom(t, 'replay_image_button'), regen: (t) => emitReplay(parseReplay(t)) },
  ];

  let fails = 0;
  for (const s of screens) {
    const stockText = await read(`${s.name}.ks`);
    const stock = s.extract(stockText);
    const regen = s.extract(s.regen(stockText));
    const diff = firstDiff(stock, regen);
    if (diff) {
      fails++;
      console.log(`✗ ${s.name.padEnd(6)} layout DIVERGES at ${diff.at}: template=${JSON.stringify(diff.stock)} regenerated=${JSON.stringify(diff.emitted)}`);
    } else {
      const detail = s.name === 'config' ? `config_x=[${stock.config_x.join(',')}]`
        : s.name === 'title' ? `${stock.length} buttons`
          : `${stock.cells.length} cells, close(${stock.close.x},${stock.close.y})`;
      console.log(`✓ ${s.name.padEnd(6)} regenerated layout matches template  (${detail})`);
    }
  }

  console.log(fails === 0
    ? '\n✅ template-diff PASS — regenerated .ks reproduce the template layout'
    : `\n❌ template-diff FAIL (${fails} screen(s) diverged)`);
  process.exit(fails === 0 ? 0 : 1);
}

main().catch((e) => { console.error(e); process.exit(2); });
