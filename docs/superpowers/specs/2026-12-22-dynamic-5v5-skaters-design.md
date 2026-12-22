# Dynamic 5v5 Skater Movement — Design Spec (Milestone 6, part 18)

**Goal:** Make all non-shooter skaters move dynamically during non-breakaway attacks and glide naturally after shot release, so the game feels like live 5v5 hockey.

**Status:** approved by the owner 2026-12-22 ("1").

---

## 1. Dynamic 5v5 Movement on Non-Breakaway Presets (`src/sim/shot.ts`, `src/sim/snapshot.ts`)
- Extend `Skater` with deterministic motion fields: `startX`, `startY`, `arriveTick`, `vxAfter`, `vyAfter`.
- Add pure, allocation-free `skaterAt(k, t, out)` in `src/sim/shot.ts`:
  - **Pre-arrival (`0 <= t <= arriveTick`):** C¹ cubic Hermite interpolation from `(startX, startY)` (zero initial velocity) to `(x, y)` (arriving with velocity `(vxAfter, vyAfter)`), so every skater reaches their exact release/screen/tip/pass spot on time with zero discontinuity.
  - **Post-arrival (`t > arriveTick`):** Smooth linear deceleration over `0.8 s` (`glideS`) from `(vxAfter, vyAfter)` to `0` (`pos = end + v * (dt - 0.5 * dt^2 / glideS)`), clamped inside rink bounds and outside the crease.
  - **Facing:** Smoothly turns toward the puck/shooter (or travel direction when backchecking), computed with `Math.sqrt` only (no built-in trig).
- **Role-based paths (non-breakaway presets: `point`, `slot`, `oneTimer`):**
  - **Active `screen` / `tip`:** skates `5–7 ft` from the weak side / high slot into the screen/tip spot by `releaseTick`, then crashes toward the crease after release.
  - **Active `defender` (deflection):** steps `5–6 ft` from outside/up-ice into the shooting lane by `releaseTick`, then glides toward the net front.
  - **Active `passer` (one-timer):** skates `4–5 ft` along the wing to arrive at the pass origin by `passTick`, then coasts smoothly.
  - **Ambient attackers (up to 4):** back-door winger drives toward the far post; weak-side support slides into open slot ice; high D shifts laterally along the blue line.
  - **Ambient defenders (up to 5):** net-front D shifts across the crease front to box out; strong-side D tracks the shooter with gap control; weak-side D collapses toward the slot; high defenders backcheck down-ice.
- **No accidental blocking & clean sticks:** `bodies` collision capsules stay at the release positions (already `>= 3.5 ft` clear of the shot line). `writeSnapshot` uses the skater's live `(x, y, fc, fs)` for stick placement so sticks never stretch.
- **1-on-0 preserved:** `breakaway` and `shootout` remain 1-on-0. No extra `rng()` calls are added, so existing seeds and replays remain deterministic.

## 2. Post-Release Follow-Through on Scripted Plays (`src/sim/sim.ts`)
- Capture each skater's release velocity from `cp.track` at `cp.releaseTick` into a preallocated `playVel` buffer on `Sim`.
- For `t > cp.releaseTick`, non-rebounder skaters (excluding `cp.rebound[i]`, which `scramble()` already drives) decelerate smoothly over `0.8 s` in `sim.playPos` instead of freezing instantaneously at release, clamped inside the rink and outside the crease.

## 3. Verification
- New unit test `tests/sim/dynamic5v5.test.ts`: verifies non-breakaway skaters move pre-release, arrive at exact release/blade spots, glide post-release, stay clear of the crease, stay deterministic, and keep `breakaway`/`shootout` 1-on-0.
- Verify `tests/ui/skate.test.ts` (`<= 0.06` per-tick pose change), `tests/sim/passthrough.test.ts` (0 pass-throughs), full Vitest suite, `npm run lint`, `npm run typecheck`, `npm run build` (`< 1,355,000 B`), and Playwright e2e + desktop/mobile screenshots.
