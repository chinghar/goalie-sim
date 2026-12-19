# Phone Layout, Offline Play and Trackpad Aim Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** On phones the result, hints and touch controls never cover the net or shooter, and the game plays offline after one visit; on laptops a Trackpad aim setting lets a short swipe cover the glove's range.

**Architecture:** Trackpad aim scales the normalized pointer in `src/ui/input.ts` before `session` records it. The phone layout is CSS media queries in `src/ui/app.module.css`, plus one `useMedia` hook for the single JS rule (hide the touch controls under the result on an upright phone). Offline play is a hand-written `public/sw.js`, stamped with a build id by a small plugin in `vite.config.ts` and registered in `src/main.tsx` in production only.

**Tech Stack:** React 19, Vite, Zustand persist, Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-18-phone-trackpad-design.md`

## Global Constraints

- Client-only; no backend. No new npm dependency.
- Simulation untouched; replays deterministic (trackpad scaling happens before the input is recorded).
- HUD and overlays never cover the shooter or the net.
- Screens 600 px wide and over and 500 px tall and over look as they do today.
- Phone screen = `(max-width: 599px), (max-height: 499px)`; upright phone = `(max-width: 599px) and (orientation: portrait)`.
- Trackpad aim: `settings.trackpadAim` (default `false`) and `settings.trackpadReach` 0.3..1 (default 0.5); applies only when `pointerType === 'mouse'`. Settings note copy: "For laptop trackpads: a short swipe reaches the whole net."
- Service worker registered only in the production build. Playwright blocks service workers by default (`serviceWorkers: 'block'`); one test allows them.
- Entry download (`dist/assets/index-*.js`) under 1,348,855 bytes.
- Nothing new created per frame inside `useFrame`.

## Review Focus

1. Saved trackpad settings from bad data (`trackpadReach: 5`, `"x"`, missing) fall back to defaults, and the slider never shows NaN. Test in Task 1.
2. Pen and touch input are never scaled, even with Trackpad aim on. Test in Task 1.
3. A new version deployed after an offline-capable visit: the next online page load gets the new page (network first), and old caches are deleted on activate. Test in Task 3 (the build id is stamped; the reviewer checks the activate cleanup).
4. A phone rotated mid-result (upright to sideways): the result panel moves to its sideways place and the touch controls come back. Test in Task 2.
5. Desktop at 1440×900 and laptop at 1280×720 are unchanged by the phone rules. Test in Task 2.

---

### Task 1: Trackpad aim

**Files:**
- Modify: `src/ui/input.ts` (export `scalePointer`; apply it in `move` for mouse pointers)
- Modify: `src/ui/store.ts` (`trackpadAim`, `trackpadReach`, merge checks), `src/ui/Panels.tsx` (two rows near the Controls button, plus the note)
- Test: `tests/ui/trackpad.test.ts`, `tests/e2e/trackpad.spec.ts`

**Interfaces:**
- Produces: `scalePointer(p: number, reach: number): number` = `Math.max(-1, Math.min(1, p / r))`, where r is reach clamped to [0.3, 1]; `settings.trackpadAim: boolean`, `settings.trackpadReach: number`.

- [ ] **Step 1: Write the failing unit tests** (`tests/ui/trackpad.test.ts`)

```ts
test('scalePointer: reach 0.5 doubles and clamps; reach 1 is identity', () => {
  expect(scalePointer(0.25, 0.5)).toBe(0.5);
  expect(scalePointer(-0.75, 0.5)).toBe(-1);
  expect(scalePointer(0.4, 1)).toBe(0.4);
  expect(scalePointer(0.2, 0.1)).toBeCloseTo(0.2 / 0.3, 9); // reach floor 0.3
});
test('saved trackpad settings are checked', async () => {
  // Fresh store as in tests/ui/arenaPresets.test.ts (vi.resetModules + window.localStorage stub), then persist merge:
  // { trackpadAim: 'yes', trackpadReach: 5 }   -> { trackpadAim: false, trackpadReach: 0.5 }
  // { trackpadAim: true, trackpadReach: 0.35 } -> kept as is
  // { trackpadReach: 'x' }                     -> trackpadReach 0.5
});
```

- [ ] **Step 2: Run** `npx vitest run tests/ui/trackpad.test.ts`. Expected: FAIL (missing export).

- [ ] **Step 3: Implement.** In `move`, after computing `session.pointerX/Y`: if `e.pointerType === 'mouse'` and `settings.trackpadAim`, apply `scalePointer` to both with `settings.trackpadReach`. Settings: "Trackpad aim" On/Off (`Segmented`); when on, a range "Trackpad reach: N%" (30–100, step 5); then the note copy from Global Constraints. Merge: `trackpadAim` must be a boolean and `trackpadReach` a finite number in [0.3, 1], else the defaults.

- [ ] **Step 4: E2E** `tests/e2e/trackpad.spec.ts`, test `trackpad aim: mouse is scaled, pen is not`. Seed `trackpadAim: true, trackpadReach: 0.5`; seed slow motion 0.25x too, so the glove is still settling slowly; face a shot. Dispatch `pointermove` with `pointerType: 'mouse'` at 25% of the width right of centre, wait 300 ms, and screenshot the lower half; then the same `pointermove` with `pointerType: 'pen'`, wait 300 ms, and screenshot again. Assert the two buffers differ, and that a second mouse move to the same spot gives a screenshot differing from the pen one too. Run it. Expected: PASS.

- [ ] **Step 5: Run** `npx vitest run`, `npm run typecheck`, `npm run lint`. Commit `feat(m6): trackpad aim setting`.

### Task 2: Phone layout

**Files:**
- Create: `src/ui/screen.ts` (`useMedia`, `PHONE_UPRIGHT`)
- Modify: `src/ui/app.module.css`, phone media queries: `.resultTop` as a full-width bottom sheet on upright phones (max-height about half the screen, scrolls); on short sideways screens `.resultTop` limited to the viewport height and scrolling; `.touchHint` below the shot label; `.panel` `max-height` from `100dvh` on phones; captions, notice and drill prompts above the touch controls.
- Modify: `src/ui/TouchControls.tsx` (return null when `useMedia(PHONE_UPRIGHT)` and a result is showing: `result && tutorialStep === null`, the gate ResultPanel uses), `src/ui/Hud.tsx` (the touch hint hides once `dragged` is true)
- Modify: `src/ui/store.ts` (`dragged: boolean`, not persisted), `src/ui/input.ts` (set `dragged` on the first touch `pointermove` on the view)
- Test: `tests/e2e/phone.spec.ts`

**Interfaces:**
- Produces: `useMedia(query: string): boolean` (subscribes to `matchMedia` change events; false where `matchMedia` is missing) and `PHONE_UPRIGHT = '(max-width: 599px) and (orientation: portrait)'`.

- [ ] **Step 1: Write the failing e2e tests** (`tests/e2e/phone.spec.ts`, mobile contexts with `isMobile: true, hasTouch: true` except the desktop test):
  - `upright phone: result sheet keeps the net and shooter clear` at 390×844: face a shot, wait for the outcome. The result box's top is below 50% of the viewport height; `touch-controls` is not visible; screenshot `test-results/screens/phone-upright-result.png`.
  - `sideways phone: result fits, hint clear of the label` at 844×390: during play, the touch hint box does not intersect the shot label box. After the outcome, the result box's bottom ≤ viewport height and its left ≥ 50% of the width; screenshot `phone-sideways-result.png`.
  - `rotate mid-result`: at 390×844 after the outcome, `setViewportSize(844, 390)`; `touch-controls` becomes visible and the result box's left ≥ 50% of the width.
  - `desktop and laptop unchanged`: at 1440×900 and 1280×720 (no touch), after the outcome the result box's right edge is within 20 px of the viewport's right edge and its width is 270 ± 2 px.
  - `settings fit on a phone`: at 390×844 open Settings; the panel's bottom ≤ viewport height (it may scroll inside).
- [ ] **Step 2: Run** `npx playwright test tests/e2e/phone.spec.ts`. Expected: the upright, sideways-hint and rotate tests FAIL; the desktop test PASSES (it guards the baseline).
- [ ] **Step 3: Implement** the files above. Sheet sizes and the net diagram's phone size are the builder's call from screenshots.
- [ ] **Step 4: Run** the phone tests, then `npx playwright test tests/e2e/a11y.spec.ts tests/e2e/devices.spec.ts` (overlays and touch). Read the two screenshots. Expected: all pass; the net and shooter are visible in both.
- [ ] **Step 5: Commit** `feat(m6): phone layout keeps the net and shooter clear`.

### Task 3: Offline play

**Files:**
- Create: `public/sw.js`
- Modify: `vite.config.ts` (plugin stamping the build id), `src/main.tsx` (registration), `playwright.config.ts` (`use.serviceWorkers: 'block'`)
- Test: `tests/e2e/offline.spec.ts`; docs: `docs/FEATURES.md`, `docs/ARCHITECTURE.md`, `CLAUDE.md`

**Interfaces:**
- Produces: `public/sw.js` containing the literal `__BUILD_ID__`, replaced in `dist/sw.js` by the plugin's `closeBundle` hook with a per-build id (`Date.now().toString(36)`). Cache name `goalie-sim-<id>`.

- [ ] **Step 1: Write the failing e2e test** `tests/e2e/offline.spec.ts`: `offline: plays a shot with no connection after one visit`. A new context with `serviceWorkers: 'allow'`; goto `/`; wait for `navigator.serviceWorker.ready`, then reload once so the worker controls the page; click Face a shot and wait for the outcome (this warms the cache); `context.setOffline(true)`; reload; click Face a shot; expect the outcome within 25 s. Also assert `dist/sw.js` (read with `fs`) does not contain `__BUILD_ID__`.
- [ ] **Step 2: Run** `npx playwright test tests/e2e/offline.spec.ts`. Expected: FAIL (no worker; the offline reload errors).
- [ ] **Step 3: Implement.** `sw.js`: `install` calls `skipWaiting()`; `activate` deletes caches whose name starts with `goalie-sim-` and is not the current one, then `clients.claim()`; `fetch`, for same-origin GET only: navigations network first (cache the response; fall back to the cached `/` page), everything else cache first (store on a miss). Registration in `main.tsx`: `if (import.meta.env.PROD && 'serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js')`.
- [ ] **Step 4: Run** the offline test, the full `npm run e2e` (every other test runs with workers blocked), `npx vitest run`, `npm run lint` and `npm run build` (entry under 1,348,855 B).
- [ ] **Step 5: Docs.** FEATURES.md: the "Mobile layout, offline play" line becomes `[x]` with a one-line summary, plus a line for Trackpad aim under it. ARCHITECTURE.md: a short "Phone layout, offline play and trackpad aim (Milestone 6, part 6)" paragraph. CLAUDE.md current milestone: `Milestone 6 part 6: Phone layout, offline play and trackpad aim (approved 2026-12-18)`; the built line includes parts 1-5.
- [ ] **Step 6: Commit** `feat(m6): offline play after the first visit`.
