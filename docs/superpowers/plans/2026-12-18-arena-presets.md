# Arena Presets Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Four generic arena presets (Pro arena, Old barn, Practice rink, Night game) plus Rotate, picked in Settings, changing the Medium/High broadcast look and the crowd noise.

**Architecture:** `LOOK.arenas` in `src/render/look.ts` holds one preset per arena (colours, light, crowd fill, crowd noise, ice wear, grade). The UI resolves the setting (Rotate gives one id per page load) and `Scene.tsx` passes the id to `BroadcastStage`, keyed by it so a change remounts the stage. Broadcast components take the preset as a parameter instead of reading `LOOK.arena`, `LOOK.light` and `LOOK.grade` at module load.

**Tech Stack:** React 19, @react-three/fiber 9, three 0.187, Zustand persist, Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-18-arena-presets-design.md`

## Global Constraints

- Generic looks only: no NHL or team logos, colours or real arena designs.
- Pro arena is exactly today's values; the default setting is Pro arena, so nothing changes until a player picks.
- Rotate picks one of the four at random each time the game is opened (page load). UI only, never the sim.
- Each preset changes only colours, light levels, crowd fill, ice-wear amount and the colour grade. No new geometry.
- Crowd noise follows the crowd: off in Practice rink, quieter in Old barn.
- Medium and High only; Low is unchanged and the Settings line says so.
- Changing the arena during play swaps it straight away.
- All values live in `src/render/look.ts` as `LOOK.arenas`.
- Nothing reaches the sim; replays unchanged. `src/sim` is not touched.
- Rendering code creates no new objects per frame inside `useFrame`.
- Entry download (`dist/assets/index-*.js`) stays under 1,348,855 bytes.

## Review Focus

1. A saved setting from old or bad data (`arena: 'moon'`, missing) falls back to Pro arena with no crash. Test in Task 1.
2. Switching arena mid-shot on Medium and High swaps the stage with no page errors, and the shot still completes. Test in Task 2.
3. Switching back and forth disposes the old geometry, materials, textures and environment map (the existing effect cleanups run on remount), so GPU memory does not grow. The reviewer checks the cleanups.
4. Practice rink has crowd count 0: no zero-size InstancedMesh; Crowd is simply not rendered. Test in Task 2 (screenshot run, no page errors).
5. Puck visibility on every preset: estimated ice brightness at least 90% of Pro's. Test in Task 1.

---

### Task 1: Presets, setting and picker

**Files:**
- Modify: `src/render/look.ts` (add `ArenaId`, `ARENA_IDS`, `ArenaPreset`, `LOOK.arenas`)
- Modify: `src/render/broadcast/iceWear.ts` (add `iceDarkening`; `wearStrokes` takes a scale)
- Create: `src/ui/arena.ts` (`resolveArena`, `currentArena`)
- Modify: `src/ui/store.ts` (`settings.arena`, merge check), `src/ui/Panels.tsx` (Arena row under Graphics)
- Test: `tests/ui/arena.test.ts`

**Interfaces:**
- Produces:
  - `type ArenaId = 'pro' | 'barn' | 'practice' | 'night'` and `const ARENA_IDS: readonly ArenaId[]` (in that order) in look.ts
  - `interface ArenaPreset { colors: typeof LOOK.arena; light: { hemisphere: number; key: number; environment: number; exposure: number }; crowdFill: number; crowdNoise: number; wearScale: number; grade: { whites: [number, number, number]; contrast: number; saturation: number; vignette: number } }` (crowdFill is the fraction of `LOOK.crowd[quality]`; crowdNoise 0..1; wearScale multiplies stroke counts)
  - `LOOK.arenas: Record<ArenaId, ArenaPreset>`; `pro` reuses the objects `LOOK.arena`, `LOOK.light`, `LOOK.grade`, with crowdFill 1, crowdNoise 1, wearScale 1
  - `wearStrokes(scale = 1): WearStroke[]` (counts `Math.round(n * scale)`; scale 1 gives today's exact list)
  - `iceDarkening(strokes: WearStroke[], wearAlpha: number, wearColor: string, pxPerFt: number): number`: the mean fraction the strokes darken the white ice texture, Σ(len·pxPerFt · 1 px · wearAlpha · alpha · (1 − luminance(wearColor))) / (texture area in px)
  - `settings.arena: ArenaId | 'rotate'` (default `'pro'`)
  - `resolveArena(setting: unknown, r: number): ArenaId`: `'rotate'` gives `ARENA_IDS[Math.floor(r * 4)]` (r in [0,1)); a valid id gives itself; anything else gives `'pro'`
  - `currentArena(): ArenaId`: resolves the store setting with one `Math.random()` drawn once per page load (module level)

- [ ] **Step 1: Write the failing tests** (`tests/ui/arena.test.ts`)

```ts
test('resolveArena: ids pass through, rotate spreads, junk is pro', () => {
  expect(resolveArena('night', 0.9)).toBe('night');
  expect([0, 0.3, 0.6, 0.99].map((r) => resolveArena('rotate', r))).toEqual(['pro', 'barn', 'practice', 'night']);
  expect(resolveArena('moon', 0.5)).toBe('pro');
  expect(resolveArena(undefined, 0.5)).toBe('pro');
});
test("pro preset is today's look", () => {
  expect(LOOK.arenas.pro.colors).toBe(LOOK.arena);
  expect(LOOK.arenas.pro.light).toBe(LOOK.light);
  expect(LOOK.arenas.pro).toMatchObject({ crowdFill: 1, crowdNoise: 1, wearScale: 1 });
  expect(wearStrokes(1)).toEqual(wearStrokes());
});
test('spec shape: practice empty and silent, barn half full and quieter, night full', () => {
  const a = LOOK.arenas;
  expect(a.practice).toMatchObject({ crowdFill: 0, crowdNoise: 0 });
  expect(a.barn.crowdFill).toBeCloseTo(0.5, 1);
  expect(a.barn.crowdNoise).toBeLessThan(1);
  expect(a.barn.wearScale).toBeCloseTo(2, 1);
  expect(a.practice.wearScale).toBeLessThan(0.3);
  expect(a.night.crowdFill).toBe(1);
  expect(a.night.grade.vignette).toBeGreaterThan(LOOK.grade.vignette);
});
test('puck stays visible: every preset ice at least 90% as bright as pro', () => {
  const bright = (id: ArenaId) => {
    const p = LOOK.arenas[id];
    return p.light.exposure * (1 - iceDarkening(wearStrokes(p.wearScale), LOOK.ice.wearAlpha, LOOK.ice.wearColor, LOOK.ice.wearPxPerFt));
  };
  for (const id of ARENA_IDS) expect(bright(id)).toBeGreaterThanOrEqual(0.9 * bright('pro'));
});
```

Also in that file: a saved `{ settings: { arena: 'moon' } }` loads as `'pro'`, and `{ arena: 'rotate' }` stays `'rotate'`. Drive the store's persist `merge` with a mocked localStorage and `useStore.persist.rehydrate()`.

- [ ] **Step 2: Run** `npx vitest run tests/ui/arena.test.ts`. Expected: FAIL (missing exports).

- [ ] **Step 3: Implement.** Preset values are the builder's call within the spec's descriptions (barn: warmer, dimmer light, wood-toned boards and kick plate, darker roof and walls; practice: bright flat light; night: dark stands and roof, key light on the ice stronger than the hemisphere). The 90% brightness test bounds how dim any preset may be. Settings: a row labelled `Arena` with a `Segmented` of `[['pro','Pro'],['barn','Barn'],['practice','Practice'],['night','Night'],['rotate','Rotate']]` right after the Graphics row, then `<p className={css.note}>Arena shows on Medium and High.</p>`. Store merge: keep `'rotate'` or a valid id, else `'pro'`.

- [ ] **Step 4: Run** `npx vitest run`, `npm run typecheck`, `npm run lint`. Expected: all pass.

- [ ] **Step 5: Commit** `feat(m6): arena presets, setting and picker`

### Task 2: Wire presets into the broadcast stage and crowd noise

**Files:**
- Modify: `src/render/broadcast/arena.ts` (geometry functions take `colors: ArenaPreset['colors']`, default `LOOK.arena`)
- Modify: `src/render/broadcast/BroadcastStage.tsx` (prop `arena: ArenaId`; uses `LOOK.arenas[arena]` for parts, environment intensity, exposure, hemisphere, key light, crowd count `Math.round(LOOK.crowd[quality] * crowdFill)`, ice and finish)
- Modify: `src/render/broadcast/Ice.tsx` (prop `wearScale`), `src/render/broadcast/Finish.tsx` (prop `grade`), `Crowd` rendered only when count > 0
- Modify: `src/render/Scene.tsx` (subscribe to `settings.arena`; pass `arena={currentArena()}` and `key={arena}` to `BroadcastStage`)
- Modify: `src/audio/crowd.ts` (`crowdFrame(on, tension, level = 1)` scales the bed; `crowdReact(outcome, level = 1)` scales reactions), `src/ui/session.ts` (passes `LOOK.arenas[currentArena()].crowdNoise`; the bed is on only when that level > 0)
- Test: `tests/e2e/look.spec.ts` (new test); docs: `docs/FEATURES.md`, `docs/ARCHITECTURE.md`, `CLAUDE.md`

**Interfaces:**
- Consumes: everything Task 1 produces.
- Produces: `BroadcastStage({ quality, arena }: { quality: 'medium' | 'high'; arena: ArenaId })`.

- [ ] **Step 1: Write the failing e2e test** `arena presets: screenshots, mid-shot switch` in `tests/e2e/look.spec.ts`. At 1440×900 with quality `medium` seeded in localStorage, for each of `pro, barn, practice, night`: pick it in the Settings Arena row, face a shot, wait for the outcome, and save `test-results/screens/arena-<id>.png`. Assert the four screenshot buffers differ pairwise. Then start a shot, press Esc during it, switch to Night, Resume, and expect the outcome within 20 s. Collect `pageerror` and console errors; expect none.

- [ ] **Step 2: Run** `npx playwright test tests/e2e/look.spec.ts -g "arena presets"`. Expected: FAIL (the screenshots are identical because nothing changes the stage yet).

- [ ] **Step 3: Implement** the files above. `Rink` is unchanged. Keep every existing dispose cleanup; the `key` remount reuses them.

- [ ] **Step 4: Run** the e2e test, `npx vitest run`, `npm run lint` and `npm run build` (entry chunk under 1,348,855 B). Read the four screenshots: the puck and ice lines are clear in each, there are no team marks, and the looks differ as the spec says.

- [ ] **Step 5: Docs.** FEATURES.md line 138 becomes `[x]` with a one-line summary of the four presets and Rotate. ARCHITECTURE.md gets a short "Arena presets (Milestone 6, part 5)" paragraph. CLAUDE.md's current milestone becomes `Milestone 6 part 5: Arena presets (approved 2026-12-18)`, and its built line includes parts 1-4.

- [ ] **Step 6: Commit** `feat(m6): arena presets in the broadcast stage and crowd noise`
