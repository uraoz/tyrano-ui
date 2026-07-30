# TyranoScript UI Designer — app

Browser app that visually lays out the four scenario-defined UI screens
(`title` / `cg` / `replay` / `config`) and regenerates their `.ks` files.
See `../docs/DESIGN.md` for the authoritative spec.

It also edits the in-game default view — the **`game(本編)`** tab (background + message
window + menu button), which regenerates a NEW tool-owned `data/scenario/gamescreen.ks`
(DESIGN §8.5) — and has **PoC editors for the engine's HTML+CSS system screens** —
`menu(sys)`, `save(sys)`, `load(sys)` and `backlog(sys)` tabs (DESIGN §8.4).

## Run

The app uses native ES modules and `fetch`es the config template, so it must be
served over HTTP (not opened as `file://`):

```
# any static server rooted at app/ works, e.g.
npx serve app        # or: python -m http.server -d app 8799
```

Open `http://localhost:<port>/index.html`.

### Single-file build (for `file://` distribution)

`tools/build.mjs` bundles `index.html` + every `src/*.js` module + all five
templates into **one** self-contained HTML file with no `import`/`fetch` left
in it, so it opens directly by double-clicking (`file://`) — no server, no
directory of supporting files to hand someone.

```
node tools/build.mjs [--out=app/dist/index.html]   # or: npm run build (from app/)
```

Each `src/*.js` module is wrapped in its own IIFE rather than flattened into
one scope (flattening would collide — e.g. `emit.js` and `parse.js` each
declare their own top-level `SYS_LABEL_CLASS`); `import`/`export` become
`const {..} = __mod_x` / plain declarations, matching real ESM scoping. The
five templates are embedded as JS string literals keyed by the same
`templateUrl` the `SCREENS` registry already uses, so `boot()`'s only change
is a `TEMPLATES[...]` lookup instead of `fetch()`. This is a small
special-cased transform for exactly this repo's import/export shapes, not a
general bundler — if `app/index.html`'s script structure changes shape (the
`<script type="module">` block, its import lines, or the `fetch()` template
loader), `build.mjs` throws rather than silently producing a broken bundle.
The output is gitignored (`app/dist/`); regenerate it whenever `index.html`
or `src/` changes.

- **プロジェクトを開く** — pick a TyranoScript project root (Chromium; File System
  Access API). Reads existing `.ks` + images and pre-populates the editor.
- **フォルダ読込** — Firefox/Safari fallback (`<input webkitdirectory>`, read-only).
- Edit: drag sprites on the stage; config uses the parametric panel
  (startX/gap/muteX/rowY/btnW·H/skip/back) that re-lays-out all 42 grid buttons live.
