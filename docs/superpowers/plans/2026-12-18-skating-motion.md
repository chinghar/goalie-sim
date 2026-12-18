# Skating Motion Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the walking leg swing of the shooter and other skaters (Medium and High) with hockey skating: push-and-glide stride, knee bend, lean, weight shift, then turns, crossovers and backward skating.

**Architecture:** A pure, browser-free module (`src/render/skate.ts`) turns each player's motion (speed, travel direction relative to facing, turn rate, all read from the last two sim snapshots) plus the existing distance-driven stride phase into joint angles. A jointed rig (`src/render/rig.ts`, plain three.js objects) applies those angles and drops the pelvis so the lower skate blade sits on the ice. `Actors.tsx` builds one rig per player and drives it each frame. Mode weights are continuous functions of motion, so there is no blend state and no clock: the pose is a pure function of the snapshots plus the stride phase.

**Tech Stack:** TypeScript, three 0.187, @react-three/fiber 9, Vitest (Node), Playwright.

**Spec:** `docs/superpowers/specs/2026-12-18-skating-motion-design.md` (approved 2026-12-18). Read it before any task.

## Global Constraints

- `src/sim` is not edited. Shot outcomes stay identical. The renderer reads only `session.prev`, `session.cur`, `session.view` and `session.sim.tick`; nothing feeds back into the sim.
- Rendering code creates no new objects per frame inside `useFrame` (`npm run lint` checks `new`, `.clone(`, array literals, spreads, `.map/.filter/.slice/.concat`, template literals).
- Tuning values live in `src/render/look.ts` under `LOOK.skate`.
- Low quality is unchanged: box players, today's shooter leg swing (`Math.sin(prog * 14) * 0.35`), static Low skaters.
- Medium and High get identical motion.
- No outside model or animation files, no new npm dependencies.
- Body sizes, colours and player positions stay as today. Stick blade and puck stay exactly where the sim puts them: the rig's pose never moves a stick.
- Generic uniforms only; no logos.
- Units: feet, seconds, radians. Rig local axes: X forward, Y up, Z to the player's right (as `src/render/figure.ts`).
- Ruling (plan): stride phase keeps advancing from `session.view` with `stepStride` as today (the spec's "from cur vs prev" was a designer's call). Linear blending inside a tick makes the result equal to the per-tick path up to float error, so replays repeat to within 1e-6 rad. Task 1 updates the spec line.
- Ruling (plan): "glide" is chosen by a speed band, not by deceleration, because deceleration needs three ticks of history and this plan keeps the pose stateless.
- Full check before every commit that touches code: `npm run build && npm test && npm run lint`. `npm run e2e` in Tasks 3 and 5.

## Review Focus

1. A slot reused by another skater, or a restart, makes `cur - prev` a big jump for one tick; the pose must not spike. Expect: a jump over `LOOK.strideJumpFt` reads as speed 0. (Test in Task 1.)
2. An empty slot or unset facing gives `fc = fs = 0`; expect a finite pose, no NaN. (Test in Task 1.)
3. Very fast carries (a shooter at 40+ ft/s, or bad data): expect angles clamped within joint limits, not wild. (Test in Task 1.)
4. Shooter windup and release under a leaning, dropped torso: expect the blade still meets the puck at the sim's release point, because the stick hangs off the root, not the rig's torso. (Structure in Task 3; the reviewer checks the scene graph and the release screenshot.)
5. Paused or held at release mid-stride: expect a frozen pose with no drift, since prev and cur do not change. (Test in Task 1: same inputs, same pose; Task 3 wires only those inputs.)

---

### Task 1: Skating pose function, stage 1 (stand, glide, forward stride)

**Files:**
- Create: `src/render/skate.ts`
- Modify: `src/render/look.ts` (add `LOOK.skate`)
- Modify: `docs/superpowers/specs/2026-12-18-skating-motion-design.md` (the "Stride phase should advance from the per-tick snapshots" sentence: replace with the plan ruling above)
- Test: `tests/ui/skate.test.ts`

