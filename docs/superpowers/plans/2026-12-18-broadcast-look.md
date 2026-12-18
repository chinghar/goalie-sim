# Broadcast Look Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make Goalie Sim look like a TV hockey broadcast at Medium and High quality, built in code with `three` built-ins, without touching the simulation.

**Architecture:** Low keeps today's scene path unchanged. Medium and High load a lazy `src/render/broadcast/` chunk that adds the arena, crowd, environment lighting, ice wear and reflections, and a post-processing finish. Goalie gear and players get shaped, jointed geometry built by pure (Node-testable) builders, driven only by `session.view`.

**Tech Stack:** React 19, @react-three/fiber 9, three 0.187 (`three/examples/jsm/...`), Vitest, Playwright. No new dependencies.

**Spec:** docs/superpowers/specs/2026-12-18-broadcast-look-design.md

## Global Constraints

- No change to the simulation or the Simulation Spec: `src/sim` is not edited.
- No outside 3D model, texture or image files; no new npm dependencies. Everything is generated in code, using `three` and its bundled `three/examples/jsm` modules.
- No logos, team marks, numbers, names or text on boards, jerseys or scoreboard. Uniforms generic: attacking team red, defenders near-white #e9edf2 (as today, every tier).
- Rendering code creates no new objects per frame inside `useFrame` (`npm run lint` checks it).
- `src/render/coords.ts` stays the only sim-to-Three conversion. The renderer reads only `session.view`; derived animation never feeds back into the sim.
- Low: today's rink, fog, lights and renderer settings, no tone mapping, no composer, no environment map.
- Medium: no real-time shadows; pixel ratio capped at 1.25 with 4x multisampling on the composer's render target; target 60 fps with a 1920x1080 window on built-in laptop graphics. If the cap must drop to 1.0 to hold 60 fps, that wins over sharpness.
- High: Medium plus real-time shadows, true planar reflections (`Reflector`), denser crowd, pixel ratio up to 2.
- Goalie gear shape never extends past its part box and fills at least 90% of it on each axis. Head and torso stay hidden in first person.
- Stride phase advances by distance travelled from snapshot positions, never wall-clock; a jump larger than a threshold counts as zero distance.
- Crowd starting counts: about 3,000 on Medium, about 8,000 on High, none on Low.
- Main entry chunk grows by at most about 40 KB; Medium/High extras load as a lazy chunk.
- Rendering tuning values live in `src/render/look.ts`, not `src/sim/config.ts`.

## Review Focus

1. Replay paused, slowed or scrubbed: skaters' legs freeze or slow with the replay and do not twitch on seek or restart (Task 2 stride tests).
2. A player whose saved quality is Low never downloads the broadcast chunk and sees today's look (Task 7 e2e).
3. Switching quality during play (Low → High → Medium) remounts cleanly, with no console errors and the shot still playable (Task 7 e2e).
4. Butterfly and other stances stretch pad boxes: gear still fills and stays inside (Task 1 tests cover the unit box; per-frame non-uniform scaling is kept).
5. While the lazy chunk is loading, play still works: the Low scene shows as the fallback, then swaps (Task 3).

---

### Task 1: Look values and shaped goalie gear

**Files:**
- Create: `src/render/look.ts`, `src/render/gear.ts`
- Modify: `src/render/Actors.tsx` (Goalie)
- Test: `tests/ui/gear.test.ts`

**Interfaces:**
- Produces: `look.ts` exports `LOOK` (an object of rendering tuning values; later tasks add fields such as `crowd: { medium: 3000, high: 8000 }`, `dpr: { low: 1, medium: 1.25, high: 2 }`, `msaa: 4`, `strideJumpFt`, `strideLengthFt`, colors). `gear.ts` exports `gearGeometry(part: PartName): THREE.BufferGeometry`, built for a unit box (−0.5..0.5 on each axis, local X forward, Y up, Z to the goalie's right, the same frame as today's `unitBox`), browser-API free.

- [ ] **Step 1: Write the failing test** `tests/ui/gear.test.ts`: for every name in `PART_NAMES`, the bounding box of `gearGeometry(name)` lies within [−0.5, 0.5] on each axis (tolerance 1e-6) and spans at least 0.9 on each axis.
- [ ] **Step 2:** `npx vitest run tests/ui/gear.test.ts` → FAIL (module not found).
- [ ] **Step 3:** Implement `gearGeometry` from lathe/capsule/box pieces merged with `mergeGeometries` (`three/examples/jsm/utils/BufferGeometryUtils.js`), then fit each result to the unit box. Shapes: pads with knee rolls and vertical ridges; glove with pocket and cuff; blocker with raised face; stick blade and paddle; torso chest protector; head mask with cage (seen in replay cameras). Colors: white and light grey with one generic accent from `LOOK`.
- [ ] **Step 4:** In `Goalie()`, use `gearGeometry(n)` instead of `unitBox` plus trim boxes when quality is Medium or High; keep today's boxes on Low. Keep the per-frame scale from the snapshot half extents and head/torso hidden in first person. Build geometry once, not per frame.
- [ ] **Step 5:** `npx vitest run tests/ui/gear.test.ts && npm run typecheck && npm run lint` → pass.
- [ ] **Step 6: Commit** `feat(m6): shaped goalie gear`.

