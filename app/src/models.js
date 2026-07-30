// Editor state models + factory defaults.
// Derived from docs/DESIGN.md §2 (title/cg/replay), §3.3–§3.4 (config).
// These defaults reproduce the stock TyranoScript look, so an untouched
// project round-trips (parse -> model -> emit) back to the source layout.

/** TitleModel — docs/DESIGN.md §2.1. One routing attr per button (mutually exclusive). */
export function defaultTitleModel() {
  return {
    bg: 'title.jpg',
    buttons: [
      { x: 135, y: 230, graphic: 'title/button_start.png',  enterimg: 'title/button_start2.png',  route: { kind: 'target',  value: 'gamestart' } },
      { x: 135, y: 320, graphic: 'title/button_load.png',   enterimg: 'title/button_load2.png',   route: { kind: 'role',    value: 'load' } },
      { x: 135, y: 410, graphic: 'title/button_cg.png',     enterimg: 'title/button_cg2.png',     route: { kind: 'storage', value: 'cg.ks' } },
      { x: 135, y: 500, graphic: 'title/button_replay.png', enterimg: 'title/button_replay2.png', route: { kind: 'storage', value: 'replay.ks' } },
      { x: 135, y: 590, graphic: 'title/button_config.png', enterimg: 'title/button_config2.png', route: { kind: 'role', value: 'sleepgame', storage: 'config.ks' } },
    ],
  };
}

/** MenuModel — docs/DESIGN.md §2.2. Shared shape for cg.ks and replay.ks. */
export function defaultCgModel() {
  return {
    kind: 'cg',
    bg: '../../tyrano/images/system/bg_base.png',
    label: { img: 'config/label_cg.png', x: 0, y: 0 },
    close: { x: 1150, y: 40, graphic: 'config/menu_button_close.png', enterimg: 'config/menu_button_close2.png' },
    grid: { top: 130, left: 60, w: 160, h: 140, cols: 6, gapX: 30, gapY: 30 },
    // Grid image entries (each becomes one [cg_image_button]). Comma = multi-image CG.
    cells: [
      { graphic: 'rouka.jpg,room.jpg,title.png' },
      { graphic: 'room.jpg' },
    ],
  };
}

export function defaultReplayModel() {
  return {
    kind: 'replay',
    bg: '../../tyrano/images/system/bg_base.png',
    label: { img: 'config/label_recollection.png', x: 0, y: 0 },
    close: { x: 1150, y: 40, graphic: 'config/menu_button_close.png', enterimg: 'config/menu_button_close2.png' },
    grid: { top: 130, left: 60, w: 160, h: 140, cols: 6, gapX: 40, gapY: 30 },
    cells: [
      { name: 'replay1', graphic: 'cat.jpg' },
      { name: 'replay2', graphic: 'toile.jpg' },
    ],
  };
}

/**
 * ConfigModel — docs/DESIGN.md §3.3. The parametric surface of config.ks.
 * The §3.2 index->name->value mapping is FIXED (baked into the template); only
 * these values feed block ② + skip/back coords + img_path.
 * Defaults derived from stock config_x=[1040,400,454,508,562,616,670,724,778,832,886].
 */
export function defaultConfigModel() {
  return {
    muteX: 1040,
    startX: 400,
    gap: 54,
    btnW: 46,
    btnH: 46,
    rowY: { bgm: 190, se: 250, ch: 325, auto: 385 },
    skip: { offX: 400, offY: 470, onX: 580, onY: 470, w: 170, h: 45 },
    back: { x: 1160, y: 20 },
    imgPath: '../image/config/',
    // Text-speed sample preview position — the `left`/`top` of the message1
    // [position] tag in *ch_speed_change (block ④). Only the position is
    // parametric/emitted; `text` is the stock sample string (tf.text_sample),
    // kept for the canvas preview only and never re-emitted (template verbatim).
    textSample: { x: 90, y: 580, text: 'テストメッセージです。このスピードでテキストが表示されます。' },
  };
}

