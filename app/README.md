# TyranoScript UI Designer — app

Browser app that visually lays out the four scenario-defined UI screens
(`title` / `cg` / `replay` / `config`) and regenerates their `.ks` files.
See `../docs/DESIGN.md` for the authoritative spec.

## Run

The app uses native ES modules and `fetch`es the config template, so it must be
served over HTTP (not opened as `file://`):

```
# any static server rooted at app/ works, e.g.
npx serve app        # or: python -m http.server -d app 8799
```

Open `http://localhost:<port>/index.html`.

- **プロジェクトを開く** — pick a TyranoScript project root (Chromium; File System
  Access API). Reads existing `.ks` + images and pre-populates the editor.
- **フォルダ読込** — Firefox/Safari fallback (`<input webkitdirectory>`, read-only).
- Edit: drag sprites on the stage; config uses the parametric panel
  (startX/gap/muteX/rowY/btnW·H/skip/back) that re-lays-out all 42 grid buttons live.
- **解像度 (W×H)** — the header field sets the logical game resolution the editor
  stage uses. It defaults to 1280×720 and is **auto-read** from the opened project's
  `data/system/Config.tjs` (`scWidth`/`scHeight`); the stage resizes to that coordinate
  space so `x=`/`y=` are authored in the right units. Note the .tjs convention (per the
  engine's `kag.parser.js` `compileConfig`): a setting is **live only on a line whose
  first char is `;`** — the leading `;` is the *enable* marker, **not** a comment; `//`
  is the comment marker; a line without a leading `;` is ignored. So `;scWidth = 2560;`
  is active; `scWidth = 2560;` (no `;`) is not. If neither is set live, the editor falls
  back to 1280×720. This is **read-only** — the resolution is never written back (engine
  config is out of scope; edit `Config.tjs` yourself to actually change the game
  resolution).
  Note: changing resolution does **not** rescale existing `.ks` coordinates or assets —
  button graphics render at natural px, so a higher resolution needs correspondingly-
  placed coords + higher-res art (the background fills the screen via
  `background-size:100% 100%` regardless).
- **アセット差し替え** — the tray lists every image the current screen references
  (title: bg + button graphic/enterimg; config: the fixed §3.4 set; cg/replay: bg,
  label, close, grid cells). Click or drag-drop an image onto a slot to replace it —
  the canvas updates live and the export keeps the **fixed target filename** (DESIGN
  §3.4: replace content, not name). Dropping a file whose extension differs from the
  fixed name (e.g. `.jpg` onto `c_btn.gif`) is flagged with a ⚠ warning but still
  embedded under the fixed name. `↺` reverts a replacement.
- **アセット追加** — beyond the fixed slots, drop new images into an arbitrary
  root-relative directory (defaults per screen, e.g. `data/image/title`); they list in a
  separate tray (`✕` removes) and export / write back alongside replacements.
- **プロジェクト画像を差し替え** — a browser over *every* image in the opened
  project (`proj.images`), including engine-side art the four scenario screens
  never reference — e.g. the save/load backgrounds under `tyrano/images/system/`
  (`saveslot.png`, `bg_base.png`, `label_load.png`, …). Filter by path, then click
  or drag-drop to swap the bytes **in place** (keeps the file's own path/filename).
  This is pure re-skin: no `.ks`/CSS/layout is generated for these files, so it
  stays inside the "replace content, not name" boundary. Reuses the same override
  map + write-back as the fixed slots. Requires a project opened via the picker
  (or フォルダ読込).
- **ZIP書き出し** — download regenerated `.ks` under `data/scenario/` **plus every
  replaced image at its `data/image/**` path**.
- **直接書き戻し** — write the four `.ks` and all replaced images straight back into
  the project (Chromium).

## Source layout

| File | Role |
|---|---|
| `src/models.js` | Model factories + `computeConfigX` (DESIGN §2/§3.3) |
| `src/emit.js` | KsEmitter — full-regen title/cg/replay, template-regen config |
| `src/parse.js` | KsParser — pre-populate models from existing `.ks` (DESIGN §5) |
| `src/templates/config.template.ks` | Verbatim config.ks with `{{…}}` slots for block ② + skip/back + img_path |
| `src/project.js` | ProjectIO — dir picker / FileList read, path resolution, write-back |
| `src/zip.js` | Dependency-free STORE zip writer |
| `index.html` | UI: canvas editor, inspector, config parametric panel, live preview |

## Correctness

The emitter/parser are isomorphic (run in Node too) and covered by two checks:

```
node tools/selftest.mjs                          # parse↔emit round-trip + DESIGN §6 acceptance
node tools/template-diff.mjs                      # emit(parse(stock)) reproduces the template layout
cd tools/verify && npm install && npm run verify  # boots the engine headless, asserts rendered px
```

`tools/emit.mjs --out=<scenario dir> [--config=model.json]` regenerates `.ks` from a
model — the generator half of the verify debug loop (DESIGN §6.1).
