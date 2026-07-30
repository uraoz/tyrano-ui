// KsParser — extract editor state from existing .ks files (docs/DESIGN.md §5).
//
// Tolerant, not a full TyranoScript parser: we only pull the user-editable surface
// (title buttons; config block ② + skip/back coords; cg/replay frame). Blocks ④⑤ of
// config.ks are FIXED — never parsed. Any missing/garbled field falls back to the
// factory default, so a partial or hand-edited project still opens.
//
// Parse report: each parser takes an optional `report` array and pushes a
// human-readable warning for anything it could NOT read back (fell back to the
// default) or that a re-emit will NORMALIZE (non-uniform config_x spacing,
// irregular grid). Because emit is full-regen, "couldn't read" means "will be
// lost/normalized on write-back" — the GUI surfaces these on project open. The
// returned model is unchanged (pure JSON, no report inside); callers that don't
// pass a report (tools/template-diff etc.) are unaffected.

import {
  defaultTitleModel, defaultConfigModel, defaultCgModel, defaultReplayModel,
  defaultMenuScreenModel, defaultSysScreenModel, defaultGameScreenModel,
} from './models.js';

// ---- primitive attribute scanning ----------------------------------------

/** Extract attr="v" | attr='v' | attr=bareToken pairs from a tag's inner text. */
function parseAttrs(inner) {
  const attrs = {};
  const re = /([\w]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|(\S+))/g;
  let m;
  while ((m = re.exec(inner)) !== null) {
    attrs[m[1]] = m[2] ?? m[3] ?? m[4];
  }
  return attrs;
}

/** All `[button ...]` tags in text, as attr maps (in source order). */
function findButtons(text) {
  const out = [];
  const re = /\[button\b([^\]]*)\]/g;
  let m;
  while ((m = re.exec(text)) !== null) out.push(parseAttrs(m[1]));
  return out;
}

const num = (v, fallback) => {
  const n = parseInt(v, 10);
  return Number.isFinite(n) ? n : fallback;
};

const warn = (report, msg) => { if (report) report.push(msg); };

// ---- title.ks -------------------------------------------------------------

function routeFromAttrs(a) {
  if (a.target !== undefined) return { kind: 'target', value: a.target.replace(/^\*/, '') };
  if (a.role !== undefined) {
    return a.storage !== undefined
      ? { kind: 'role', value: a.role, storage: a.storage }
      : { kind: 'role', value: a.role };
  }
  if (a.storage !== undefined) return { kind: 'storage', value: a.storage };
  return null;
}

