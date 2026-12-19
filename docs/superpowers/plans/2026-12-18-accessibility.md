# Accessibility Options Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add motion-comfort options, colorblind modes, remappable keyboard and gamepad controls, and captions, in one Accessibility section of Settings.

**Architecture:** A nested `settings.a11y` object in the Zustand store holds every option. Pure, browser-free modules (`src/ui/bindings.ts`, `src/ui/comfort.ts`, `src/ui/captions.ts`) hold the logic and are unit-tested in Node; components and the session read them. Colors live once in `LOOK.colorModes` in `src/render/look.ts`. `src/sim` is not touched.

**Tech Stack:** TypeScript, React 19, @react-three/fiber 9, three 0.187, Zustand persist, Vitest (tests/ui), Playwright.

**Spec:** `docs/superpowers/specs/2026-12-18-accessibility-design.md` (approved 2026-12-18). Read it before each task.

## Global Constraints

- `src/sim` is untouched. All work is in `src/ui`, `src/render`, `src/audio`, tests and docs.
- No option changes the simulation: the same input log replays identically whatever the options.
- Rendering code creates no new objects per frame inside `useFrame` (`npm run lint` checks it).
- Rendering tuning values live in `src/render/look.ts`. Each color palette is defined once, in `LOOK.colorModes`.
- Field of view: 60 to 100 degrees vertical, default 75.
- Fixed, never rebindable: `Escape` (pause) and `Tab` (creator) on the keyboard, button 9 (Start, pause) on the gamepad. Rebinding to them is refused, never steals them.
- One key, one action across all keyboard actions; one button, one action across all pad actions.
- Captions off by default. Steady camera and vignette default off, except on when no `a11y` is saved and `prefers-reduced-motion: reduce` matches.
- Old saved settings load: `a11y` merges field by field with defaults; invalid saved values fall back to defaults.
- No new dependency. Entry chunk stays under 1,348,855 B (now 1,325,505 B).
- HUD, captions and vignette never cover the shooter or the net.
- Commit locally after each task. Never push.

## Review Focus

1. A saved `a11y` from a partial or older shape (missing `pad`, a key list with an unknown action, `fovDeg: "90"`) must load with defaults for the bad parts, not crash or wipe good fields. Test: Task 1 `sanitizeA11y` cases.
2. The key pressed during capture must not reach the game, and a move key held when capture starts must not stick. Test: Task 2 e2e (capture step).
3. Steady camera on, then a new shot or a replay: the camera starts at the new eye, not sliding from the old one. Test: Task 3 `smoothEye` cases plus the `reset()` wiring check in the Task 3 e2e.
4. Several sound events close together (stick plus skate at release): captions show the latest few, with no allocation per event. Test: Task 4 ring-buffer cases.
5. A player who unbinds a move key and starts a shot: play is not blocked and the notice names the action. Test: Task 2 e2e (freed action).

---

### Task 1: Accessibility settings and bindings model

**Files:**
- Create: `src/ui/bindings.ts`
- Modify: `src/ui/store.ts` (Settings type, defaults, `merge`)
- Test: `tests/ui/bindings.test.ts`