### Task 2: Jointed players and stride

**Files:**
- Create: `src/render/figure.ts`, `src/render/stride.ts`
- Modify: `src/render/Actors.tsx` (Shooter, Skater)
- Test: `tests/ui/stride.test.ts`

**Interfaces:**
- Consumes: `LOOK` from Task 1 (add `strideJumpFt: 3`, `strideLengthFt: 6`).
- Produces: `stride.ts` exports `type Stride = { x: number; y: number; phase: number; has: boolean }`, `newStride(): Stride`, `stepStride(s: Stride, x: number, y: number): number` (mutates `s`, returns the phase in radians, allocates nothing). `figure.ts` exports pure builders for figure parts (helmet, torso, pants, leg with skate, arm with glove) returning `THREE.BufferGeometry`, browser-API free.

- [ ] **Step 1: Write failing tests** `tests/ui/stride.test.ts`:
  - first call after `newStride()` → phase unchanged (0);
  - same position on consecutive calls → phase unchanged (pause);
  - moving 1 ft per call for 6 calls → phase advanced by 2π·6/`LOOK.strideLengthFt` within 1e-9;
  - moving 0.5 ft per call (slow motion) → half the advance of 1 ft per call over the same number of calls;
  - a 50 ft jump (seek or restart) → phase unchanged, and the next 1 ft step advances normally.
- [ ] **Step 2:** `npx vitest run tests/ui/stride.test.ts` → FAIL.
- [ ] **Step 3:** Implement `stride.ts` and `figure.ts`. In `Shooter()` and `Skater()`, on Medium/High replace box bodies with jointed groups (hip and shoulder pivots) built from `figure.ts`, legs and arms swinging by the `stepStride` phase; Low keeps today's boxes. Keep body sizes and every existing stick/blade/puck placement rule unchanged, so the blade meets the puck at the sim's release point on the release frame. One `Stride` per actor, created in `useMemo`.
- [ ] **Step 4:** `npx vitest run tests/ui && npm run typecheck && npm run lint` → pass.
- [ ] **Step 5: Commit** `feat(m6): jointed players with distance-driven stride`.

### Task 3: Broadcast scene path, arena and lighting

**Files:**
- Create: `src/render/broadcast/BroadcastStage.tsx`, `src/render/broadcast/arena.ts`, `src/render/broadcast/envmap.ts`
- Modify: `src/render/Scene.tsx`

**Interfaces:**
- Consumes: `LOOK` (add `dpr`, arena colors, light levels).
- Produces: `BroadcastStage({ quality }: { quality: 'medium' | 'high' })`, default export of `BroadcastStage.tsx` (lazy-loaded). It renders the arena and sets `scene.environment` and the renderer's tone mapping on mount, restoring them on unmount. `arena.ts` exports pure geometry builders (`boardsGeometry`, `glassGeometry`, `standsGeometry`, `roofGeometry`) returning `THREE.BufferGeometry`. Later tasks mount `Ice`, `Crowd` and `Finish` inside `BroadcastStage`.

- [ ] **Step 1:** In `Scene.tsx`, extract today's lights, fog and `Rink` into `LowStage`. Low renders exactly today's scene. Medium/High render `<Suspense fallback={<LowStage quality={quality} />}>` around `lazy(() => import('./broadcast/BroadcastStage'))`. Pixel ratio from `LOOK.dpr`. Canvas `key={quality}` stays.
- [ ] **Step 2:** Arena per the spec's "Arena" section: white boards with yellow kick plate and cap rail, blank plain-colored ad panels, glass with stanchions (taller behind the goals) and netting above the end glass, tiered stands on all four sides with aisles and a dark upper concourse, a dark roof with emissive light banks and a blank scoreboard block. Reuse `RINK` dimensions; ice lines and nets still come from today's `Rink`.
- [ ] **Step 3:** `envmap.ts` exports `arenaEnvironment(renderer: THREE.WebGLRenderer): THREE.Texture`: an offscreen scene of bright light-bank rectangles over a dark bowl, through `PMREMGenerator.fromScene`, built once per mount and disposed on unmount. Lights: key light (shadow-casting on High only) plus the environment; fog reduced or removed. Tone mapping `ACESFilmicToneMapping` or `AgXToneMapping`, chosen by comparing screenshots; record the choice in the report.
- [ ] **Step 4:** `npm run typecheck && npm run lint && npm run build`; then check Medium and High in the browser, screenshot first person and a replay camera to `test-results/screens/`, no console errors.
- [ ] **Step 5: Commit** `feat(m6): broadcast arena and environment lighting`.

### Task 4: Ice

**Files:**
- Create: `src/render/broadcast/Ice.tsx`, `src/render/broadcast/iceWear.ts`
- Test: `tests/ui/iceWear.test.ts`

