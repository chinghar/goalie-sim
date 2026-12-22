# Coordinated 5v5 Offensive-Zone AI — Design Spec (Milestone 6, part 19)

**Goal:** Replace scripted/independent preset skater movement with a continuous, deterministic, coordinated 5-on-5 offensive-zone AI positioning and steering engine (`src/sim/ai5v5.ts`) that compiles live possessions into `CompiledPlay`.

**Status:** approved by the owner 2026-12-22 ("1").

---

## 1. Five Distinct Offensive & Defensive Roles (`src/sim/ai5v5.ts`)
- **Offensive roles (`C`, `LW`, `RW`, `LD`, `RD`):**
  - `C`: high slot / central support; supports puck carrier, rotates with wingers on cycles, drives net when point/wing shot develops.
  - `LW` / `RW`: left (`-y`) and right (`+y`) wings; work boards, circles, behind-net cycle, maintain width, cut to slot / back door when puck is on opposite side.
  - `LD` / `RD`: left and right blue line / points; hold the offensive zone, walk the line for shooting lanes, provide D-to-D outlet, step down when defenders collapse low.
- **Defensive roles (`D_LD`, `D_RD`, `D_C`, `D_LW`, `D_RW`):**
  - Protect net front, pressure puck carrier below dots, cover slot/passing lanes, and cover high points (pinching low when puck goes deep).

## 2. Five Recognizable Offensive-Zone Patterns
- **`cycle`**: Wingers + `C` exchange passes along boards / behind net while off-puck forwards rotate (`LW` ↔ `C` ↔ `RW`).
- **`pointShot`**: Puck moves up to `LD` or `RD` at the blue line while forwards converge on the slot/net front for screens, tips, and rebounds.
- **`crossIce`**: Lateral puck movement across the royal road (`LW` ↔ `RW` or point-to-wing one-timer) exploiting defensive shifts.
- **`netDrive`**: Strong-side forward cuts toward the net while weak-side forward drives back door and `C` trails high slot.
- **`slotAttack`**: Wing or point feeds a cutting forward in the central slot while teammates hold width.
- Selected from preset (`point` → `pointShot`/`cycle`, `slot` → `slotAttack`/`netDrive`/`cycle`, `oneTimer` → `crossIce`/`pointShot`) with seeded variation so repeated possessions never look identical.

## 3. Continuous Steering, Coordination & Defensive Awareness (240 Hz, Deterministic)
- **Dynamic positional targets:** Every tick, each skater's target updates from active role (including post-pass role rotations), puck location, active pattern, and defensive state:
  - Defenders crowding carrier (`< 9 ft`) → raises pass urgency & opens support pockets.
  - Congested slot → wingers widen & point D step into lanes.
  - Low defensive collapse → `LD`/`RD` step into prime blue-line shooting lanes.
  - Pass in flight → receiver anticipates intercept point; passer immediately repositions into support/cut lane.
- **Steering physics:** Seek-with-arrival + teammate separation (`5.5 ft`) + opponent spacing (`4.2 ft`) + rink/crease avoidance + clamped acceleration (`22 ft/s²`), speed (`14–17 ft/s`), and smooth turn-rate limiting (continuous, fluid skating with `tests/ui/skate.test.ts <= 0.06`).
- **State-based puck-carrier loop (`carry` → `pass` → `receive` → `shoot`):** Skates to open space / lateral angle, avoids skating into multiple defenders, passes to highest-scored open teammate (1–3 passes over ~1.4–3.0 s), and shoots when a clear scoring opportunity develops (plus net-front screens/tips/deflections & rebounders).

## 4. Integration & Constraints
- Runs in `resolveShot` (`src/sim/shot.ts`) for all standard non-breakaway presets (`point`, `slot`, `oneTimer` when `!sc.play && !sc.release && sc.traffic == null`) — covering Free play, Full game, and Friend challenges.
- `breakaway`, `shootout`, user-authored `scenario.play`, and explicit `release`/`traffic` overrides stay untouched.
- Compiles into `CompiledPlay` (`n = 10`, 5 att + 5 def) so existing rendering, replays, Crease view, Crease Radar, wraparound tracking, callouts, and zero per-frame allocations work automatically.
- Bump `PLAN_VERSION = 3` and `CHALLENGE_VERSION = 3`.
- Pure `src/sim/` (no React/Three/DOM, `src/sim/rng.ts` + `src/sim/math.ts` only).
- Verified with new `tests/sim/ai5v5.test.ts` (role spacing, no clustering, multi-pass rotations, defensive crowding response, all 5 patterns, determinism, smooth skating `<= 0.06`), full Vitest suite, lint, typecheck, build (`< 1,355,000 B`), and Playwright e2e + screenshots.