**Interfaces:**
- Produces (in `src/ui/bindings.ts`, no browser APIs):
  - `type KeyAction = 'left' | 'right' | 'out' | 'in' | 'tpush' | 'butterfly' | 'postL' | 'postR' | 'lookDown' | 'stand' | 'replay' | 'next' | 'cam1' | 'cam2' | 'cam3' | 'cam4'`
  - `type PadAction = 'butterfly' | 'tpush' | 'postL' | 'postR' | 'lookDown' | 'stand' | 'replay' | 'next'`
  - `type KeyBindings = Record<KeyAction, string[]>` (KeyboardEvent.code values); `type PadBindings = Record<PadAction, number[]>` (standard-mapping button indices)
  - `type ColorMode = 'standard' | 'redGreen' | 'blueYellow'`
  - `interface A11y { fovDeg: number; steadyCamera: boolean; vignette: boolean; colorMode: ColorMode; captions: boolean; keys: KeyBindings; pad: PadBindings }`
  - `DEFAULT_KEYS: KeyBindings` = left `['KeyA']`, right `['KeyD']`, out `['KeyW']`, in `['KeyS']`, tpush `['ShiftLeft','ShiftRight']`, butterfly `['Space']`, postL `['KeyQ']`, postR `['KeyE']`, lookDown `['KeyF']`, stand `['KeyC']`, replay `['KeyR']`, next `['KeyN']`, cam1..cam4 `['Digit1']`..`['Digit4']`
  - `DEFAULT_PAD: PadBindings` = butterfly `[7, 0]`, tpush `[6]`, postL `[4]`, postR `[5]`, lookDown `[10, 13]`, stand `[3]`, replay `[2]`, next `[1]`
  - `RESERVED_KEYS = ['Escape', 'Tab']`, `RESERVED_PAD = [9]`
  - `defaultA11y(reduceMotion: boolean): A11y` (fovDeg 75; steadyCamera and vignette = reduceMotion; colorMode 'standard'; captions false; fresh copies of the default bindings)
  - `rebindKey(keys: KeyBindings, action: KeyAction, code: string): { keys: KeyBindings; freed: KeyAction | null } | 'reserved'` — returns a new object; `action` gets exactly `[code]`; `code` is removed from every other action; `freed` is the action left with an empty list, if any
  - `rebindPad(pad: PadBindings, action: PadAction, button: number): { pad: PadBindings; freed: PadAction | null } | 'reserved'` — same rules
  - `keyAction(keys: KeyBindings, code: string): KeyAction | null`
  - `unboundKeys(keys: KeyBindings): KeyAction[]`, `unboundPad(pad: PadBindings): PadAction[]`
  - `keyLabel(code: string): string` (`KeyA`→`A`, `Digit1`→`1`, `ShiftLeft`/`ShiftRight`→`Shift`, `Space`→`Space`, `ArrowLeft`→`Left`, `Numpad4`→`Num 4`, other codes returned as is)
  - `padLabel(button: number): string` (0 A, 1 B, 2 X, 3 Y, 4 LB, 5 RB, 6 LT, 7 RT, 8 Back, 9 Start, 10 L3, 11 R3, 12 D-pad up, 13 D-pad down, 14 D-pad left, 15 D-pad right, else `Button n`)
  - `ACTION_LABEL: Record<KeyAction, string>` (human names for Settings and notices, for example `left` → `Shuffle left`, `butterfly` → `Butterfly`, `cam2` → `Replay camera 2`)
  - `sanitizeA11y(saved: unknown, reduceMotion: boolean): A11y` — field by field: a valid saved value wins, anything else takes the default. `fovDeg` must be a finite number in 60..100. Key lists must be string arrays without reserved codes; pad lists integer arrays 0..31 without 9. Unknown actions are dropped; missing actions take the default. A code used by two actions stays only with the first in `KeyAction` order.
- Produces (store): `Settings.a11y: A11y`; `setA11y(p: Partial<A11y>): void` on the store.

- [ ] **Step 1: Write the failing tests** in `tests/ui/bindings.test.ts`:
  - `rebindKey(DEFAULT_KEYS, 'butterfly', 'KeyA')` returns `keys.butterfly` `['KeyA']`, `keys.left` `[]`, `freed` `'left'`; `DEFAULT_KEYS` unchanged.
  - `rebindKey(DEFAULT_KEYS, 'tpush', 'ShiftLeft').keys.tpush` equals `['ShiftLeft']` and `freed` is null.
  - `rebindKey(DEFAULT_KEYS, 'left', 'Escape')` and `'Tab'` return `'reserved'`; `rebindPad(DEFAULT_PAD, 'next', 9)` returns `'reserved'`.
  - `rebindPad(DEFAULT_PAD, 'replay', 0)`: `pad.replay` `[0]`, `pad.butterfly` `[7]`, `freed` null.
  - `keyAction(DEFAULT_KEYS, 'ShiftRight')` is `'tpush'`; `keyAction(DEFAULT_KEYS, 'KeyZ')` is null.
  - `keyLabel('KeyA')` `'A'`, `keyLabel('ShiftRight')` `'Shift'`, `padLabel(7)` `'RT'`, `padLabel(20)` `'Button 20'`.
  - `sanitizeA11y(undefined, true)` equals `defaultA11y(true)` (steadyCamera and vignette true).
  - `sanitizeA11y({ fovDeg: '90', keys: { left: ['KeyJ'], bogus: ['KeyK'], right: ['Escape'] }, pad: 5 }, false)`: `fovDeg` 75, `keys.left` `['KeyJ']`, `keys.right` `['KeyD']`, no `bogus` key, `pad` equals `DEFAULT_PAD`.
  - `sanitizeA11y({ fovDeg: 120 }, false).fovDeg` is 75; `sanitizeA11y({ fovDeg: 90 }, false).fovDeg` is 90.
  - `sanitizeA11y({ keys: { left: ['KeyJ'], right: ['KeyJ'] } }, false)` keeps `left` `['KeyJ']` and `right` `[]`.
  - Store merge: `useStore.persist.getOptions().merge!({ settings: { quality: 'high' } }, useStore.getState())` gives `settings.a11y` equal to `defaultA11y(false)` and `settings.quality` `'high'`.

