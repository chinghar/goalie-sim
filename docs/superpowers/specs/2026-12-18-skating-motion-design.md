# Skating Motion (Milestone 6, realistic look part B): design

Status: approved by the owner, 2026-12-18.

## Intent

After the broadcast look (part A, merged at `88ab073`), the owner says what still makes the players look like a game is the skating motion. Today a skater's legs swing forward and back at the hip like walking (`legSwing` in `src/render/stride.ts`): no knee, no push to the side, no glide, an upright fixed torso. This piece replaces that with hockey skating worked out in code from how each player moves. It does not change the players' bodies.

Part A's spec listed "lifelike human models from outside files" as part B. The owner chose code-written motion on today's figures instead (approach 1 below). Outside bodies stay possible later if the bodies still look wrong once the motion is right.

## Goals

- The shooter and every other skater (screen, tip, passer, defender) skate like hockey players on Medium and High:
  - **Forward stride:** each leg pushes out to the side and back, then the skater glides on the other leg. Deep knee and ankle bend, forward body lean, side-to-side weight shift through hips and shoulders, free arm swinging across the body.
  - **Speed:** stride length and rate grow with speed. Slowing down glides on both blades. Standing still is a ready crouch.
  - **Turns:** the body leans into the curve, lean set by how sharp the turn is. Sharp turns switch to crossovers (outside leg steps over the inside one).
  - **Backward skating:** a skater moving opposite to where they face (defenders backing up) skates backward with C-shaped pushes.
- The owner watches the forward stride in the game first and reacts before turns and backward skating are added.

## Non-goals

- No change to the simulation or the Simulation Spec. `src/sim` is not edited. Shot outcomes stay identical.
- No change to bodies, gear, jersey colours or the goalie. Goalie movement stays as today.
- No change to the shooting motion (windup, release, follow-through) beyond letting the legs and torso keep skating under it while the shooter is still moving.
- Low quality keeps today's box players and today's simple leg swing.
- No outside model or animation files, no new npm dependencies.

## Anti-goals (would make this a failure even if it works)

