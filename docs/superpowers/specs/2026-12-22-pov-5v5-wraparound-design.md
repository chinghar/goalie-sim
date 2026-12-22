# Goalie POV, 5v5 Presence & Wraparound Tracking (Milestone 6, part 17) — design

Status: approved by the owner 2026-12-22 ("1").

## Intent

Fix three real-play issues reported by the owner:
1. **Goalie POV showing the goal & body coverage:** give players a **Crease view** live camera option so they can see their goalie body, pads, glove/blocker coverage, and the goal frame/posts behind them.
2. **Realistic 5v5 skaters & more deflections (non-shootout modes):** populate non-shootout, non-breakaway scenarios with realistic 5v5 offensive-zone skaters (attackers + defenders) and increase tip/deflection frequency.
3. **Wraparound camera & goalie tracking:** fix the goalie yaw tracking cutoff (`dx < -0.5` and `postL`/`postR` `alphaTarget = 0`) that froze the camera on wraparounds and caused unavoidable goals.

## Goals

### 1. Live Camera: `First person` vs `Crease view`
- `settings.liveCamera: 'firstPerson' | 'crease'` (default `'firstPerson'`, persisted in `store.ts`), toggled in **Settings** (`Live camera`: `First person` / `Crease view`).
- Purely visual in `src/render/CameraRig.tsx` (tuning in `LOOK.creaseCam` in `src/render/look.ts`: `backFt: 4.8, upFt: 1.8, lookAheadFt: 24, fovDeg: 68`). Positions the camera slightly behind and above the goalie's shoulders/crossbar so the red posts, goalie body/pads/hands, crease paint, and incoming shooter are all clearly in view.
- `MaskView` hides automatically when `liveCamera === 'crease'`.
- `src/sim/` is unaffected — replays and determinism remain 100% identical.

### 2. Realistic 5v5 Presence & More Deflections
- **Higher tip & deflection rates (`src/sim/config.ts`):**
  - `DEFAULT_CONFIG.traffic.chance`: `{ easy: 0.15, medium: 0.45, hard: 0.65 }` (up from `0 / 0.25 / 0.45`).
  - Traffic split: 25% screen, 35% tip, 40% deflection (previously 33/33/33).
  - `FULL_GAME.traffic`: `{ none: 4, screen: 2, tip: 2, deflection: 2 }` (doubles tip/deflection share).
- **5v5 skaters on preset shots (`src/sim/shot.ts`):**
  - For `point`, `slot`, and `oneTimer` (leaving `breakaway` 1-on-0), fill the offensive zone with realistic 5v5 skaters (up to 9 total other skaters = 4 teammates of the shooter + 5 defending skaters, fitting within existing `MAX_SKATERS = 9` in `snapshot.ts`).
  - Ambient skaters are placed in realistic offensive-zone roles (weak-side wing, point D, slot support, defending D covering net-front and lanes), kept clear of the puck's flight corridor so they don't accidentally interfere with the active shot/screen/tip/deflector.
- **5v5 scripted plays (`src/sim/plays.ts`):**
  - Enrich `crossIce`, `wraparound`, and `scramble` to full 5v5 (5 attackers + 5 defenders), and add a trailing backchecking defender to `twoOnOne`. Leave `shootout` 1-on-0.
- **Version bumps:** bump `PLAN_VERSION` (`src/fullgame/version.ts`) and `CHALLENGE_VERSION` (`src/challenge/challenge.ts`) since shot/play seeds now include 5v5 skaters and updated traffic weights; update the pinned snapshot in `tests/sim/challenge.test.ts`.

### 3. Wraparound Tracking & Post Sealing (`src/sim/goalie.ts`)
- **Root causes found:**
  - `goalie.ts:122`: `if (track && dx < -0.5)` stops turning the goalie as soon as the puck carrier skates near or behind the goal line (`x >= g.x - 0.5`).
  - `goalie.ts:99`: holding `Q` (`postL`) or `E` (`postR`) forces `alphaTarget = 0` (staring straight down-ice) instead of angling toward the puck/post.
- **Fix:**
  - Raise `DEFAULT_CONFIG.goalie.maxYaw` from `1.2` to `1.55` rad (~89°) and `yawRate` from `5` to `7` rad/s.
  - While `track` is true and `dx * dx + dy * dy > 0.25`:
    - In normal stances: track `clamp(datan2(-dy, -dx), -G.maxYaw, G.maxYaw)` even when the puck is behind the goal line (`dx >= 0`), so the goalie smoothly rotates toward the post the puck is wrapping to.
    - In `postL` / `postR`: when the puck is on that post's side (`(postL && dy < 0) || (postR && dy > 0)`), angle toward the puck (clamped to `[-G.maxYaw, G.maxYaw]`) so hugging the post seals the wraparound and keeps the shooter in view.

## Constraints

- `src/sim/` stays pure and deterministic (`rng.ts`, `math.ts`, zero browser/Three imports).
- Zero per-frame allocations in `useFrame`.
- Entry download stays well under 1,355,000 B (currently 1,337,707 B).
- Unit tests verify wraparound tracking + saveability and 5v5 skater counts; Playwright tests + desktop (`1440×900`) and mobile (`390×844`) screenshots verify `Crease view`, 5v5 presence, and wraparound POV.