- [ ] **Step 2: Run** `npx vitest run tests/ui/bindings.test.ts` — expected FAIL (module missing).

- [ ] **Step 3: Implement** `src/ui/bindings.ts` per the Interfaces block. In `src/ui/store.ts`: add `a11y` to `Settings`; default `defaultA11y(prefersReduce())` where `prefersReduce()` is `typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches`; add `setA11y`; in `merge` set `settings.a11y = sanitizeA11y(p.settings?.a11y, prefersReduce())`.

- [ ] **Step 4: Run** `npx vitest run tests/ui/bindings.test.ts`, then `npm test`, `npm run typecheck`, `npm run lint` — all PASS.

- [ ] **Step 5: Commit** `feat(m6): accessibility settings and binding model`.

---

### Task 2: Remappable controls

**Files:**
- Modify: `src/ui/input.ts`, `src/ui/gamepad.ts`, `src/ui/Hud.tsx`, `src/ui/Tutorial.tsx`, `src/ui/Panels.tsx`, `src/ui/store.ts` (`Panel` union, `rebinding` flag)
- Create: `src/ui/ControlsPanel.tsx`
- Test: `tests/e2e/a11y.spec.ts` (new)

**Interfaces:**
- Consumes: everything from Task 1.
- Produces: `Panel` gains `'controls'`; UI state `rebinding: boolean` (not persisted); `padHints(pad: PadBindings): (readonly [string, string])[]` in `gamepad.ts`, replacing `PAD_HINTS`; Settings gets an **Accessibility** heading (Tasks 3 and 4 add their controls under it) with a "Controls…" button that opens `panel: 'controls'`.

- [ ] **Step 1: Write the failing e2e tests** in `tests/e2e/a11y.spec.ts` (page setup as in `tests/e2e/smoke.spec.ts`):
  - `remap: a rebound key works and the hints follow` — open Settings, Controls…, click the Shuffle left row, press `KeyJ`; the row shows `J`; pressing `KeyJ` during capture did not move anything (the capture consumed it). Back to play: the HUD hint (`data-testid="key-hints"`) contains `J` and no longer `A D`. Start the tutorial: the shuffle step text names `J`, and holding `KeyJ` completes that step (the tutorial advances).
  - `remap: freed action warns, Escape is refused, reset restores` — rebind Butterfly to `KeyA`; Shuffle left shows `No key`; on the play screen `data-testid="unbound-notice"` names Shuffle left and a shot still plays to a result. Pressing `Escape` while capturing shows the refusal message and leaves the binding unchanged. Reset to defaults restores `A` for Shuffle left and removes the notice.
  - `remap: gamepad button` — with the `window.__pad` mock from `devices.spec.ts`, rebind Next shot to `Y` (button 3); pressing button 3 starts the next shot; Stand / crouch shows `No button`.

- [ ] **Step 2: Run** `npx playwright test tests/e2e/a11y.spec.ts` — expected FAIL.

