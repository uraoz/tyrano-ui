// KsParser — extract editor state from existing .ks files (docs/DESIGN.md §5).
//
// Tolerant, not a full TyranoScript parser: we only pull the user-editable surface
// (title buttons; config block ② + skip/back coords; cg/replay frame). Blocks ④⑤ of
// config.ks are FIXED — never parsed. Any missing/garbled field falls back to the
// factory default, so a partial or hand-edited project still opens.

import {
  defaultTitleModel, defaultConfigModel, defaultCgModel, defaultReplayModel,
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

export function parseTitle(text) {
  const def = defaultTitleModel();
  try {
    const bg = text.match(/@?bg\s+storage\s*=\s*["']?([^"'\s\]]+)/i)?.[1];

    // Only buttons between *start and the following [s].
    const startIdx = text.search(/\*start\b/);
    const region = startIdx >= 0 ? text.slice(startIdx) : text;
    const endIdx = region.search(/\[s\]/);
    const scoped = endIdx >= 0 ? region.slice(0, endIdx) : region;

    const buttons = findButtons(scoped)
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

    if (buttons.length === 0) return def;
    return { bg: bg ?? def.bg, buttons };
  } catch {
    return def;
  }
}

// ---- config.ks (block ② + skip/back only) ---------------------------------

export function parseConfig(text) {
  const def = defaultConfigModel();
  try {
    const imgPath = text.match(/tf\.img_path\s*=\s*['"]([^'"]*)['"]/)?.[1] ?? def.imgPath;
    const btnW = num(text.match(/tf\.btn_w\s*=\s*(\d+)/)?.[1], def.btnW);
    const btnH = num(text.match(/tf\.btn_h\s*=\s*(\d+)/)?.[1], def.btnH);

    // config_x array — tolerate full-width spaces (U+3000) present in the stock source.
    const arrRaw = text.match(/tf\.config_x\s*=\s*\[([^\]]*)\]/)?.[1];
    const cx = arrRaw
      ? arrRaw.split(/[,\s　]+/).map((s) => parseInt(s, 10)).filter((n) => Number.isFinite(n))
      : null;
    const muteX = cx && cx.length >= 3 ? cx[0] : def.muteX;
    const startX = cx && cx.length >= 3 ? cx[1] : def.startX;
    const gap = cx && cx.length >= 3 ? cx[2] - cx[1] : def.gap;

    const rowY = {
      bgm: num(text.match(/tf\.config_y_bgm\s*=\s*(\d+)/)?.[1], def.rowY.bgm),
      se: num(text.match(/tf\.config_y_se\s*=\s*(\d+)/)?.[1], def.rowY.se),
      ch: num(text.match(/tf\.config_y_ch\s*=\s*(\d+)/)?.[1], def.rowY.ch),
      auto: num(text.match(/tf\.config_y_auto\s*=\s*(\d+)/)?.[1], def.rowY.auto),
    };

    // Skip + back buttons by their identifying attrs.
    const buttons = findButtons(text);
    const off = buttons.find((a) => a.name === 'unread_off');
    const on = buttons.find((a) => a.name === 'unread_on');
    const back = buttons.find((a) => typeof a.graphic === 'string' && /c_btn_back\.png/.test(a.graphic));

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
    const posAttrs = posTag ? parseAttrs(posTag.replace(/^\[position/, '')) : {};
    const textSample = {
      x: num(posAttrs.left, def.textSample.x),
      y: num(posAttrs.top, def.textSample.y),
      text: text.match(/tf\.text_sample\s*=\s*['"]([^'"]*)['"]/)?.[1] ?? def.textSample.text,
    };

    return { muteX, startX, gap, btnW, btnH, rowY, skip, back: backPos, imgPath, textSample };
  } catch {
    return def;
  }
}

// ---- cg.ks / replay.ks (frame only) ---------------------------------------

function parseMenu(text, def) {
  try {
    const bg = text.match(/\[bg\s+storage\s*=\s*["']([^"']+)["']/)?.[1] ?? def.bg;

    // Label image: first [image ...] with a label_* storage.
    const labelTag = text.match(/\[image\b[^\]]*\]/g)?.find((t) => /label_/.test(t));
    const label = labelTag ? parseAttrs(labelTag.replace(/^\[image/, '')) : {};

    // Close button: the [button] targeting *backtitle.
    const closeTag = findButtons(text).find((a) => a.target === '*backtitle');

    // Grid origin = the FIRST grid cell's x=/y= (the actual rendered position), plus its
    // width/height. The iscript's tf.top/tf.left are vestigial — never read, and stock
    // cg.ks even has tf.top=100 while the cells render at y=130 — so do NOT parse them
    // (parsing tf.top as the origin would shift the grid on re-emit; DESIGN §2.2/§5).
    const cell = text.match(/\[(?:cg|replay)_image_button\b([^\]]*)\]/);
    const cellAttrs = cell ? parseAttrs(cell[1]) : {};
    const top = num(cellAttrs.y, def.grid.top);
    const left = num(cellAttrs.x, def.grid.left);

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
      grid: {
        ...def.grid,
        top,
        left,
        w: num(cellAttrs.width, def.grid.w),
        h: num(cellAttrs.height, def.grid.h),
      },
      cells: def.cells,
    };
  } catch {
    return def;
  }
}

export function parseCg(text) { return parseMenu(text, defaultCgModel()); }
export function parseReplay(text) { return parseMenu(text, defaultReplayModel()); }