**Interfaces:**
- Consumes: `DT` from `src/sim/config.ts`; `LOOK.strideJumpFt` from `src/render/look.ts`.
- Produces:
  ```ts
  export type Motion = { speed: number; travel: number; turn: number };
  // speed ft/s >= 0; travel = travel direction relative to facing, radians in (-PI, PI], 0 forward, + to the player's left;
  // turn = facing yaw rate rad/s, + turning left.
  export type LegPose = { flex: number; abduct: number; twist: number; knee: number; ankle: number };
  // flex: hip forward (+) / back (-) about Z; abduct: leg out to its own side (+) about X; twist: toe out (+) about Y;
  // knee: bend (>= 0); ankle: forward lean of the shin over the skate (>= 0).
  export type Pose = { shift: number; lean: number; roll: number; twist: number; legL: LegPose; legR: LegPose };
  // shift: pelvis lateral offset ft, + right; lean: torso forward pitch; roll: whole-body side lean, + right side down; twist: torso yaw, + left.
  export const newMotion: () => Motion;
  export const newPose: () => Pose;
  export function motionFrom(x0: number, y0: number, fc0: number, fs0: number, x1: number, y1: number, fc1: number, fs1: number, out: Motion): Motion;
  export function skatePose(phase: number, m: Motion, out: Pose): Pose;
  ```
  Positions and facing are sim-frame (x, y, facing cos/sin); snapshot 0 is `prev`, 1 is `cur`.