- [ ] **Step 3: Implement.**
  - `input.ts`: drop `KEYMAP` and `CAMS`; map each code through `keyAction(settings.a11y.keys, e.code)` to the existing `KEY` bits, the stand toggle, replay, next and the camera modes. `Escape` and `Tab` keep their fixed handling. Return early while `rebinding` is true.
  - `gamepad.ts`: button actions read `settings.a11y.pad` (any listed button pressed); Start stays pause; sticks unchanged; no pad actions while `rebinding`.
  - `ControlsPanel.tsx`: two lists (Keyboard, Gamepad) of `ACTION_LABEL` rows with current labels, or `No key` / `No button` styled as a warning. Clicking a row sets `rebinding` and clears `session.keys` and `session.padKeys`. The next keydown (with `preventDefault`) or newly pressed pad button calls `rebindKey` / `rebindPad`. `'reserved'` shows "Esc, Tab and Start are fixed. Pick another key." and keeps listening; any other result saves via `setA11y` and ends capture. Reset to defaults sets `keys` and `pad` to copies of `DEFAULT_KEYS` / `DEFAULT_PAD`. Back returns to Settings.
  - `Hud.tsx`: keyboard hint line built from the bindings with `keyLabel` (`data-testid="key-hints"`); gamepad hints from `padHints`. When `unboundKeys` (keyboard device) or `unboundPad` (gamepad device) is non-empty, show `data-testid="unbound-notice"`: "No key for: Shuffle left. Set one in Settings, Controls." in the key-hint strip, never over the net or shooter.
  - `Tutorial.tsx`: step texts built from the current bindings with `keyLabel`; wording otherwise unchanged.
  - The Settings gamepad note names the current butterfly buttons.

- [ ] **Step 4: Run** `npx playwright test tests/e2e/a11y.spec.ts tests/e2e/devices.spec.ts tests/e2e/smoke.spec.ts`, `npm test`, `npm run lint`, `npm run typecheck` — PASS.

- [ ] **Step 5: Commit** `feat(m6): remappable keyboard and gamepad controls`.

---

### Task 3: Motion comfort (field of view, steady camera, vignette)

**Files:**
- Create: `src/ui/comfort.ts`, `src/ui/Vignette.tsx`
- Modify: `src/ui/session.ts`, `src/render/CameraRig.tsx`, `src/render/look.ts` (`LOOK.comfort`), `src/ui/Panels.tsx`, the component that mounts `Hud` (mount `Vignette` there, under the HUD)
- Test: `tests/ui/comfort.test.ts`, `tests/e2e/a11y.spec.ts`

**Interfaces:**
- Consumes: `settings.a11y.fovDeg`, `steadyCamera`, `vignette`.
- Produces:
  - `src/ui/comfort.ts` (no browser APIs): `smoothEye(cam: Float64Array, target: ArrayLike<number>, offset: number, dt: number, tau: number): void` — moves `cam[0..2]` toward `target[offset..offset+2]` by factor `1 - Math.exp(-dt / tau)`; `dt <= 0` leaves `cam` unchanged; `tau <= 0` snaps. `vignetteLevel(speedFtPerS: number): number` in 0..1 from `LOOK.comfort.vignetteStartSpeed` to `vignetteFullSpeed`.
  - `LOOK.comfort = { steadyTau: 0.15, vignetteStartSpeed: 2, vignetteFullSpeed: 10, vignetteMaxOpacity: 0.6, vignetteClear: 0.55 }` (`vignetteClear`: fraction of the screen half-diagonal left fully clear in the center). Starting values, tuned by eye.
  - `session.camEye: Float64Array(3)` (the drawn first-person eye) and `session.tanHalfV: number`.

- [ ] **Step 1: Write the failing unit tests** in `tests/ui/comfort.test.ts`:
  - `smoothEye` with `dt` 0 leaves `cam` unchanged; with `tau` 0 snaps to the target; two steps of 0.05 s equal one step of 0.1 s within 1e-12; after 2 s at tau 0.15 it is within 1e-4 of the target.
  - `vignetteLevel(0)` is 0, `vignetteLevel(LOOK.comfort.vignetteFullSpeed)` is 1, and it never decreases with speed.

- [ ] **Step 2: Run** `npx vitest run tests/ui/comfort.test.ts` — expected FAIL.

