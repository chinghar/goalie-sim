# Level Presets Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A Youth / Junior / Pro level setting that scales shooters' speed, windup and aim, so practice fits the player's level.

**Architecture:** `Scenario.level` (optional; missing = Pro) is read by both shot paths in `src/sim/shot.ts`, using `DEFAULT_CONFIG.level`. `settings.level` feeds `currentScenario()`; the main menu and Settings get a Level row; the HUD names a non-Pro level.

**Tech Stack:** TypeScript, React 19, Zustand persist, Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-19-level-presets-design.md` (approved 2026-12-19; also the owner's OK for this Simulation Spec change).

## Global Constraints

- Numbers (verbatim from the spec): Youth speed ×0.55, windup ×1.4, aim spread +0.35 ft; Junior ×0.85, ×1.15, +0.10 ft; Pro ×1.0, ×1.0, 0.
- Missing or null `level` means Pro; every saved replay, shared shot and Daily Shootout result plays back exactly as before. No new random draws.
- A speed set by hand (`sc.speedMph`) stays as set. Daily Shootout and real-game shots never set `level`.
- `src/sim` rules: no browser APIs, `rng.ts` and `math.ts` only, all tuning in `config.ts`.
- Client-only, no dependency. Entry download under 1,350,000 B.

## Review Focus

1. An old replay with no `level` gives an identical result. Test: Task 1 `pro and missing level are identical` compares full `runReplay` results.
2. Bad saved setting (`level: 'mite'`, missing) loads as Pro. Test: Task 2 store unit test.
3. A hand-set speed in Shot setup is not scaled by level. Test: Task 1 `hand-set speed is kept`.
4. Scripted plays are scaled too, not only presets. Test: Task 1 `plays are scaled too`.
5. Youth slap shots stay within the sim's speed clamp (20–120 mph): 44–58 mph. Covered by Task 1's speed-range assertion.

---

### Task 1: Level in the simulation

**Files:** Modify `src/sim/config.ts`, `src/sim/scenario.ts`, `src/sim/shot.ts`. Test: `tests/sim/level.test.ts`.

**Interfaces:**
- Produces: `type Level = 'youth' | 'junior' | 'pro'` and `LEVELS: readonly Level[]` exported from `src/sim/config.ts`; `DEFAULT_CONFIG.level: Record<Level, { speedScale: number; windupScale: number; aimSpreadFt: number }>`; `Scenario.level?: Level | null`.

- [ ] **Step 1: Write failing tests** in `tests/sim/level.test.ts` using `resolveShot(DEFAULT_CONFIG, sc, createRng(seed))` (`createRng` from `src/sim/rng.ts`) over seeds 1..40 with `makeScenario('slot', 'medium')`:
  - `pro and missing level are identical`: for each seed, `resolveShot` with `level: 'pro'` and with no `level` give deep-equal results; and `runReplay` of `{ version: 1, seed: 7, scenario: makeScenario('slot','medium'), inputs: [] }` equals `runReplay` of the same with `level: 'pro'`.
  - `youth and junior scale speed and windup`: per seed, youth `speedMph` = pro's × 0.55 (±0.01), junior × 0.85; youth `windupTicks` ≥ pro's; youth wrist shots fall in 30–44 mph, youth slap in 44–58.
  - `youth aims wider`: mean distance between youth and pro `target` over seeds > 0.1 ft, and junior's mean < youth's.
  - `hand-set speed is kept`: `speedMph: 60, level: 'youth'` gives `speedMph === 60`.
  - `plays are scaled too`: a scenario with `play: Object.values(PLAY_PRESETS)[0]` (`src/sim/plays.ts`) and `level: 'youth'` has lower `speedMph` than with `'pro'`, same seed.
- [ ] **Step 2: Run** `npx vitest run tests/sim/level.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.** Config values from Global Constraints. In both `resolveShot` paths: `const lv = cfg.level[sc.level ?? 'pro']`; multiply the random speed by `lv.speedScale` (before the clamp; not when `sc.speedMph` is set), multiply windup by `lv.windupScale` inside the existing `Math.round`, and add `lv.aimSpreadFt` to the existing aim noise (preset path: to `diff.aimNoise` in both `range` calls; play path: to `skill.aimNoise`). No new `nextFloat` calls.
- [ ] **Step 4: Run** `npx vitest run`. Expected: all pass (determinism tests unchanged).
- [ ] **Step 5: Commit** `feat(m6): shooter levels in the simulation`.

### Task 2: Level setting, menu, Settings and HUD

**Files:** Modify `src/ui/store.ts`, `src/ui/actions.ts` (`currentScenario`), `src/ui/Segmented.tsx` (add `LEVEL_OPTIONS` beside `DIFFS`), `src/ui/Menu.tsx`, `src/ui/Panels.tsx`, `src/ui/Hud.tsx`. Tests: `tests/ui/level.test.ts`, `tests/e2e/level.spec.ts`.

**Interfaces:**
- Consumes: `Level`, `LEVELS` from Task 1.
- Produces: `settings.level: Level` (default `'pro'`); `LEVEL_OPTIONS = [['youth','Youth'],['junior','Junior'],['pro','Pro']] as const`.

- [ ] **Step 1: Write failing tests.**
  - `tests/ui/level.test.ts` (store-merge pattern as in `tests/ui/gearColors.test.ts`): saved `level: 'junior'` loads as junior; `'mite'`, a number, or missing load as `'pro'`; `currentScenario().level` equals `settings.level`.
  - `tests/e2e/level.spec.ts`: `level: menu row saves and the HUD shows it` — on the main menu, in the row labelled "Level", click "Youth"; reload; saved `settings.level === 'youth'`; Face a shot; HUD text contains "Youth"; Settings shows the Level row with Youth pressed. `level: Pro shows no level in the HUD` — default start, HUD line has no "Pro".
- [ ] **Step 2: Run** `npx vitest run tests/ui/level.test.ts` and `npx playwright test tests/e2e/level.spec.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.** Store default and `LEVELS.includes` check in `merge`; `currentScenario` sets `level: settings.level`; a "Level" row directly under Difficulty in `Menu.tsx` and in the Settings panel (`Panels.tsx`), same `Segmented`; HUD appends ` · Youth` / ` · Junior` after the difficulty when `session.sim?.scenario.level` is set and not Pro. Settings note "Height, difficulty and mode apply from the next shot." becomes "Height, difficulty, level and mode apply from the next shot."
- [ ] **Step 4: Run** the two tests, then `npx playwright test tests/e2e/screens.spec.ts tests/e2e/phone.spec.ts`. Read a screenshot of the main menu at 390×844. Expected: pass; the menu fits.
- [ ] **Step 5: Commit** `feat(m6): level setting on the menu, in Settings and the HUD`.

### Task 3: Docs and checks

- [ ] FEATURES.md line "Youth, junior, and pro presets, plus outdoor, ball, and roller hockey" → `[~]`: levels built (Youth/Junior/Pro scale shot speed, windup and aim; Daily Shootout and real games stay Pro); outdoor, ball and roller not built (owner plays indoor ice only). ARCHITECTURE.md: short "Shooter levels (Milestone 6, part 9)" section. CLAUDE.md current milestone: `Milestone 6 part 9: Shooter levels (approved 2026-12-19)`, built line parts 1-8.
- [ ] `npm run lint`, `npm run typecheck`, `npx vitest run`, `npm run e2e`, `npm run build` (entry under 1,350,000 B). Commit `docs(m6): shooter levels`.