**Interfaces:**
- Produces: `iceWear.ts` exports `wearStrokes(): { x: number; y: number; len: number; angle: number; alpha: number }[]`, a fixed list (same on every call) of skate-mark strokes in rink feet, densest in both creases and slots, browser-API free. `Ice.tsx` draws them once into a `CanvasTexture` on a low-roughness ice surface; High adds a `Reflector` under a mostly opaque ice layer.

- [ ] **Step 1: Write failing test** `tests/ui/iceWear.test.ts`: two calls return equal arrays; every stroke is inside the rink (`|x| ≤ RINK.halfLength`, `|y| ≤ RINK.halfWidth`); more strokes lie within 20 ft of x = ±89 than in the neutral zone (|x| < 25).
- [ ] **Step 2:** run → FAIL.
- [ ] **Step 3:** Implement both files; mount `<Ice quality={quality} />` in `BroadcastStage`. Lines and markings stay visible above the wear.
- [ ] **Step 4:** `npx vitest run tests/ui && npm run typecheck && npm run lint` → pass; screenshot Medium and High.
- [ ] **Step 5: Commit** `feat(m6): ice wear and reflections`.

### Task 5: Crowd

**Files:**
- Create: `src/render/broadcast/Crowd.tsx`, `src/render/broadcast/seats.ts`
- Test: `tests/ui/seats.test.ts`

**Interfaces:**
- Consumes: the stand rows from `standsGeometry` (Task 3), `LOOK.crowd`.
- Produces: `seats.ts` exports `seatLayout(count: number): Float32Array` (x, y, z, yaw, colorIndex per seat; fixed pattern), browser-API free. `Crowd({ count }: { count: number })`: one `InstancedMesh` of a merged torso and head, per-instance color from a generic palette in `LOOK`, idle motion in the vertex shader via `onBeforeCompile` driven by one `uTime` uniform updated in `useFrame` with no allocation.

- [ ] **Step 1: Write failing test** `tests/ui/seats.test.ts`: `seatLayout(3000)` has length 3000·5; every seat is outside the boards (beyond the rounded rink outline plus 2 ft) and above the ice (z > 0); two calls are equal; every color index is within the palette.
- [ ] **Step 2:** run → FAIL.
- [ ] **Step 3:** Implement; mount `<Crowd count={LOOK.crowd[quality]} />` in `BroadcastStage`; seats sit on the stand rows.
- [ ] **Step 4:** tests, typecheck, lint → pass; screenshots.
- [ ] **Step 5: Commit** `feat(m6): instanced crowd`.

### Task 6: Color finish

**Files:**
- Create: `src/render/broadcast/Finish.tsx`

**Interfaces:**
- Produces: `Finish`, mounted last in `BroadcastStage`: `EffectComposer` on a `WebGLRenderTarget` with `samples: LOOK.msaa` (4), `RenderPass`, a small `ShaderPass` color grade (slightly cool whites, gentle contrast, optional faint vignette), `OutputPass`. It takes over rendering with `useFrame(..., 1)`, resizes with the canvas and is disposed on unmount.

- [ ] **Step 1:** Implement. Low (no `BroadcastStage`) still renders straight to the screen with today's settings.
- [ ] **Step 2:** `npm run typecheck && npm run lint && npm run build`; screenshots at Low, Medium and High; no console errors; HUD and replay overlays still show.
- [ ] **Step 3: Commit** `feat(m6): broadcast color finish`.

### Task 7: Screenshots, Low isolation, docs and full check

**Files:**
- Create: `tests/e2e/look.spec.ts`
- Modify: `docs/FEATURES.md`, `docs/ARCHITECTURE.md`, `CLAUDE.md`

- [ ] **Step 1: e2e** `tests/e2e/look.spec.ts`:
  - for Low, Medium and High: set quality in settings, take a shot, save screenshots of first person, a replay camera and the Real Games scorebug to `test-results/screens/look-<quality>-*.png`; no console errors;
  - Low isolation: with quality Low saved before load, record requests; no request URL contains `BroadcastStage`;
  - switching Low → High → Medium during play: no console errors and a shot still completes.
- [ ] **Step 2: Docs.** FEATURES, Milestone 6: mark what this piece covers; "Rink, lighting, crowd, and ice wear options" is `[~]` (look built, no picker). ARCHITECTURE: a "Broadcast look" section (quality paths, lazy chunk, environment map, crowd shader, gear fit rule, stride rule). CLAUDE.md "Current milestone": Milestone 6 part 1, Broadcast look (approved 2026-12-18); keep every rule; add `src/render/broadcast/` to Layout.
- [ ] **Step 3: Full check:** `npm run build && npm test && npm run lint && npm run e2e` → all pass. Entry chunk: compare `dist/assets/index-*.js` with main's 1,308,855 B; growth at most about 40 KB, broadcast code in a separate chunk.
- [ ] **Step 4: Commit** `test(m6): look screenshots and low isolation; docs`.