/**
 * MenuScreenModel (PoC) — the engine's `tyrano/html/menu.html` system screen.
 * Unlike the four scenario `.ks` screens this one is HTML+CSS, so we do NOT emit
 * per-element `x=`/`y=`; instead we regenerate menu.html verbatim + inject a
 * `<style>` block SCOPED to `#menu_menu_wrapper` (never touching the shared
 * tyrano.css, so save/load/backlog are unaffected). See app/README / DESIGN §2.
 *
 * All image refs are bare filenames under `tyrano/images/system/` (byte-swap
 * only — the hover script derives `xxx2.png` by string, so names are fixed).
 * Layout surface (what the parametric panel edits):
 *   label {x,y}   -> absolute-positioned label image (drag on canvas)
 *   close {top,right} -> the float:right close button's margin (drag on canvas)
 *   menu {top,gap}    -> the button block's margin-top + per-item vertical gap
 * Defaults reproduce the stock look: block margin-top:50px, and gap≈26px which
 * approximates the stock `.menu_item { margin-top: 2% }` at 1280px width (2% of
 * 1280 ≈ 25.6). The buttons themselves are a centered flow column (no per-item
 * coords) — they are byte-swap only, not individually placeable.
 */
export function defaultMenuScreenModel() {
  return {
    bg: 'bg_base.png',
    label: { img: 'label_menu.png', x: 0, y: 0 },
    close: { img: 'menu_button_close.png', top: 20, right: 10 },
    menu: { top: 50, gap: 26 },
    buttons: [
      { img: 'menu_button_save.png' },
      { img: 'menu_button_load.png' },
      { img: 'menu_message_close.png' },
      { img: 'menu_button_skip.png' },
      { img: 'menu_button_title.png' },
    ],
  };
}

/**
 * SysScreenModel (PoC) — the engine's save.html / load.html / backlog.html
 * system screens. Same philosophy as the menu(sys) PoC (see defaultMenuScreenModel
 * / DESIGN §8.4): we regenerate the stock HTML VERBATIM and inject one `<style>`
 * block SCOPED to the screen's own wrapper id (`#menu_save_wrapper` etc.), so the
 * shared tyrano.css is never touched and the other system screens are unaffected.
 *
 * save.html and load.html are structurally identical (only the wrapper id and the
 * label class differ); backlog.html has the same close + scroll arrows but a
 * `.log_body` region instead of the save-data list. All images are bare filenames
 * under `tyrano/images/system/` (byte-swap only — the hover script derives the
 * `xxx2.png` variant by string, so names are fixed).
 *
 * Layout surface (what the parametric panel edits — everything else, incl. the
 * save-data list rows / log body content, is engine-rendered and not placeable):
 *   label {x,y}        -> the absolute label image (.img_label_save/load/backlog)
 *   close {top,right}  -> the float:right close button's margin (drag on canvas)
 *   arrowUp/arrowDown {left,top} -> the two .button_smart scroll arrows (absolute)
 *   list.top / log.top -> .area_save_list (save/load) / .log_body (backlog) margin-top
 * Defaults reproduce the stock look (close 20/10, arrows 670/20 & 800/15, list
 * margin-top 30, log margin-top 50 — from tyrano.css / the stock inline styles).
 */
const SYS_LABEL_IMG = { save: 'label_save.png', load: 'label_load.png', backlog: 'label_backlog.png' };
export function defaultSysScreenModel(kind) {
  const m = {
    kind,
    bg: 'bg_base.png',
    label: { img: SYS_LABEL_IMG[kind], x: 0, y: 0 },
    close: { img: 'menu_button_close.png', top: 20, right: 10 },
    arrowUp: { img: 'arrow_up.png', left: 670, top: 20 },
    arrowDown: { img: 'arrow_down.png', left: 800, top: 15 },
  };
  if (kind === 'backlog') m.log = { top: 50 };  // .log_body { margin: 50px 0 0 0 }
  else m.list = { top: 30 };                     // .area_save_list { margin: 30px 0 0 0 }
  return m;
}
export const defaultSaveScreenModel = () => defaultSysScreenModel('save');
export const defaultLoadScreenModel = () => defaultSysScreenModel('load');
export const defaultBacklogScreenModel = () => defaultSysScreenModel('backlog');

