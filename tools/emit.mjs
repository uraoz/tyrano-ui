#!/usr/bin/env node
// Emit the four .ks files from models into a project scenario directory.
//
// Usage:
//   node tools/emit.mjs --out=<scenario_dir> [--config=model.json] [--title=model.json]
//
// With no model overrides it emits the factory defaults (which reproduce the stock
// look), so it doubles as the debug-loop generator for tools/verify: regenerate into
// a project copy, then `node verify.mjs --root=<copy>` to check rendered geometry.

import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  defaultTitleModel, defaultConfigModel, defaultCgModel, defaultReplayModel,
} from '../app/src/models.js';
import { emitTitle, emitConfig, emitCg, emitReplay } from '../app/src/emit.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const TEMPLATE = path.join(HERE, '..', 'app', 'src', 'templates', 'config.template.ks');

const args = Object.fromEntries(
  process.argv.slice(2).map((a) => {
    const m = a.match(/^--([^=]+)(?:=(.*))?$/);
    return m ? [m[1], m[2] ?? true] : [a, true];
  }),
);

async function loadModel(file, fallback) {
  if (!file) return fallback();
  return JSON.parse(await readFile(path.resolve(file), 'utf8'));
}

async function main() {
  const out = args.out;
  if (!out) { console.error('need --out=<scenario dir>'); process.exit(2); }

  const [title, config, cg, replay, template] = await Promise.all([
    loadModel(args.title, defaultTitleModel),
    loadModel(args.config, defaultConfigModel),
    loadModel(args.cg, defaultCgModel),
    loadModel(args.replay, defaultReplayModel),
    readFile(TEMPLATE, 'utf8'),
  ]);

  const files = {
    'title.ks': emitTitle(title),
    'config.ks': emitConfig(config, template),
    'cg.ks': emitCg(cg),
    'replay.ks': emitReplay(replay),
  };

  for (const [name, text] of Object.entries(files)) {
    // UTF-8, no BOM (DESIGN §6). writeFile defaults to utf8 without BOM.
    await writeFile(path.join(path.resolve(out), name), text, 'utf8');
    console.log(`wrote ${name} (${text.length} bytes)`);
  }
}

main().catch((e) => { console.error(e); process.exit(1); });