- [ ] **Step 3: Implement.**
  - `session.ts`: replace the constant `TAN_HALF_V` with `this.tanHalfV`, updated in `advance` when `settings.a11y.fovDeg` changed since the last frame (`Math.tan` only on change). After filling `view` in `advance`: if `steadyCamera`, `smoothEye(this.camEye, this.view, S_EYE, realDt, LOOK.comfort.steadyTau)` with the clamped, unscaled `realDt`; else copy the three eye values. `reset()` copies the `cur` eye into `camEye` (so new shots and replays start unsmoothed). In `liveInput`, when `steadyCamera` is on, take the eye from `camEye` instead of `goalieEye`; when off, keep the existing code path exactly.
  - `CameraRig.tsx`: goalie mode uses `session.camEye` for the position and `settings.a11y.fovDeg` for `camera.fov`; other modes unchanged.
  - `Vignette.tsx`: a fixed full-screen, `pointer-events: none` div with a radial gradient, clear inside `vignetteClear`. Its own `requestAnimationFrame` loop sets `style.opacity` to `vignetteLevel(speed) * vignetteMaxOpacity`, where speed is the eye speed from `session.cur` and `session.prev` (`S_EYE`, x y z) divided by `DT`. Opacity is 0 when the option is off, when paused, held or idle, and when the camera mode is not `'goalie'`.
  - Settings, under Accessibility: Field of view slider (60 to 100, step 1, label shows degrees), Steady camera and Comfort vignette (`Segmented` On/Off).

- [ ] **Step 4: Add e2e** in `tests/e2e/a11y.spec.ts`: `comfort: steady camera, wide view and vignette keep replays identical` — write `a11y` with `fovDeg` 95, `steadyCamera` true, `vignette` true into the app's saved state (`localStorage` key `goalie-sim`) before load; play a shot while shuffling; the outcome equals the replay outcome (as in the smoke test); press N for a second shot with no errors; screenshot `test-results/screens/a11y-vignette.png` mid-shuffle at 1440x900. Run it plus `npm test`, `npm run lint`, `npm run typecheck` — PASS.

- [ ] **Step 5: Commit** `feat(m6): field of view, steady camera and comfort vignette`.

---

### Task 4: Colorblind modes and captions

**Files:**
- Create: `src/ui/captions.ts`, `src/ui/Captions.tsx`
- Modify: `src/render/look.ts` (`LOOK.colorModes`), `src/render/AnalysisOverlay.tsx`, `src/ui/NetDiagram.tsx`, `src/ui/StatsScreen.tsx`, `src/ui/app.module.css`, `src/ui/App.tsx`, `src/ui/session.ts`, `src/ui/Panels.tsx`, the component that mounts `Hud` (mount `Captions`)
- Test: `tests/ui/palette.test.ts`, `tests/ui/captions.test.ts`, `tests/e2e/a11y.spec.ts`

**Interfaces:**
- Consumes: `settings.a11y.colorMode`, `settings.a11y.captions`, `ColorMode`, `SimEventKind` (`src/sim/events.ts`).
- Produces:
  - `LOOK.colorModes: Record<ColorMode, { suggested: string; actual: string; angle: string; guess: string; puck: string; save: string; goal: string; zone: readonly [string, string, string] }>` (hex). `standard` keeps today's colors: suggested `#36d27a`, actual `#ff8a3d`, angle `#ffb020`, guess `#ffb020`, puck `#ffffff`, save `#6fe0a0`, goal `#ff6b6b`, zone low/mid/high as hex equivalents of `hsl(0,55%,32%)`, `hsl(65,55%,32%)`, `hsl(130,55%,32%)`. The other two modes are the builder's choice within the test below.
  - `src/ui/captions.ts` (no browser APIs): `CAPTION: Record<SimEventKind, string>` = stick `[stick]`, puck `[pads]`, post `[post]`, skate `[skates]`, board `[boards]`, net `[net]`; `CAPTION_MS = 1200`; a fixed-size ring buffer with `pushCaption(kind: SimEventKind, nowMs: number): void` (no allocation) and `recentCaptions(nowMs: number, out: string[]): number` (fills a caller-owned array with up to 3 captions younger than `CAPTION_MS`, newest last; returns the count).