- **元に戻す / やり直す** (Ctrl+Z / Ctrl+Y, or Ctrl+Shift+Z) — undo/redo for every
  model edit (drag, scrub, typed field, cell add/delete/reorder, route change, …).
  A drag or scrub gesture is one undo step; the keyboard shortcut is ignored while a
  text field has focus so it doesn't fight that field's own native undo (the toolbar
  buttons still work there). Opening a project resets the history. Asset replacements
  are not model state and are not covered by undo.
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
- **game(本編)** — the screen the player actually plays on: background, message window
  and menu button. Unlike the other `.ks` screens there is no stock file to regenerate:
  the stock writes these tags into `scene1.ks`, i.e. **your story file**, which the tool
  never rewrites. Instead it generates a new, tool-owned `data/scenario/gamescreen.ks`
  that you call from your own scenario with `@call storage="gamescreen.ks"` (the same
  idiom as the stock `@call storage="tyrano.ks"`). It sets the state **at the point you
  call it** — any `[position]` you write later in your script still applies.
  Parametric surface: `[bg]` storage/time; the message window's left/top/width/height
  (drag the box to move it; click it to select and **drag any of the 8 handles to
  resize** — corners and edge midpoints; the numeric fields do the same), the four
  margins, `frame` image / `color` / `opacity`
  (frame and color are mutually exclusive in the engine; opacity pairs with either; all
  empty = your `Config.tjs` defaults), the `chara_name_area` `[ptext]` (on/off + x/y/
  color/size/bold, draggable), `@showmenubutton` / `@hidemenubutton`, and a list of
  **role buttons** (`[button role=…]` — save/load/auto/skip/…; add, reorder, drag, and
  pick from the engine's 12 real roles). The built-in menu button (`.button_menu`) is
  drawn as a **non-draggable ghost**: its position comes only from `Config.tjs`
  (`configLeft`/`configTop`, default screen bottom-right −70px), which the tool does not
  write — use role buttons if you want free placement. Its image
  (`tyrano/images/system/button_menu.png`) is byte-replaceable like any other asset.
  **既存シーンから取り込み** — pick one of your own `data/scenario/*.ks` (tool-owned files
  are excluded from the list) to pre-populate the editor from a project's real look. It
  reads the **initial** window setup only: the `[position]` tags up to the point where the
  script re-lays the window mid-scene (a story typically switches to full-screen novel mode
  and back). The source file is **only read, never written** — output always goes to
  `gamescreen.ks` — and everything the import could not carry over (how many `[position]`
  tags were left behind, a later `@hidemenubutton`, the role buttons taken, …) is listed in
  the 読込時の警告 panel. The import is undoable like any other edit.
- **menu(sys)** *(PoC — the engine's `tyrano/html/menu.html` system screen)* — unlike
  the four `.ks` screens this one is HTML+CSS, so it is regenerated as **menu.html**,
  not `.ks`, and written to `tyrano/html/`. The stock template is kept **verbatim**
  (structure + hover script); the editor only injects a `<style>` block **scoped to
  `#menu_menu_wrapper`**, so the shared `tyrano.css` (reused by save/load/backlog) and
  the engine JS are never touched. Parametric surface: label image `x/y` (absolute →
  drag on canvas), close button `top/right` (float:right → drag), menu-block `top` +
  per-item `gap` (centered flow → form fields). The button column is centered flow, so
  buttons are **byte-swap only, not individually placeable**. Images are the fixed
  `tyrano/images/system/` set (`bg_base.png`, `label_menu.png`, `menu_button_*` +
  their hover `*2.png`), replaced via the asset tray like every other slot. `gap`
  defaults to 26px, which approximates the stock `.menu_item { margin-top: 2% }` at
  1280px width — it is **not** asserted by `tools/verify`.
- **save(sys) / load(sys) / backlog(sys)** *(PoC — the engine's `tyrano/html/{save,load,
  backlog}.html`)* — same fixed-template + scoped-`<style>` approach as menu(sys). Each is
  regenerated **verbatim** with one `{{STYLE}}` slot filled with a block scoped to that
  screen's own wrapper id (`#menu_save_wrapper` / `#menu_load_wrapper` /
  `#menu_backlog_wrapper`), so the shared `tyrano.css` is never touched and the sibling
  screens are unaffected. save.html and load.html are structurally identical (only the
  wrapper id + label class differ); backlog.html swaps the save-data list for a `.log_body`.
  Parametric surface: label image `x/y` (absolute → drag), close button `top/right`
  (float:right → drag), the two scroll arrows `left/top` (absolute → drag), and the
  list/log region `top` (its `margin-top`). The save-data list rows / backlog log body are
  engine-rendered dynamic content, so they're shown as a non-interactive placeholder box
  (position only) and are **not** placeable. Images are the fixed `tyrano/images/system/`
  set (`bg_base.png`, `label_{save,load,backlog}.png`, `menu_button_close.png` + its hover
  `2.png`, `arrow_up.png`, `arrow_down.png`); only the close button is inside `.menu_item`
  so only it gets a hover variant. Not asserted by `tools/verify` (same caveat as menu).
- **読込時の警告** — parse が読めずデフォルトへフォールバックした項目、および
  書き戻しで正規化される内容(不均一な `config_x`、不等間隔の CG グリッド、
  `name` のない回想セル等)をプロジェクトを開いた時にサイドバー先頭へ警告表示
  (該当タブにも ⚠)。full-regen 方式では「読めなかった内容」は書き戻しで消える
  ため、その検出が目的。
- **差分確認** — 開いた時点のファイルと再生成結果の行単位 diff(消える行が −)。
  ヘッダーのボタンで随時閲覧できるほか、**直接書き戻しは必ずこのモーダルで
  内容を確認してから実行**する(ZIP は非破壊なので確認なし)。
- **ZIP書き出し** — download regenerated `.ks` under `data/scenario/` (the four screens
  + `gamescreen.ks`) **plus every replaced image at its `data/image/**` path** (and, when
  the system-screen templates loaded, `tyrano/html/{menu,save,load,backlog}.html`).
- **直接書き戻し** — write the generated `.ks`/`.html` and all replaced images straight
  back into the project (Chromium) — 上記の差分確認を挟む。`gamescreen.ks` は新規作成
  として差分モーダルに出る（既存の物語ファイルは書き換えません）。

## Source layout

| File | Role |
|---|---|
| `src/models.js` | Model factories + `computeConfigX` (DESIGN §2/§3.3) |
| `src/emit.js` | KsEmitter — full-regen title/cg/replay, template-regen config |
| `src/parse.js` | KsParser — pre-populate models from existing `.ks` (DESIGN §5) |
| `src/templates/config.template.ks` | Verbatim config.ks with `{{…}}` slots for block ② + skip/back + img_path |
| `src/templates/menu.template.html` | Verbatim menu.html (PoC) with a single `{{STYLE}}` slot; `emitMenuScreen`/`parseMenuScreen` handle it |
| `src/templates/{save,load,backlog}.template.html` | Verbatim save/load/backlog.html (PoC) with a single `{{STYLE}}` slot; `emitSysScreen`/`parseSysScreen` handle them |
| `src/project.js` | ProjectIO — dir picker / FileList read (`.ks`/`.tjs`/`.html`), path resolution, write-back |
| `src/zip.js` | Dependency-free STORE zip writer |
| `index.html` | UI: canvas editor, inspector, config parametric panel, live preview |

`index.html` is organized around a **screen registry** (`SCREENS`): each screen kind
declares `{ tab, path, defaultModel, parse, emit, templateUrl?, optional?, renderStage,
renderPanel, assetSlots, addDir }` in one object, and the tabs, model init, project
ingest, template loading, stage/panel rendering, asset tray, preview and export all
dispatch through it — adding a screen is one registry entry (plus its render/slot
functions), not edits scattered across the file. Screens with a `templateUrl` need
their fixed template fetched at boot; `optional: true` (the sys-screen PoCs) means
"silently skip in export when the template is missing" while the four `.ks` screens
are always exported (a missing config template makes export fail loudly).

## Correctness

The emitter/parser are isomorphic (run in Node too) and covered by two checks:

```
node tools/selftest.mjs                          # parse↔emit round-trip + DESIGN §6 acceptance
node tools/template-diff.mjs                      # emit(parse(stock)) reproduces the template layout
cd tools/verify && npm install && npm run verify  # boots the engine headless, asserts rendered px
```

`tools/emit.mjs --out=<scenario dir> [--config=model.json]` regenerates `.ks` from a
model — the generator half of the verify debug loop (DESIGN §6.1).
