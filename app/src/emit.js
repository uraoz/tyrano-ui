// KsEmitter — per-screen full-text .ks generation (docs/DESIGN.md §4).
//
// title/cg/replay are FULL REGEN from the model. config is TEMPLATE REGEN:
// the fixed template (app/src/templates/config.template.ks) carries blocks ③④⑤
// verbatim; only block ② + skip/back coords + img_path are substituted from the
// ConfigModel. NEVER append — always regenerate the whole file (DESIGN §6.2).
//
// Isomorphic: emitConfig takes the template string as an argument so this module
// has no fs/fetch dependency. Callers load the template (Node: fs; browser: fetch).

import { computeConfigX } from './models.js';

// ---- title.ks (DESIGN §2.1) ----------------------------------------------

function routeAttr(route) {
  switch (route.kind) {
    case 'target':  return `target="${route.value}"`;
    case 'storage': return `storage="${route.value}"`;
    case 'role':    return route.storage ? `role="${route.value}" storage="${route.storage}"` : `role="${route.value}"`;
    default: throw new Error(`unknown route kind: ${route.kind}`);
  }
}

export function emitTitle(m) {
  // keyfocus auto-renumbered by vertical (top-to-bottom) order.
  const ranked = [...m.buttons].sort((a, b) => a.y - b.y);
  const keyfocus = new Map(ranked.map((b, i) => [b, i + 1]));

  const lines = m.buttons.map((b) => {
    const parts = [`[button x=${b.x} y=${b.y} graphic="${b.graphic}"`];
    if (b.enterimg) parts.push(`enterimg="${b.enterimg}"`);
    parts.push(routeAttr(b.route));
    parts.push(`keyfocus="${keyfocus.get(b)}"]`);
    return parts.join(' ');
  });

  return [
    '',
    '[cm]',
    '',
    '@clearstack',
    `@bg storage ="${m.bg}" time=100`,
    '@wait time = 200',
    '',
    '*start ',
    '',
    ...lines,
    '',
    '[s]',
    '',
    '*gamestart',
    ';一番最初のシナリオファイルへジャンプする',
    '@jump storage="scene1.ks"',
    '',
  ].join('\n');
}

// ---- cg.ks / replay.ks (DESIGN §2.2) -------------------------------------
// Full regen of the frame (bg + label image + close button + paged grid). The
// page-flip labels and *backtitle scaffolding are fixed; the grid cells are laid
// out from the model's grid geometry. The [cg_image_button]/[replay_image_button]
// macros are DEFINED IN tyrano.ks — we only call them, never redefine (DESIGN §7).

function emitGridCells(m, macro) {
  const g = m.grid;
  const cols = g.cols ?? 6;
  const gapX = g.gapX ?? 30;
  const gapY = g.gapY ?? 30;
  return m.cells.map((cell, i) => {
    const col = i % cols;
    const row = Math.floor(i / cols);
    const x = g.left + col * (g.w + gapX);
    const y = g.top + row * (g.h + gapY);
    const name = cell.name ? `name="${cell.name}" ` : '';
    return `[${macro} ${name}graphic="${cell.graphic}" no_graphic="../../tyrano/images/system/noimage.png" x=${x} y=${y} width=${g.w} height=${g.h} folder="bgimage" ]`;
  });
}

