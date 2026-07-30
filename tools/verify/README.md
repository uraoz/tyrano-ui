# tools/verify — TyranoScript UI layout verifier

Deterministic layout check for the `.ks` UI screens (config / title / game). Instead of eyeballing a
screenshot, it boots the project in a headless browser, jumps straight to a screen
via the engine API, reads each button's **actual rendered `left`/`top` px**, and
asserts it against a model JSON. This is the runnable form of the §6 acceptance
tests in `docs/DESIGN.md`.

## Setup (once)

```sh
cd tools/verify
npm install            # also runs `playwright install chromium`
```

## Run

```sh
npm run verify           # config + title + game against default models
npm run verify:config
npm run verify:game
npm run verify:shot      # also writes verify-<screen>.png
node verify.mjs --screen=config --model=path/to/your-config.json --headed
```

Exit code is `0` only if every control matches (within `--tol`, default ±1px), so
it drops straight into CI or a pre-push check.

## The debug loop this enables

1. Designer regenerates `data/scenario/config.ks` (and the matching model JSON).
2. `node verify.mjs --screen=config --model=<that model>`.
3. Green = the regenerated `.ks` renders buttons exactly where the model says.

The server sends `no-store`, so each run sees freshly generated `.ks`/assets — no
stale-cache debugging.

## What's checked vs. what's fixed

- **Checked against the model:**
  - **Position (x/y)** of every button — the 4×(10–11) volume/speed grid (derived
    from `config_x = [muteX, startX, startX+gap …]`), skip OFF/ON, Back; title
    buttons by graphic.
  - **Size (w/h)** of the grid buttons (`btnW`×`btnH`) and skip toggles
    (`skip.w`×`skip.h`). Back uses its natural image size, so it's position-only.
  - **Selection-highlight overlays** (`set1/set2`, §3.4) — position of every
    `bgm_img_*`/`se_img_*`/`ch_img_*`/`auto_img_*`. **Opt-in:** set
    `"overlays": true` in the model. The stock `config.ks` defines `*load_img`
    but never calls it, so the harness invokes it (`jump` to `*load_img`) to render
    the overlays before asserting; if your project already calls it, that's a no-op.
    Overlays are position-only (natural image size).
  - **Selected-state swap** (`c_set.png`, §3.2) — on by default for config. Clicks one
    button per column and asserts ONLY it becomes `c_set.png` while its column-mates
    reset to `c_btn`. This exercises the `*vol_bgm_change`/`*vol_se_change`/
    `*ch_speed_change`/`*auto_speed_change` click logic and its index↔name mapping.
    Skip with `--no-select`.
  - **game(本編)** (DESIGN §8.5) — the message window's `left/top/width/height`
    (the engine's own `.message_outer`, resolved through the engine layer API since
    it is not addressable by a document selector), the `chara_name_area` `[ptext]`
    position, and every role button by graphic. Plus the non-positional half
    (`[game extras]`): the text-area margins (the engine emits them as **padding**
    on `.message_inner`), the `frame` image and `opacity` (0–255 → /255) when the
    model sets them, the built-in menu button's visibility
    (`@show`/`@hidemenubutton`), and the background image.
- **Fixed in `verify.mjs` (not the model):** the §3.2 index→name→value mapping
  (`VOL_MAP`, `CH_SPD`, `AUTO_SPD`). The model is only the parametric surface (§3.3).

## The game screen is served from memory (no writes into the project)

`data/scenario/gamescreen.ks` is **tool-owned** and does not exist in a stock project
(the stock puts those tags in `scene1.ks`, the user's story file — DESIGN §8.5). The
harness therefore imports `emitGameScreen` from `app/src/emit.js`, emits the file from
the model, and serves it from an in-memory override (`VIRTUAL`) layered on top of the
project tree. Nothing is written into the vendored runtime, and the loop is airtight:
what the browser renders is exactly what the emitter produced.

Reaching it is a `jump` (not a `call`): the file ends with `[return]` because it is
meant to be `@call`ed from the user's scenario; jumping runs its tags and the trailing
`[return]` no-ops with no caller frame. The "screen is ready" probe also has to be
stricter than for the other screens — the engine pre-sets the message window from
`Config.tjs` (`ml/mt/mw/mh`) at boot, so `.message_outer` already has a `left` before
our `[position]` tags run. The harness clears `kag.config.configVisible` before the
jump and waits for the file's LAST effects (the menu-button toggle writing it back,
plus every `[ptext]`/role button the model declares).

## Notes / limits

- `--root` defaults to `../../tyranoscript_v603b`; point it elsewhere to verify an
  exported project.
- Positions are read from inline `style.left/top`; sizes from `offsetWidth/offsetHeight`
  — **game px, not screen px**. The engine scales `#tyrano_base` with a CSS transform to
  fit the window (`ScreenRatio`), so `getBoundingClientRect()` reports the scaled size and
  every size check fails on a project whose `scWidth`/`scHeight` is not the viewport size
  (e.g. a 2560×1440 `Config.tjs` halves them). `offsetWidth` is transform-independent and
  is the same coordinate space `left`/`top` are authored in.
- The Back button has no `name=`, so it's matched by `src*="c_btn_back.png"`.
- The selection check clicks a non-default button per column (e.g. `bgmvol_50`) so the
  swap is observable against the default highlight; `ch` is tested last because its
  handler runs a sample-text wait.
