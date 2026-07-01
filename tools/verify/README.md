# tools/verify — TyranoScript UI layout verifier

Deterministic layout check for the four UI screens. Instead of eyeballing a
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
npm run verify           # config + title against default models
npm run verify:config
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
- **Fixed in `verify.mjs` (not the model):** the §3.2 index→name→value mapping
  (`VOL_MAP`, `CH_SPD`, `AUTO_SPD`). The model is only the parametric surface (§3.3).

## Notes / limits

- `--root` defaults to `../../tyranoscript_v603b`; point it elsewhere to verify an
  exported project.
- Positions are read from inline `style.left/top`; sizes from `getBoundingClientRect`.
- The Back button has no `name=`, so it's matched by `src*="c_btn_back.png"`.
- The selection check clicks a non-default button per column (e.g. `bgmvol_50`) so the
  swap is observable against the default highlight; `ch` is tested last because its
  handler runs a sample-text wait.