- [ ] **Step 1: Write the failing unit tests.**
  - `tests/ui/palette.test.ts`: for each mode and each pair (suggested/actual, save/goal, guess/puck, zone[0]/zone[2]): sRGB to linear, apply the Machado 2009 severity-1.0 matrix, then CIE Lab (D65); require ΔE76 ≥ 20. `standard` uses no matrix; `redGreen` is checked under both protanopia and deuteranopia; `blueYellow` under tritanopia. Matrices (linear RGB, row-major):
    - protanopia `[[0.152286, 1.052583, -0.204868], [0.114503, 0.786281, 0.099216], [-0.003882, -0.048116, 1.051998]]`
    - deuteranopia `[[0.367322, 0.860646, -0.227968], [0.280085, 0.672501, 0.047413], [-0.011820, 0.042940, 0.968881]]`
    - tritanopia `[[1.255528, -0.076749, -0.178779], [-0.078411, 0.930809, 0.147602], [0.004733, 0.691367, 0.303900]]`
  - `tests/ui/captions.test.ts`: push stick at 0 ms and skate at 10 ms, `recentCaptions(500, out)` returns 2 with `out` starting `['[stick]', '[skates]']`; at 1300 ms it returns 0; after 10 pushes at the same time only the newest 3 are returned, newest last.

- [ ] **Step 2: Run** `npx vitest run tests/ui/palette.test.ts tests/ui/captions.test.ts` — expected FAIL.

- [ ] **Step 3: Implement.**
  - `AnalysisOverlay.tsx`: materials take their colors from `LOOK.colorModes[colorMode]`, set in an effect on mode change, never per frame. The actual-position marker has a different shape from the suggested ring in every mode (for example a ring of separated arc segments, built once at module level); update the doc comment.
  - `NetDiagram.tsx`, the `StatsScreen.tsx` zone map (interpolate the three `zone` stops by save %), and the result outcome take colors from the palette. For CSS, `App.tsx` sets `--save` and `--goal` on `document.documentElement` when the mode changes; `app.module.css` `.save` / `.goal` use `var(--save, #6fe0a0)` / `var(--goal, #ff6b6b)`.
  - `session.ts`: where `playEvent` is called, also `pushCaption(e.kind, performance.now())`, whatever the audio state.
  - `Captions.tsx`: mounted with the HUD; when `captions` is on, a 100 ms `setInterval` reads `recentCaptions` into a reused array and renders one line near the bottom edge, below the net and clear of the key-hint strip (`data-testid="captions"`).
  - Settings, under Accessibility: Color mode (`Standard`, `Red-green`, `Blue-yellow`) and Captions (On/Off).

- [ ] **Step 4: Add e2e** in `tests/e2e/a11y.spec.ts`:
  - `captions: shown only when on` — captions off: play a shot, `data-testid="captions"` is absent or never contains `[stick]`; captions on: it shows `[stick]` around the release.
  - `color modes: screenshots` — for each mode: a replay with angle lines, the result panel, the stats zone map and a shot-reading net diagram, saved as `test-results/screens/a11y-color-<mode>-<place>.png` at 1440x900.
  - Run them plus `npm test`, `npm run lint`, `npm run typecheck` — PASS.

- [ ] **Step 5: Commit** `feat(m6): colorblind modes and captions`.

---

### Task 5: Docs and full check

**Files:**
- Modify: `docs/FEATURES.md`, `docs/ARCHITECTURE.md`, `CLAUDE.md`

- [ ] **Step 1:** `docs/FEATURES.md`: the Milestone 6 line "Motion-sickness options, colorblind modes, remappable controls, captions" becomes `[x]` with one line on what is built (field of view, steady camera, comfort vignette, three color modes, keyboard and gamepad remapping with fixed Esc/Tab/Start, captions; touch controls are not remappable). `docs/ARCHITECTURE.md`: one short paragraph on `settings.a11y`, `bindings.ts`, `camEye` and aim, `LOOK.colorModes`, and the captions ring buffer. `CLAUDE.md` current-milestone line: "Milestone 6 part 3: Accessibility options (approved 2026-12-18)", the rest unchanged, under 60 lines.
- [ ] **Step 2: Full check:** `npm run build` (report entry chunk bytes; under 1,348,855), `npm run typecheck`, `npm run lint`, `npm test`, `npm run e2e` — all PASS. View every new screenshot and fix visible problems (vignette clear of the net and shooter, captions clear of the HUD, every color mode readable).
- [ ] **Step 3: Commit** `docs(m6): accessibility options`.