- Stick blade or puck no longer where the sim puts them. The stick and the puck are sim truth; the body moves around them.
- A player drawn somewhere other than the sim position, or a pushing foot that visibly slides on the ice. During a push the pushing skate grips and moves back relative to the body at about ground speed; the gliding skate travels with the body, as it does on real ice. This is hand-tuned from the stride phase, not foot IK. (Designer's call.)
- A pose that jumps when the game is paused, held at release, or resumed. Pausing freezes the pose mid-stride.
- Different poses for the same moment on two runs of the same replay.
- New objects created per frame inside `useFrame` (project rule; `npm run lint` checks it).
- Frame drops at Medium on a typical laptop (part A's target: 60 fps at 1920x1080 on Intel Iris Xe or Apple M1 class).

## Constraints

- All code in `src/render`. Tuning values in `src/render/look.ts` (`LOOK`), as part A.
- The renderer reads only the session snapshots. Motion is derived from them and never feeds back into the sim.
- Snapshot facts (from `src/sim/snapshot.ts` and `src/ui/session.ts`):
  - Shooter: carry x, y, facing cos/sin, phase, progress, hand, shot type, skating flag. The body position is the carry point minus the carry offset (see `Shooter` in `src/render/Actors.tsx`).
  - Other skaters: x, y, facing cos/sin, role, animation 0..1, stick blade x, y, z (up to 9 slots).
  - No velocities. `session.prev` and `session.cur` are the last two sim ticks, `DT` apart; `session.view` blends them. When paused or held, neither changes. On restart both are set to the same snapshot.
- Velocity and turn rate come from `cur - prev` over `DT` (one sim tick), not from the wall clock or render frame time, so they are frame-rate independent, freeze when paused and repeat exactly on a replay. Smoothing, if any, must also advance per sim tick, not per render frame. (Designer's call.)
- Stride phase keeps advancing by distance travelled, as today, so feet stay planted relative to ground speed. Jumps larger than `LOOK.strideJumpFt` still count as zero.
- Arms: the stick-hand arms keep tracking the stick hands (part A ruling). The arm swing in the stride applies only to a hand that is not on the stick; when both hands are on the stick (shooter, skaters with stick down), the swing shows through shoulder and torso rotation instead.
- Body sizes and the skater's position stay as today, so screens, lanes and sightlines don't change.
- Arms stay one segment scaled to reach the stick hands, as part A. Lean and twist change the shoulder-to-hand length; the stretch is clamped to a tuning range so arms never look rubbery. An elbow is not in this piece. (Designer's call.)
- No camera changes. The stick and puck are drawn from the sim as today, so lean cannot move them; the body may pass in front of them as a real player's would.
- Sim paths: preset shots place other skaters standing still; scripted plays and real games move them along compiled per-tick tracks (`src/sim/play.ts`). Attackers face their heading; defenders skate to spots while facing the puck, so sideways and backward travel happen in real plays. Tracks are continuous per tick; slot reassignment or a restart shows as a position jump.
- Replays only run forward. There is no seek or rewind. Restart sets `prev` equal to `cur`, so the pose may change once on restart, as the player position already does. (Designer's call.)
- Per-player state (stride phase, smoothing, blend) must give the same pose for the same sim tick on two runs of the same replay, whatever the render frame rate. Stride phase stays driven by `stepStride` on `session.view`, as today; the pose is a stateless function of phase and motion (no blend state, no clock), and glide is chosen by a speed band, not deceleration. (Plan ruling.)

## Approaches considered

1. **Skating motion written in code on today's figures (chosen by the owner).** Add knees, a sideways push-and-glide stride, lean, weight shift, turns, crossovers and backward skating, all derived from snapshot motion. No files, no dependencies, exact match to sim paths, testable in Node. Quality limited by hand-tuning; bodies stay simple.
2. **Outside human models with recorded skating clips.** Most real if good clips exist, but reusable hockey skating motion capture is scarce, clips do not follow the sim's paths (foot sliding), and it adds megabytes and licence checks.
3. **Outside human model driven by the code motion from 1.** Lifelike body with exact paths, but most of the work of 1 and 2 plus the download and licences.

## Design

### Figure joints

- Legs split into thigh and shin with a knee joint, plus an ankle so the skate blade stays flat on the ice. Hip joints rotate in all three directions (forward/back, out to the side, twist).
- Torso pivots at the hips for forward lean, side lean and twist; the helmet follows the torso.
- Same sizes and colours as today's `figure.ts` parts; the existing leg geometry is split at the knee.
- Shared by `Shooter` and `Skater`. The pose logic is a pure function so it can be tested in Node without a browser.

### Motion state per player

- From the snapshots each tick: ground speed, direction of travel relative to facing (forward, sideways, backward), and turn rate (change in travel direction per tick).
- Mode chosen from those: stand (ready crouch), forward stride, glide (slowing), crossover (sharp turn), backward. Changes between modes blend over a short time (tuning value) so poses never snap.

### Forward stride

- Phase advances by distance as today. One full cycle is a left push plus a right push.
- During a push, the pushing leg extends out to the side and back from a bent knee while the other leg carries the weight with a deep knee bend. Recovery brings the pushing leg back under the body.
- The skate blade of the weight leg stays flat on the ice; the pushing skate's toe stays near the ice through the push.
- Hips and shoulders shift toward the weight leg; the torso leans forward, more at higher speed.
- Stride length and lean scale with speed between a slow and a top-speed tuning value.

### Turns and crossovers

- Lean into the turn by an angle from speed and turn rate, clamped to a tuning maximum.
- Above a turn-rate threshold, the stride becomes crossovers: the outside leg steps over the inside leg on each cycle.

### Backward skating

- When travel is more than a set angle away from facing (tuning value, about 110°), skate backward: knees bent, upright back, alternating C-shaped pushes with heels out.

### Stand and glide

- Below a speed threshold: ready crouch, knees bent, stick down, small idle sway only if it advances per sim tick (otherwise none).
- Slowing with no push: glide on both blades, knees bent.

### Shooter during the shot

- While skating in (phase 1, skating flag set): full skating motion.
- During windup and release the legs keep the current mode (stride or glide) and the existing windup torso twist adds on top. A one-timer shooter who stands and waits uses the stand pose, as today.

### Quality tiers

- Medium and High: the new motion, identical on both.
- Low: unchanged (box players, today's leg swing).

### Build order

1. Figure joints and the forward stride, stand and glide. The pose function and its state are designed for all modes from the start, so stage 2 adds modes without reworking stage 1. The build stops here so the owner can watch it in the game and react.
2. After the owner's reaction (and any tuning it asks for): turns, crossovers and backward skating.

The plan covers both stages, with the stop after stage 1 as a task boundary. (Designer's call.)

## Testing and checks

- Existing sim, UI and e2e tests pass unchanged: `npm run build && npm test && npm run lint && npm run e2e`.
- Node unit tests for the pure pose function:
  - Same inputs give the same pose (no hidden state, no clock).
  - Zero speed gives the stand pose; the pose does not change when inputs stay the same (pause).
  - Weight-leg skate stays at ice level through a forward stride cycle (within a small tolerance).
  - Travel opposite to facing selects backward skating; a sharp turn selects crossovers and leans into the turn.
  - Mode changes blend: no pose angle jumps more than a set amount between consecutive ticks.
- Playwright screenshots of the first-person view and a replay camera at Medium with skaters mid-stride, saved under `test-results/screens/` for the owner. No pixel-diff assertions.
- Main entry chunk stays within part A's budget (about 40 KB over `41d3151` in total; currently +12.8 KB).
- Frame rate: the owner checks Medium on a typical laptop; the extra cost is a few joint transforms per player.

## Left to the builder

- Exact joint angles, thresholds, blend times and smoothing, tuned against the game and screenshots.
- How the leg geometry is split and how joints are nested in the scene graph.
- File layout inside `src/render`.

## Later pieces (not this one)

- Lifelike human bodies from outside files, if the bodies still look wrong once the motion is right.
- Goalie movement (T-push, shuffle) animation.
- Hockey stops with spray.