/**
 * GameScreenModel — the in-game default view: background + message window +
 * menu button (docs/DESIGN.md §8.5).
 *
 * Unlike the other screens this one has NO stock file of its own: the stock puts
 * these tags in `scene1.ks`, which is the user's STORY file and must never be
 * regenerated. We emit a NEW tool-owned `data/scenario/gamescreen.ks` that the
 * user `@call`s from their scenario (the stock `@call storage="tyrano.ks"` +
 * `[return]` idiom), so the tool only ever READS story files.
 *
 * Defaults reproduce the stock ADV window (scene1.ks:10,16-19,23,26-29):
 *   [bg storage="room.jpg" time=100]
 *   [position layer=message0 left=160 top=500 width=1000 height=200 visible=true]
 *   [position layer=message0 margint=45 marginl=50 marginr=70 marginb=60]
 *   [ptext name="chara_name_area" color=white size=28 bold=true x=180 y=510]
 * `frame`/`color`/`opacity` default to '' = not emitted, i.e. the engine's own
 * defaults from Config.tjs (`frameColor`/`frameOpacity`) apply. They are kept as
 * STRINGS (not numbers) because they are emitted verbatim into the tag and may be
 * `0xRRGGBB` / '' — the model stays type-stable across parse and edit.
 *
 * `frame` and `color` are mutually exclusive in the engine (a frame image sets
 * background-image and clears background-color, and vice versa); `opacity`
 * applies to either (stock scene1.ks:225 uses frame + opacity together).
 *
 * `menuButton` is the built-in `.button_menu` (engine-layer): only its visibility
 * is scriptable (`[showmenubutton]`/`[hidemenubutton]`) — its POSITION lives in
 * Config.tjs (`configLeft`/`configTop`) which we never write, so it is not in the
 * model. Freely-placeable controls are `roleButtons` (`[button role=…]`).
 */
/** One `[button role=…]` entry of a GameScreenModel (kept shape-stable: no undefined). */
export function defaultRoleButton() {
  return { role: 'save', storage: '', graphic: 'button/save.png', enterimg: 'button/save2.png', x: 40, y: 690 };
}

/**
 * The engine's built-in `role` values, verbatim from the `switch(pm.role)` in
 * kag.tag.js's button tag. Do NOT invent roles — an unknown role silently does
 * nothing. `sleepgame` is the one that carries a `storage` (stock: config.ks).
 */
export const ROLE_BUTTON_ROLES = [
  'save', 'load', 'quicksave', 'quickload', 'auto', 'skip',
  'backlog', 'fullscreen', 'window', 'menu', 'title', 'sleepgame',
];

export function defaultGameScreenModel() {
  return {
    bg: 'room.jpg',
    bgTime: 100,
    message: {
      left: 160, top: 500, width: 1000, height: 200,
      frame: '', color: '', opacity: '',
      marginL: 50, marginT: 45, marginR: 70, marginB: 60,
      visible: true,
    },
    name: { enabled: true, x: 180, y: 510, color: 'white', size: 28, bold: true },
    menuButton: 'show',   // 'show' | 'hide'
    roleButtons: [],      // [{ role, storage, graphic, enterimg, x, y }]
  };
}

/** Compute the 11-entry config_x array: [muteX, startX, startX+gap, … startX+9*gap]. */
export function computeConfigX(m) {
  const cx = [m.muteX];
  for (let i = 1; i <= 10; i++) cx.push(m.startX + (i - 1) * m.gap);
  return cx;
}
