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

/** Compute the 11-entry config_x array: [muteX, startX, startX+gap, … startX+9*gap]. */
export function computeConfigX(m) {
  const cx = [m.muteX];
  for (let i = 1; i <= 10; i++) cx.push(m.startX + (i - 1) * m.gap);
  return cx;
}