export function emitCg(m) {
  const cells = emitGridCells(m, 'cg_image_button');
  return [
    ';=========================================',
    '; CG モード　画面作成',
    ';=========================================',
    '',
    '@layopt layer=message0 visible=false',
    '',
    '@clearfix',
    '[hidemenubutton]',
    '[cm]',
    '',
    `[bg storage="${m.bg}" time=100]`,
    '[layopt layer=1 visible=true]',
    '',
    `[image layer=1 left=${m.label.x} top=${m.label.y} storage="${m.label.img}" folder="image" ]`,
    '',
    '[iscript]',
    '    tf.page = 0;',
    '    tf.selected_cg_image = ""; //選択されたCGを一時的に保管',
    '[endscript]',
    '',
    '*cgpage',
    '[layopt layer=1 visible=true]',
    '',
    '[cm]',
    `[button graphic="${m.close.graphic}" enterimg="${m.close.enterimg}"  target="*backtitle" x=${m.close.x} y=${m.close.y} ]`,
    '',
    '[iscript]',
    '    tf.tmp_index = 0;',
    '    tf.cg_index = 12 * tf.page;',
    // tf.top/tf.left are vestigial in stock cg.ks: assigned here but never read — not by
    // the engine, nor by cg_image_button, which places each cell by its own x=/y= below.
    // The real grid origin is m.grid.top/left (emitted into the [cg_image_button] x=/y=).
    // Emit the stock literals verbatim; do NOT tie them to the grid (DESIGN §2.2).
    '    tf.top = 100;',
    '    tf.left = 60;',
    '[endscript]',
    '',
    '[iscript]',
    '	tf.target_page = "page_"+tf.page;',
    '[endscript]',
    '',
    '*cgview',
    '@jump target=&tf.target_page',
    '',
    '*page_0',
    ...cells,
    '',
    '@jump target="*common"',
    '',
    '*common',
    '',
    '*endpage',
    '',
    '[s]',
    '',
    '*backtitle',
    '[cm]',
    '[freeimage layer=1]',
    '@jump storage=title.ks',
    '',
    '*nextpage',
    '[emb exp="tf.page++;"]',
    '@jump target="*cgpage"',
    '',
    '*backpage',
    '[emb exp="tf.page--;"]',
    '@jump target="*cgpage"',
    '',
    '*clickcg',
    '[cm]',
    '[layopt layer=1 visible=false]',
    '[eval exp="tf.cg_index=0"]',
    '',
    '*cg_next_image',
    '[image storage=&tf.selected_cg_image[tf.cg_index] folder="bgimage"  ]',
    '[l]',
    '[bg storage="../../tyrano/images/system/bg_base.png" time=10]',
    '[eval exp="tf.cg_index++"]',
    '@jump target="cg_next_image" cond="tf.selected_cg_image.length > tf.cg_index"',
    '@jump  target=*cgpage',
    '[s]',
    '',
    '*no_image',
    '@jump  target=*cgpage',
    '',
  ].join('\n');
}

export function emitReplay(m) {
  const cells = emitGridCells(m, 'replay_image_button');
  return [
    ';=========================================',
    '; 回想モード　画面作成',
    ';=========================================',
    '*start',
    '@layopt layer=message0 visible=false',
    '@clearfix',
    '[hidemenubutton]',
    '[cm]',
    '',
    `[bg storage="${m.bg}" time=100]`,
    '[layopt layer=1 visible=true]',
    '',
    `[image name="label_replay" layer=1 left=${m.label.x} top=${m.label.y} storage="${m.label.img}" folder="image" ]`,
    '',
    '[iscript]',
    '    tf.page = 0;',
    '    tf.selected_replay_obj = ""; //選択されたリプレイを一時的に保管',
    '[endscript]',
    '',
    '*replaypage',
    '[cm]',
    `[button graphic="${m.close.graphic}" enterimg="${m.close.enterimg}"  target="*backtitle" x=${m.close.x} y=${m.close.y} ]`,
    '',
    '[iscript]',
    '	tf.target_page = "page_"+tf.page;',
    '[endscript]',
    '',
    '*replayview',
    '@jump target=&tf.target_page',
    '',
    '*page_0',
    ...cells,
    '',
    '@jump target ="*common"',
    '',
    '*common',
    '',
    '[s]',
    '',
    '*backtitle',
    '[cm]',
    '[freeimage layer=1]',
    '',
    '[iscript]',
    'tf.system.flag_replay = false;',
    '[endscript]',
    '',
    '@jump storage=title.ks',
    '',
    '*nextpage',
    '[emb exp="tf.page++;"]',
    '@jump target="*replaypage"',
    '',
    '*backpage',
    '[emb exp="tf.page--;"]',
    '@jump target="*replaypage"',
    '',
    '*clickcg',
    '[cm]',
    '',
    '[iscript]',
    '    tf.system.flag_replay = true;',
    '[endscript]',
    '',
    '[free layer=1 name="label_replay"]',
    '',
    '@jump storage=&tf.selected_replay_obj.storage target=&tf.selected_replay_obj.target',
    '[s]',
    '',
    '*no_image',
    '@jump  target=*replaypage',
    '',
  ].join('\n');
}

// ---- config.ks (DESIGN §3.5) — template regen ----------------------------

export function emitConfig(m, template) {
  const cx = computeConfigX(m);
  const subs = {
    IMG_PATH: m.imgPath,
    BTN_W: m.btnW,
    BTN_H: m.btnH,
    CONFIG_X: `[${cx.join(', ')}]`,
    CONFIG_Y_BGM: m.rowY.bgm,
    CONFIG_Y_SE: m.rowY.se,
    CONFIG_Y_CH: m.rowY.ch,
    CONFIG_Y_AUTO: m.rowY.auto,
    SKIP_W: m.skip.w,
    SKIP_H: m.skip.h,
    SKIP_OFF_X: m.skip.offX,
    SKIP_OFF_Y: m.skip.offY,
    SKIP_ON_X: m.skip.onX,
    SKIP_ON_Y: m.skip.onY,
    BACK_X: m.back.x,
    BACK_Y: m.back.y,
    // Text-speed sample message position (block ④ [position] tag). The sample
    // STRING stays verbatim in the template; only left/top are parametric.
    TEXT_SAMPLE_X: m.textSample.x,
    TEXT_SAMPLE_Y: m.textSample.y,
  };

  const out = template.replace(/\{\{(\w+)\}\}/g, (_, key) => {
    if (!(key in subs)) throw new Error(`config template: unknown placeholder {{${key}}}`);
    return String(subs[key]);
  });

  const leftover = out.match(/\{\{\w+\}\}/);
  if (leftover) throw new Error(`config template: unresolved placeholder ${leftover[0]}`);
  return out;
}