- [ ] **Step 1: Write the failing tests** in `tests/ui/skate.test.ts`:
  - `motionFrom`: moving +x at 20 ft/s while facing +x gives `speed` 20 (±1e-9), `travel` 0; facing -x gives `|travel|` = PI; facing +y gives `travel` = -PI/2 (moving to the player's right).
  - `motionFrom`: a jump bigger than `LOOK.strideJumpFt` between the two snapshots gives `speed` 0.
  - `motionFrom`: `fc = fs = 0` on both snapshots gives finite `travel` and `turn`.
  - `motionFrom`: facing rotating left by 0.01 rad in one tick gives `turn` ≈ 0.01 / DT.
  - `skatePose` deterministic: two calls with equal inputs into two fresh poses give `toEqual` results.
  - Stand: at `speed` 0, `legL` equals `legR` mirrored (`flex`, `knee`, `ankle` equal; `abduct` equal), `knee >= LOOK.skate.standKnee - 1e-9`, `shift` 0.
  - Stride: at `speed` 20, sweeping `phase` over [0, 2π) in 64 steps, max `legL.abduct >= 0.25`; `legL` at `phase` equals `legR` at `phase + π` for every field (alternating legs).
  - Lean grows with speed: `lean` at 25 > `lean` at 8 > `lean` at 0.
  - Weight shift: during the left leg's push (max `legL.abduct`), `shift` is toward the right leg (`> 0`).
  - Shoulder swing: at `speed` 20, `twist` at the left leg's max push and at the right leg's max push have opposite signs and `|twist| >= 0.05`.
  - Continuity: sweeping `speed` 0 to 35 in steps of 0.05 and `phase` by `2π * 0.05 / LOOK.strideLengthFt` per step, no field of the pose changes by more than 0.06 rad (or 0.06 ft for `shift`) between steps.
  - Clamp: at `speed` 200 every angle is finite and `|angle| <= 1.6`.
- [ ] **Step 2: Run** `npx vitest run tests/ui/skate.test.ts`. Expected: FAIL, module not found.
- [ ] **Step 3: Implement `src/render/skate.ts` and `LOOK.skate`.**
  - `motionFrom`: velocity = (cur - prev) / `DT`; distance over `LOOK.strideJumpFt` gives speed 0; `travel = atan2` of velocity in the facing frame (0 when speed is near 0 or facing is zero); `turn` = signed angle from facing 0 to facing 1 over `DT` (0 when either facing is zero).
  - `skatePose`: three weights from speed only, each a smoothstep so they are continuous: stand (below `LOOK.skate.standBelow`), glide (band up to `LOOK.skate.strideFrom`), stride (from `strideFrom`, full by `strideFull`). Pose = weighted sum of a stand pose (ready crouch, both knees `standKnee`), a glide pose (both blades down, knees bent) and a stride pose driven by `phase`: one cycle = left push then right push; the pushing leg abducts, extends back (negative flex) and straightens the knee; the weight leg bends deep (`strideKnee`); pelvis shifts toward the weight leg; torso `twist` counter-rotates the shoulders against the pushing leg (the spec's arm swing, since both hands stay on the stick); torso leans forward from `leanStand` to `leanTop` by speed up to `topSpeed`. Stride amplitude scales with speed up to `topSpeed`, then holds.
  - `LOOK.skate` holds every threshold and amplitude named above (starting values are the builder's; tune in Task 3 against screenshots). No `Math.random`, no clock.
  - Update the spec sentence (see Files).
- [ ] **Step 4: Run** `npx vitest run tests/ui/skate.test.ts` then `npm run build && npm test && npm run lint`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(m6): skating pose function (stand, glide, stride)`.

---

### Task 2: Jointed skater rig

**Files:**
- Create: `src/render/rig.ts`
- Modify: `src/render/figure.ts` (split `leg()` at the knee into `thigh()` and `shin()`; export `thighGeometry()`, `shinGeometry()`; `legGeometry` stays until Task 3 removes its last use)
- Test: `tests/ui/rig.test.ts`

**Interfaces:**
- Consumes: `Pose`, `newPose`, `skatePose`, `newMotion` from Task 1; `torsoGeometry`, `armGeometry`, `helmetGeometry` from `figure.ts`.
- Produces:
  ```ts
  export type Leg = { hip: THREE.Object3D; knee: THREE.Object3D; ankle: THREE.Object3D; blade: THREE.Object3D };
  export type Rig = {
    root: THREE.Group; pelvis: THREE.Group; torso: THREE.Group;
    torsoMesh: THREE.Mesh; armL: THREE.Mesh; armR: THREE.Mesh;
    shoulderL: THREE.Vector3; shoulderR: THREE.Vector3; // shoulder points in torso-local space
    legL: Leg; legR: Leg;
  };
  export function makeRig(jersey: string, material: THREE.Material, kind: 'shooter' | 'skater'): Rig;
  export function applyPose(rig: Rig, pose: Pose): void;
  ```
  - `kind` keeps today's per-figure torso layout: shooter torso mesh at (0.1, 3.55, 0) with Z rotation -0.25, helmet at (0.4, 4.85, 0), shoulders at (0.3, 4.25, ±0.62); skater torso at (0.05, 3.55, 0) with Z rotation -0.15, helmet at (0.2, 4.85, 0), shoulders at (0.17, 4.3, ±0.62). These are root-local today; in the rig they become torso-local around a torso pivot at hip height (2.6), so the zero pose draws exactly today's figure.
  - Hips at (0, 2.6, ±0.35); thigh length 1.25 (hip to knee), knee to blade bottom 1.35 (today's leg is 2.6 from hip to blade bottom: capsule pieces at -0.7 and -1.7, skate at -2.35, steel at -2.55).
  - `blade` is an empty `Object3D` at the bottom-centre of the steel.
  - `applyPose` sets joint rotations (hip: `flex` about Z, `abduct` about X signed outward per side, `twist` about Y; knee: `-knee` so the shin folds back; ankle: `ankle`), pelvis Z offset `shift`, whole-pelvis roll `roll`, torso `lean` (about Z, forward = negative Z rotation as today's -0.15) and `twist` (about Y); then updates world matrices and lowers the pelvis so the lower of the two blade points is at root-local y = 0. It allocates nothing (module-level scratch vectors).

- [ ] **Step 1: Write the failing tests** in `tests/ui/rig.test.ts` (Node, real three objects):
  - Zero pose (`newPose()` with all zeros) for both kinds: both blade points at root-local y = 0 (±0.01) and z = ±0.35; helmet mesh world position equals today's (shooter (0.4, 4.85, 0), skater (0.2, 4.85, 0)) within 0.01.
  - Stand pose (`skatePose(0, speed 0)`): both blades at y = 0 (±0.01); pelvis lower than at zero pose.
  - Stride at speed 20, `phase` over [0, 2π) in 64 steps: min blade y = 0 (±1e-6) at every step; the pushing leg's blade (the leg with larger `abduct`) is at most 0.35 ft above the ice.
  - `applyPose` twice with the same pose gives the same world matrices (no accumulation).
- [ ] **Step 2: Run** `npx vitest run tests/ui/rig.test.ts`. Expected: FAIL, module not found.
- [ ] **Step 3: Implement** `figure.ts` split and `rig.ts` as specified. Geometry built once per kind and jersey (reuse `figure.ts` caching).
- [ ] **Step 4: Run** `npx vitest run tests/ui/rig.test.ts` then `npm run build && npm test && npm run lint`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(m6): jointed skater rig with ice contact`.

---

### Task 3: Wire the rig into the shooter and skaters (stage 1), screenshots, stop for the owner

**Files:**
- Modify: `src/render/Actors.tsx` (`Shooter` and `Skater` shaped paths)
- Modify: `src/render/stride.ts` and `tests/ui/stride.test.ts` (delete `legSwing` and its test; keep `stepStride`)
- Modify: `src/render/look.ts` (delete `strideSwingRad`; tune `LOOK.skate`)
- Modify: `src/render/figure.ts` (delete `legGeometry` if now unused)
- Modify: `tests/e2e/look.spec.ts` (new skating screenshot test)

**Interfaces:**
- Consumes: Tasks 1 and 2; `stepStride`, `newStride` from `stride.ts`; `session.prev`, `session.cur`, `session.view`.

- [ ] **Step 1: Add the e2e test** `skating screenshots: medium` in `tests/e2e/look.spec.ts`: set quality `medium` (existing `setQuality`), open Real games → Collections → Penalty kills → first row → Start, move the mouse to (720, 450), then take first-person screenshots at 500, 900 and 1300 ms after Start as `skating-medium-fp-1.png` … `-3.png`; after the outcome shows, press `r` then `3`, wait 600 and 1200 ms, screenshot `skating-medium-replay-1.png` and `-2.png`. Assert no page errors (existing `collectErrors`).
- [ ] **Step 2: Wire `Shooter` (shaped path only).**
  - One rig per component from `makeRig(LOOK.figure.attack, FIG_MAT, 'shooter')` in `useMemo`, mounted with `<primitive object={rig.root} />` inside the existing `root` group. One `Motion` and one `Pose` per component in `useMemo`.
  - The shooter's body point for a snapshot buffer is today's formula (carry point minus the carry offset, using that buffer's facing, hand and shot type). Compute it for `session.prev` and `session.cur` into scratch numbers, call `motionFrom`, then `skatePose(stepStride(stride, viewBodyX, viewBodyY), motion, pose)` and `applyPose`.
  - Sticks stay off the rig: the existing `torso` ref group keeps holding `{sticks}` and keeps today's windup twist (`torso.current.rotation.y`); the rig's torso gets `pose.twist` plus the same windup twist. The skating pose never moves the stick group.
  - Arms: re-aim `rig.armL` / `rig.armR` each frame at the stick hand points (today's hand computation), converted into torso-local space with scratch vectors; scale `y = len / ARM_REACH`, clamped to [`LOOK.skate.armStretchMin`, `armStretchMax`].
  - Low path: unchanged.
- [ ] **Step 3: Wire `Skater` (shaped path only).** Same pattern with `makeRig(..., 'skater')`; on role change swap `rig.torsoMesh.geometry`, `rig.armL.geometry`, `rig.armR.geometry` as today; motion from `session.prev` / `session.cur` at the slot's x, y, facing; stick placement unchanged (world-placed from the hands point to the sim blade); arms re-aimed at that hands point as in Step 2. Low path unchanged.
- [ ] **Step 4: Delete** `legSwing`, its test, `LOOK.strideSwingRad` and `legGeometry` if unused (grep first).
- [ ] **Step 5: Run** `npm run build && npm test && npm run lint && npm run e2e`. Expected: all pass, 28 e2e tests.
- [ ] **Step 6: Tune** `LOOK.skate` by looking at `test-results/screens/skating-medium-*.png` (rerun the e2e test after each change): skaters crouched, pushing to the side, feet on the ice, sticks and puck where they were. Rerun the full check after the last change.
- [ ] **Step 7: Commit** `feat(m6): skating stride on shooter and skaters`.
- [ ] **Step 8: STOP.** Report to the controller with the screenshot paths. The owner watches stage 1 in the game (`npm run dev`, Medium) and reacts before Task 4 starts. Any tuning the owner asks for is done here and committed as `tune(m6): ...`.

---

### Task 4: Turns, crossovers and backward skating (stage 2)

**Files:**
- Modify: `src/render/skate.ts`, `src/render/look.ts`
- Test: `tests/ui/skate.test.ts`

**Interfaces:**
- Consumes/produces: same signatures as Task 1; adds only `LOOK.skate` values.

- [ ] **Step 1: Write the failing tests** (add to `tests/ui/skate.test.ts`):
  - Turn lean: at `speed` 20, `turn` +1.5 (left), `roll` < 0 (left side down); `turn` -1.5 gives `roll` > 0; `|roll| <= LOOK.skate.rollMax`.
  - Crossover: at `speed` 20, `turn` above `LOOK.skate.crossoverTurn` to the left, some `phase` in a 64-step sweep has `legR.abduct < 0` (the outside right leg crosses inside the midline); below the threshold `legR.abduct >= 0` at every phase.
  - Backward: `travel` = PI at `speed` 12 gives `lean <= LOOK.skate.backLean + 1e-9` and, at some phase, a leg with `twist < 0` (heel out) and `abduct > 0` (C-push); `travel` 0 at the same speed gives neither negative `twist`.
  - Continuity: sweeping `travel` from 0 to PI in 200 steps at speed 12 and fixed phase, and `turn` from -3 to 3 in 200 steps at speed 20, no field changes by more than 0.06 between steps.
  - All Task 1 tests still pass unchanged.
- [ ] **Step 2: Run** `npx vitest run tests/ui/skate.test.ts`. Expected: new tests FAIL.
- [ ] **Step 3: Implement.** Weights stay continuous smoothsteps: backward weight from `|travel|` between `LOOK.skate.backFrom` (about 1.6 rad) and `backFull` (about 1.95, the spec's ~110°); turn lean `roll = clamp(-k * speed * turn)` to `rollMax`; crossover weight from `|turn|` between `crossoverTurn` and `crossoverFull`, which makes the outside leg's recovery pass inside the midline. Backward stride: upright torso (`backLean`), knees bent, alternating heel-out C-pushes driven by the same `phase`.
- [ ] **Step 4: Run** `npx vitest run tests/ui/skate.test.ts` then `npm run build && npm test && npm run lint`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(m6): turns, crossovers and backward skating`.

---

### Task 5: Stage 2 screenshots, docs, full check

**Files:**
- Modify: `tests/e2e/look.spec.ts` (only if a defender backing up or a turning attacker is not visible in the Task 3 screenshots: add one more real-game screenshot from a collection that shows one; name it `skating-medium-stage2-*.png`)
- Modify: `docs/ARCHITECTURE.md` (add a "Skating motion" paragraph under "Broadcast look": `skate.ts` pure pose from prev/cur snapshots plus distance-driven phase; `rig.ts` joints and ice contact; Low unchanged)
- Modify: `docs/FEATURES.md` (Milestone 6 line "Rink, lighting, crowd, and ice wear options": append that players skate with a hockey stride, turns, crossovers and backward skating on Medium and High)
- Modify: `CLAUDE.md` (current-milestone line: "Milestone 6 part 2: Skating motion (approved 2026-12-18)"; keep the rest of the line)

- [ ] **Step 1: Run** `npm run e2e` and look at `test-results/screens/skating-medium-*.png`; tune `LOOK.skate` turn and backward values if a pose reads wrong.
- [ ] **Step 2: Update the three docs** as listed.
- [ ] **Step 3: Run** `npm run build && npm test && npm run lint && npm run e2e`. Expected: all pass. Record the entry chunk size from the build output; it must stay under 1,348,855 B (main at `41d3151` was 1,308,855 B, budget about 40 KB).
- [ ] **Step 4: Commit** `docs(m6): skating motion` (with any tuning in the same commit).