export function parseTitle(text, report) {
  const def = defaultTitleModel();
  try {
    const bg = text.match(/@?bg\s+storage\s*=\s*["']?([^"'\s\]]+)/i)?.[1];
    if (bg === undefined) warn(report, '背景 (@bg storage=) が読めず、デフォルト背景になります');

    // Only buttons between *start and the following [s].
    const startIdx = text.search(/\*start\b/);
    const region = startIdx >= 0 ? text.slice(startIdx) : text;
    const endIdx = region.search(/\[s\]/);
    const scoped = endIdx >= 0 ? region.slice(0, endIdx) : region;

    const all = findButtons(scoped);
    const buttons = all
      .map((a) => {
        const route = routeFromAttrs(a);
        if (!route || a.graphic === undefined) return null;
        return {
          x: num(a.x, 0),
          y: num(a.y, 0),
          graphic: a.graphic,
          enterimg: a.enterimg ?? '',
          route,
        };
      })
      .filter(Boolean);

    if (buttons.length < all.length)
      warn(report, `graphic かルーティング属性 (target/storage/role) が読めない [button] ${all.length - buttons.length} 個をスキップ — 書き戻しで消えます`);
    if (buttons.length === 0) {
      warn(report, '*start〜[s] に有効な [button] が見つからず、画面全体がデフォルトに戻ります');
      return def;
    }
    return { bg: bg ?? def.bg, buttons };
  } catch {
    warn(report, 'title.ks の解析に失敗 — 画面全体がデフォルトに戻ります');
    return def;
  }
}

// ---- config.ks (block ② + skip/back only) ---------------------------------

export function parseConfig(text, report) {
  const def = defaultConfigModel();
  try {
    const miss = []; // fields that fell back to the default (one combined warning)
    const imgPathRaw = text.match(/tf\.img_path\s*=\s*['"]([^'"]*)['"]/)?.[1];
    if (imgPathRaw === undefined) miss.push('img_path');
    const imgPath = imgPathRaw ?? def.imgPath;
    const btnWRaw = text.match(/tf\.btn_w\s*=\s*(\d+)/)?.[1];
    const btnHRaw = text.match(/tf\.btn_h\s*=\s*(\d+)/)?.[1];
    if (btnWRaw === undefined) miss.push('btn_w');
    if (btnHRaw === undefined) miss.push('btn_h');
    const btnW = num(btnWRaw, def.btnW);
    const btnH = num(btnHRaw, def.btnH);

    // config_x array — tolerate full-width spaces (U+3000) present in the stock source.
    const arrRaw = text.match(/tf\.config_x\s*=\s*\[([^\]]*)\]/)?.[1];
    const cx = arrRaw
      ? arrRaw.split(/[,\s　]+/).map((s) => parseInt(s, 10)).filter((n) => Number.isFinite(n))
      : null;
    const cxOk = cx && cx.length >= 3;
    if (!cxOk) miss.push('config_x');
    else {
      // The model is [muteX, startX, gap] — a re-emit reproduces cx only if it is
      // 11 entries with uniform spacing from index 1 on. Warn when it isn't.
      if (cx.length !== 11)
        warn(report, `config_x が ${cx.length} 要素（正: 11）— 書き戻しで 11 要素に正規化されます`);
      const g = cx[2] - cx[1];
      if (!cx.slice(2).every((v, k) => v - cx[k + 1] === g))
        warn(report, 'config_x の間隔が不均一 — 書き戻しで等間隔 (startX + n×gap) に正規化されます');
    }
    const muteX = cxOk ? cx[0] : def.muteX;
    const startX = cxOk ? cx[1] : def.startX;
    const gap = cxOk ? cx[2] - cx[1] : def.gap;

    const rowRaw = (k) => {
      const v = text.match(new RegExp(`tf\\.config_y_${k}\\s*=\\s*(\\d+)`))?.[1];
      if (v === undefined) miss.push(`config_y_${k}`);
      return num(v, def.rowY[k]);
    };
    const rowY = { bgm: rowRaw('bgm'), se: rowRaw('se'), ch: rowRaw('ch'), auto: rowRaw('auto') };

    // Skip + back buttons by their identifying attrs.
    const buttons = findButtons(text);
    const off = buttons.find((a) => a.name === 'unread_off');
    const on = buttons.find((a) => a.name === 'unread_on');
    const back = buttons.find((a) => typeof a.graphic === 'string' && /c_btn_back\.png/.test(a.graphic));
    if (!off) miss.push('スキップOFFボタン');
    if (!on) miss.push('スキップONボタン');
    if (!back) miss.push('戻るボタン');

    const skip = {
      offX: num(off?.x, def.skip.offX),
      offY: num(off?.y, def.skip.offY),
      onX: num(on?.x, def.skip.onX),
      onY: num(on?.y, def.skip.onY),
      w: num(off?.width, def.skip.w),
      h: num(off?.height, def.skip.h),
    };
    const backPos = { x: num(back?.x, def.back.x), y: num(back?.y, def.back.y) };

    // Text-speed sample: position from the message1 [position] tag (block ④),
    // string from tf.text_sample. Only position is editable/emitted; the string
    // is kept for the canvas preview (template stays verbatim on re-emit).
    const posTag = (text.match(/\[position\b[^\]]*\]/g) || [])
      .find((t) => /layer\s*=\s*["']message1["']/.test(t) && /\bleft\s*=/.test(t));
    // The position IS emitted ({{TEXT_SAMPLE_X/Y}}), so an unreadable one is
    // normalized on write-back → report it. The sample STRING is preview-only
    // (never emitted), so its fallback loses nothing — no warning for it.
    if (!posTag) miss.push('テキスト速度サンプル位置');
    const posAttrs = posTag ? parseAttrs(posTag.replace(/^\[position/, '')) : {};
    const textSample = {
      x: num(posAttrs.left, def.textSample.x),
      y: num(posAttrs.top, def.textSample.y),
      text: text.match(/tf\.text_sample\s*=\s*['"]([^'"]*)['"]/)?.[1] ?? def.textSample.text,
    };

    if (miss.length) warn(report, `${miss.join(' / ')} が読めず、デフォルト値になります`);
    return { muteX, startX, gap, btnW, btnH, rowY, skip, back: backPos, imgPath, textSample };
  } catch {
    warn(report, 'config.ks の解析に失敗 — 画面全体がデフォルトに戻ります');
    return def;
  }
}

// ---- cg.ks / replay.ks -----------------------------------------------------

/**
 * Infer the uniform grid's cols/gapX/gapY from the cells' actual x=/y= positions.
 * Cells are emitted row-major: row r, col c sits at (left + c*(w+gapX), top + r*(h+gapY)).
 *   - cols  = how many cells precede the first drop to a new row (y > top).
 *   - gapY  = (first new-row cell's y) − top − h.
 *   - gapX  = (second cell's x) − (first cell's x) − w, when both share the top row.
 * Any dimension that can't be inferred (single cell → no gapX; single row → no cols/gapY)
 * or comes out nonsensical (irregular hand-authored grid) falls back to the default.
 */
function inferGridGeometry(cellAttrs, origin, def) {
  const pts = cellAttrs
    .map((a) => ({ x: parseInt(a.x, 10), y: parseInt(a.y, 10) }))
    .filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y));
  let { gapX, gapY, cols } = def;
  if (pts.length >= 2) {
    const nextRow = pts.findIndex((p) => p.y > origin.top);
    if (nextRow > 0) {
      cols = nextRow;
      gapY = pts[nextRow].y - origin.top - origin.h;
    }
    if (pts[1].y === origin.top) gapX = pts[1].x - pts[0].x - origin.w;
  }
  if (!Number.isFinite(gapX) || gapX < 0) gapX = def.gapX;
  if (!Number.isFinite(gapY) || gapY < 0) gapY = def.gapY;
  if (!Number.isFinite(cols) || cols < 1) cols = def.cols;
  return { cols, gapX, gapY };
}

/**
 * True when every cell sits exactly where a row-major re-emit from the inferred
 * geometry would place it. False means the write-back will MOVE cells (the emitter
 * lays out a uniform grid) — the parse report warns about that normalization.
 */
function gridIsUniform(cellAttrs, origin, geom) {
  return cellAttrs.every((a, i) => {
    const x = parseInt(a.x, 10);
    const y = parseInt(a.y, 10);
    const ex = origin.left + (i % geom.cols) * (origin.w + geom.gapX);
    const ey = origin.top + Math.floor(i / geom.cols) * (origin.h + geom.gapY);
    return x === ex && y === ey;
  });
}

function parseMenu(text, def, report) {
  try {
    const miss = []; // fields that fell back to the default (one combined warning)
    const bgRaw = text.match(/\[bg\s+storage\s*=\s*["']([^"']+)["']/)?.[1];
    if (bgRaw === undefined) miss.push('背景');
    const bg = bgRaw ?? def.bg;

    // Label image: first [image ...] with a label_* storage.
    const labelTag = text.match(/\[image\b[^\]]*\]/g)?.find((t) => /label_/.test(t));
    if (!labelTag) miss.push('ラベル画像');
    const label = labelTag ? parseAttrs(labelTag.replace(/^\[image/, '')) : {};

    // Close button: the [button] targeting *backtitle.
    const closeTag = findButtons(text).find((a) => a.target === '*backtitle');
    if (!closeTag) miss.push('閉じるボタン');

    // Grid cells: every [cg_image_button]/[replay_image_button], in source order. The
    // grid ORIGIN + cell size come from the FIRST cell's x=/y=/width=/height= (the actual
    // rendered position). The iscript's tf.top/tf.left are vestigial — never read, and
    // stock cg.ks even has tf.top=100 while the cells render at y=130 — so do NOT parse
    // them (parsing tf.top as the origin would shift the grid on re-emit; DESIGN §2.2/§5).
    const cellAttrList = [...text.matchAll(/\[(?:cg|replay)_image_button\b([^\]]*)\]/g)]
      .map((mm) => parseAttrs(mm[1]));
    const cells = cellAttrList.map((a) => {
      const cell = { graphic: a.graphic ?? '' };
      if (a.name) cell.name = a.name;
      return cell;
    });
    const first = cellAttrList[0] ?? {};
    const top = num(first.y, def.grid.top);
    const left = num(first.x, def.grid.left);
    const w = num(first.width, def.grid.w);
    const h = num(first.height, def.grid.h);
    // Infer the uniform-grid geometry (cols/gapX/gapY) from the actual cell positions so a
    // re-emit reproduces any project's layout, not just one whose gaps match the defaults.
    // Fall back to the per-screen defaults when a dimension can't be inferred (e.g. a
    // single-row grid gives no gapY, a single cell gives no gapX).
    const geom = inferGridGeometry(cellAttrList, { left, top, w, h }, def.grid);

    if (cells.length === 0)
      warn(report, 'グリッドセルが1つも見つからず、デフォルトのセル構成に置き換わります');
    else if (cellAttrList.length > 1 && !gridIsUniform(cellAttrList, { left, top, w, h }, geom))
      warn(report, 'グリッドが等間隔でないため、書き戻しで等間隔グリッド (cols×gapX×gapY) に正規化されます');
    if (def.kind === 'replay') {
      const noName = cells.filter((c) => !c.name).length;
      if (noName) warn(report, `name のないセルが ${noName} 個 — 回想の開放判定 (sf.replay_view) のキーがありません`);
    }
    if (miss.length) warn(report, `${miss.join(' / ')} が読めず、デフォルト値になります`);

    return {
      kind: def.kind,
      bg,
      label: {
        img: label.storage ?? def.label.img,
        x: num(label.left, def.label.x),
        y: num(label.top, def.label.y),
      },
      close: {
        x: num(closeTag?.x, def.close.x),
        y: num(closeTag?.y, def.close.y),
        graphic: closeTag?.graphic ?? def.close.graphic,
        enterimg: closeTag?.enterimg ?? def.close.enterimg,
      },
      grid: { ...def.grid, top, left, w, h, cols: geom.cols, gapX: geom.gapX, gapY: geom.gapY },
      cells: cells.length ? cells : def.cells,
    };
  } catch {
    warn(report, `${def.kind}.ks の解析に失敗 — 画面全体がデフォルトに戻ります`);
    return def;
  }
}

export function parseCg(text, report) { return parseMenu(text, defaultCgModel(), report); }
export function parseReplay(text, report) { return parseMenu(text, defaultReplayModel(), report); }

// ---- gamescreen.ks (DESIGN §8.5) -----------------------------------------

/** All `[tag ...]` occurrences of one tag name, as attr maps (in source order). */
function findTags(text, name) {
  const out = [];
  const re = new RegExp(`\\[${name}\\b([^\\]]*)\\]`, 'g');
  let m;
  while ((m = re.exec(text)) !== null) out.push(parseAttrs(m[1]));
  return out;
}

// 以下の3つは parseGameScreen（自ファイルの往復）と
// importGameScreenFromScenario（物語ファイルからの片方向取り込み）で共有する。
// 違いは「どのタグを拾うか」だけで、モデルへの詰め替え規則は同じ。

/** マージ済み [position] 属性 → model.message。 */
function messageFromAttrs(p, dm) {
  return {
    left: num(p.left, dm.left),
    top: num(p.top, dm.top),
    width: num(p.width, dm.width),
    height: num(p.height, dm.height),
    frame: p.frame ?? dm.frame,
    // frame と color はエンジンで排他。両方あるファイルは frame が勝つので
    // モデルもそちらに寄せる(呼び出し側が color の消失を警告する)。
    color: p.frame && p.color ? '' : (p.color ?? dm.color),
    opacity: p.opacity ?? dm.opacity,
    marginL: num(p.marginl, dm.marginL),
    marginT: num(p.margint, dm.marginT),
    marginR: num(p.marginr, dm.marginR),
    marginB: num(p.marginb, dm.marginB),
    visible: p.visible !== 'false',
  };
}

/** chara_name_area の [ptext] 属性 → model.name（無ければ enabled:false）。 */
function nameFromTag(tag, dn) {
  return tag
    ? { enabled: true, x: num(tag.x, dn.x), y: num(tag.y, dn.y), color: tag.color ?? dn.color, size: num(tag.size, dn.size), bold: tag.bold === 'true' }
    : { ...dn, enabled: false };
}

/** [button] 属性の配列 → model.roleButtons（role と graphic のあるものだけ）。 */
function roleButtonsFrom(buttonAttrs) {
  return buttonAttrs
    .filter((a) => a.role !== undefined && a.graphic !== undefined)
    .map((a) => ({
      role: a.role,
      storage: a.storage ?? '',
      graphic: a.graphic,
      enterimg: a.enterimg ?? '',
      x: num(a.x, 0),
      y: num(a.y, 0),
    }));
}

/** 出現順の 'show'/'hide'（[showmenubutton] / @hidemenubutton の両形式）。 */
function menuToggles(text) {
  return [...text.matchAll(/(?:\[|@)(show|hide)menubutton\b/g)].map((mm) => mm[1]);
}

/**
 * parseGameScreen — read back our own `data/scenario/gamescreen.ks`.
 *
 * This parses the TOOL-OWNED file only (round-trip). Pulling the same values out
 * of a user's story scenario is a separate, one-way import (todo #11 ③) precisely
 * because a story file must never be written back.
 *
 * The `[position]` tags are MERGED (later attr wins) — emit writes two of them
 * (geometry, then margins+frame), and a merged read reproduces the model. More
 * than two means hand-editing that a re-emit will collapse, so we warn.
 */
export function parseGameScreen(text, report) {
  const def = defaultGameScreenModel();
  try {
    const miss = [];

    const bgTag = findTags(text, 'bg')[0];
    if (!bgTag) miss.push('背景 ([bg])');
    const bg = bgTag?.storage ?? def.bg;
    const bgTime = num(bgTag?.time, def.bgTime);

    // [position] tags for the message layer (layer omitted = message0).
    const posTags = findTags(text, 'position').filter((a) => a.layer === undefined || a.layer === 'message0');
    if (posTags.length === 0) miss.push('メッセージウィンドウ ([position])');
    if (posTags.length > 2)
      warn(report, `[position] が ${posTags.length} 個 — 書き戻しで2つ（位置・サイズ / 余白と枠）に統合されます`);
    const p = Object.assign({}, ...posTags);
    const dm = def.message;
    const message = messageFromAttrs(p, dm);
    if (p.frame && p.color)
      warn(report, 'メッセージウィンドウに frame と color が両方指定されています — エンジンでは frame が優先されるため color は書き戻しで消えます');

    // 名前欄: [chara_config] が宣言する chara_name_area の [ptext]。
    const ptexts = findTags(text, 'ptext');
    const nameTag = ptexts.find((a) => a.name === 'chara_name_area');
    const others = ptexts.length - (nameTag ? 1 : 0);
    if (others > 0)
      warn(report, `chara_name_area 以外の [ptext] が ${others} 個 — 書き戻しで消えます`);
    const name = nameFromTag(nameTag, def.name);

    // メニューボタン: 最後の [showmenubutton] / [hidemenubutton] が効く(@形式も同じ)。
    const toggles = menuToggles(text);
    if (toggles.length === 0) miss.push('メニューボタンの表示切替 ([showmenubutton])');
    const menuButton = toggles.length ? toggles[toggles.length - 1] : def.menuButton;

    // ロールボタン。role の無い [button] はこの画面のモデルに持てない = 消える。
    const all = findButtons(text);
    const roleButtons = roleButtonsFrom(all);
    if (roleButtons.length < all.length)
      warn(report, `role か graphic の無い [button] ${all.length - roleButtons.length} 個をスキップ — 書き戻しで消えます`);

    if (miss.length) warn(report, `${miss.join(' / ')} が読めず、デフォルト値になります`);
    return { bg, bgTime, message, name, menuButton, roleButtons };
  } catch {
    warn(report, 'gamescreen.ks の解析に失敗 — 画面全体がデフォルトに戻ります');
    return def;
  }
}

/**
 * importGameScreenFromScenario — ONE-WAY import from a user's STORY scenario
 * (todo #11 ③ / DESIGN §8.5). Pre-populates the game model from an existing
 * `scene1.ks`-style file so the tool can reproduce a project's real look.
 *
 * The source file is READ ONLY — it is never written back. The tool's output is
 * always its own `data/scenario/gamescreen.ks`; regenerating a story file would
 * delete the game's text (DESIGN §7). Every warning here exists to make that
 * split, and what the import could NOT carry over, visible to the user.
 *
 * "Initial setup" = the `[position]` tags from the top of the file up to (not
 * including) the SECOND one that sets geometry (left/top/width/height). A story
 * re-lays the window mid-scene — stock scene1.ks sets geometry at :16, margins at
 * :19, then re-lays it at :180/:207/:224 for full-screen novel mode and back — so
 * merging everything would blend unrelated states. The emitted file sets the state
 * at the point it is `@call`ed; later `[position]` tags in the story still apply.
 */
export function importGameScreenFromScenario(text, report) {
  const def = defaultGameScreenModel();
  warn(report, '取り込み元のシナリオは書き換えません — 出力先は data/scenario/gamescreen.ks です');
  try {
    const bgTag = findTags(text, 'bg')[0];
    if (!bgTag) warn(report, '[bg] が見つかりません — 背景はデフォルト値のままです');

    // 先頭から「2つ目の geometry 指定」の手前までを初期設定として統合する。
    const isGeo = (a) => a.left !== undefined || a.top !== undefined || a.width !== undefined || a.height !== undefined;
    const posTags = findTags(text, 'position').filter((a) => a.layer === undefined || a.layer === 'message0');
    const initial = [];
    let geoSeen = 0;
    for (const a of posTags) {
      if (isGeo(a) && ++geoSeen > 1) break;
      initial.push(a);
    }
    if (posTags.length === 0) warn(report, '[position layer=message0] が見つかりません — ウィンドウ設定はデフォルト値のままです');
    else if (posTags.length > initial.length)
      warn(report, `[position] が ${posTags.length} 個ありました。最初のウィンドウ設定 ${initial.length} 個だけを取り込みます（以降の再配置は取り込み元にそのまま残り、そちらが後勝ちで効きます）`);
    const p = Object.assign({}, ...initial);
    const message = messageFromAttrs(p, def.message);
    if (p.frame && p.color)
      warn(report, 'frame と color が両方指定されています — エンジンでは frame が優先されるため color は取り込みません');

    const nameTag = findTags(text, 'ptext').find((a) => a.name === 'chara_name_area');
    if (!nameTag) warn(report, 'chara_name_area の [ptext] が見つかりません — 名前欄はオフで取り込みます');
    const name = nameFromTag(nameTag, def.name);

    // 初期状態なので「最初の」トグルを採用（自ファイルの parse は最後を採る）。
    const toggles = menuToggles(text);
    if (toggles.length > 1)
      warn(report, `[show/hidemenubutton] が ${toggles.length} 個ありました。最初の ${toggles[0]} を初期状態として取り込みます`);
    const menuButton = toggles.length ? toggles[0] : def.menuButton;

    const roleButtons = roleButtonsFrom(findButtons(text));
    if (roleButtons.length)
      warn(report, `ロールボタンを ${roleButtons.length} 個取り込みました — 取り込み元での出現位置に関係なく、gamescreen.ks を @call した時点でまとめて配置されます`);

    return {
      bg: bgTag?.storage ?? def.bg,
      bgTime: num(bgTag?.time, def.bgTime),
      message, name, menuButton, roleButtons,
    };
  } catch {
    warn(report, '取り込みに失敗しました — モデルはデフォルト値のままです');
    return def;
  }
}

/**
 * parseMenuScreen (PoC) — read the layout surface back from menu.html. Only our
 * own injected `#tyui-menu-overrides` <style> block is read (stock menu.html has
 * no such block → every field falls back to the default). Structure/hover/images
 * are never parsed. Round-trips a previously exported menu.html.
 */
export function parseMenuScreen(html) {
  const m = defaultMenuScreenModel();
  if (typeof html !== 'string') return m;
  const num = (re) => { const x = re.exec(html); return x ? parseInt(x[1], 10) : null; };
  const lx = num(/\.img_label_menu\s*\{[^}]*\bleft:\s*(-?\d+)px/);
  const ly = num(/\.img_label_menu\s*\{[^}]*\btop:\s*(-?\d+)px/);
  if (lx != null) m.label.x = lx;
  if (ly != null) m.label.y = ly;
  const ct = num(/#tyui_close\s*\{[^}]*\bmargin:\s*(-?\d+)px/);
  const cr = num(/#tyui_close\s*\{[^}]*\bmargin:\s*-?\d+px\s+(-?\d+)px/);
  if (ct != null) m.close.top = ct;
  if (cr != null) m.close.right = cr;
  const mt = num(/#tyui_menu_block\s*\{[^}]*\bmargin-top:\s*(-?\d+)px/);
  if (mt != null) m.menu.top = mt;
  const mg = num(/#tyui_menu_block\s+\.menu_item\s*\{[^}]*\bmargin-top:\s*(-?\d+)px/);
  if (mg != null) m.menu.gap = mg;
  return m;
}

const SYS_LABEL_CLASS = { save: 'img_label_save', load: 'img_label_load', backlog: 'img_label_backlog' };

/**
 * parseSysScreen (PoC) — read the layout surface back from save/load/backlog.html.
 * Like parseMenuScreen, only our own injected `#tyui-sys-overrides` <style> block
 * is read (stock HTML has none → every field falls back to the default). Structure,
 * hover script, images and the engine-rendered list/log content are never parsed.
 * Round-trips a previously exported file.
 */
export function parseSysScreen(html, kind) {
  const m = defaultSysScreenModel(kind);
  if (typeof html !== 'string') return m;
  const num = (re) => { const x = re.exec(html); return x ? parseInt(x[1], 10) : null; };
  const lc = SYS_LABEL_CLASS[kind];
  const lx = num(new RegExp(`\\.${lc}\\s*\\{[^}]*\\bleft:\\s*(-?\\d+)px`));
  const ly = num(new RegExp(`\\.${lc}\\s*\\{[^}]*\\btop:\\s*(-?\\d+)px`));
  if (lx != null) m.label.x = lx;
  if (ly != null) m.label.y = ly;
  const ct = num(/#tyui_close\s*\{[^}]*\bmargin:\s*(-?\d+)px/);
  const cr = num(/#tyui_close\s*\{[^}]*\bmargin:\s*-?\d+px\s+(-?\d+)px/);
  if (ct != null) m.close.top = ct;
  if (cr != null) m.close.right = cr;
  const aul = num(/#tyui_arrow_up\s*\{[^}]*\bleft:\s*(-?\d+)px/);
  const aut = num(/#tyui_arrow_up\s*\{[^}]*\btop:\s*(-?\d+)px/);
  if (aul != null) m.arrowUp.left = aul;
  if (aut != null) m.arrowUp.top = aut;
  const adl = num(/#tyui_arrow_down\s*\{[^}]*\bleft:\s*(-?\d+)px/);
  const adt = num(/#tyui_arrow_down\s*\{[^}]*\btop:\s*(-?\d+)px/);
  if (adl != null) m.arrowDown.left = adl;
  if (adt != null) m.arrowDown.top = adt;
  if (kind === 'backlog') {
    const lt = num(/\.log_body\s*\{[^}]*\bmargin-top:\s*(-?\d+)px/);
    if (lt != null) m.log.top = lt;
  } else {
    const lt = num(/\.area_save_list\s*\{[^}]*\bmargin-top:\s*(-?\d+)px/);
    if (lt != null) m.list.top = lt;
  }
  return m;
}