/**
 * emitMenuScreen (PoC) — regenerate `tyrano/html/menu.html` from a MenuScreenModel.
 * Same philosophy as emitConfig: the template is the stock menu.html VERBATIM
 * (structure + hover script) with a single `{{STYLE}}` slot. We fill it with a
 * `<style>` block SCOPED under `#menu_menu_wrapper`, so the shared tyrano.css is
 * never edited and save/load/backlog (which reuse .menu_item/.img_label/etc.)
 * are unaffected. Only layout properties are overridden; images are byte-swapped
 * at their fixed system-path filenames (not referenced here).
 */
export function emitMenuScreen(m, template) {
  const style = [
    '<style id="tyui-menu-overrides">',
    `        #menu_menu_wrapper .img_label_menu { left: ${m.label.x}px; top: ${m.label.y}px; }`,
    `        #menu_menu_wrapper #tyui_close { margin: ${m.close.top}px ${m.close.right}px 0 0; }`,
    `        #menu_menu_wrapper #tyui_menu_block { margin-top: ${m.menu.top}px; }`,
    `        #menu_menu_wrapper #tyui_menu_block .menu_item { margin-top: ${m.menu.gap}px; }`,
    '    </style>',
  ].join('\n');

  const out = template.replace(/\{\{(\w+)\}\}/g, (_, key) => {
    if (key !== 'STYLE') throw new Error(`menu template: unknown placeholder {{${key}}}`);
    return style;
  });
  const leftover = out.match(/\{\{\w+\}\}/);
  if (leftover) throw new Error(`menu template: unresolved placeholder ${leftover[0]}`);
  return out;
}

// save/load/backlog: per-screen wrapper id and label class (the rest of the
// structure is shared). Same fixed-template + scoped-<style> approach as menu.
const SYS_WRAPPER = { save: 'menu_save_wrapper', load: 'menu_load_wrapper', backlog: 'menu_backlog_wrapper' };
const SYS_LABEL_CLASS = { save: 'img_label_save', load: 'img_label_load', backlog: 'img_label_backlog' };

/**
 * emitSysScreen (PoC) — regenerate tyrano/html/{save,load,backlog}.html from a
 * SysScreenModel. Same contract as emitMenuScreen: the template is the stock
 * HTML VERBATIM with a single `{{STYLE}}` slot, filled with a `<style>` block
 * SCOPED under this screen's wrapper id so the shared tyrano.css is untouched and
 * the sibling system screens are unaffected. Only layout properties (label/close/
 * arrow positions + the list/log margin-top) are overridden; images are byte-
 * swapped at their fixed system-path filenames (not referenced here).
 */
export function emitSysScreen(m, template) {
  const kind = m.kind;
  const w = '#' + SYS_WRAPPER[kind];
  const lines = [
    '<style id="tyui-sys-overrides">',
    `        ${w} .${SYS_LABEL_CLASS[kind]} { left: ${m.label.x}px; top: ${m.label.y}px; }`,
    `        ${w} #tyui_close { margin: ${m.close.top}px ${m.close.right}px 0 0; }`,
    `        ${w} #tyui_arrow_up { left: ${m.arrowUp.left}px; top: ${m.arrowUp.top}px; }`,
    `        ${w} #tyui_arrow_down { left: ${m.arrowDown.left}px; top: ${m.arrowDown.top}px; }`,
    kind === 'backlog'
      ? `        ${w} .log_body { margin-top: ${m.log.top}px; }`
      : `        ${w} .area_save_list { margin-top: ${m.list.top}px; }`,
    '    </style>',
  ];
  const style = lines.join('\n');
  const out = template.replace(/\{\{(\w+)\}\}/g, (_, key) => {
    if (key !== 'STYLE') throw new Error(`${kind} template: unknown placeholder {{${key}}}`);
    return style;
  });
  const leftover = out.match(/\{\{\w+\}\}/);
  if (leftover) throw new Error(`${kind} template: unresolved placeholder ${leftover[0]}`);
  return out;
}
