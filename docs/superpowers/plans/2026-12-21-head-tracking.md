# Experimental Webcam Head Tracking Implementation Plan

**Goal:** Local-only, zero-dependency webcam head tracking that shifts the goalie camera's eye position and yaw/pitch independently of glove/body aim, while keeping simulation and replays 100% deterministic.

**Spec:** `docs/superpowers/specs/2026-12-21-head-tracking-design.md`

---

### Task 1: Tuning values and pure head-tracking math
**Files:**
- Modify: `src/render/look.ts` (add `headTrack` block to `LOOK`)
- Create: `src/ui/headTrackMath.ts` (`findFaceCenter`, `createHeadFilter`)
- Test: `tests/ui/headTrack.test.ts` (skin-centroid detection, blank/noise rejection, mirroring, deadzone, smoothing, recenter, loss decay, strength scaling)
- Commit: `feat(m6): webcam head-tracking math and tuning values`

### Task 2: Lazy webcam runner, CameraRig offset, and Settings UI
**Files:**
- Create: `src/ui/headTrack.ts` (`startHeadTrack`, `stopHeadTrack`, `recenterHead`, `FaceDetector` + canvas fallback, pagehide/unload cleanup)
- Modify: `src/ui/store.ts` (`settings.headTrackStrength`, transient `headTrack` and `headTrackError`)
- Modify: `src/ui/session.ts` (pre-allocated `head = { active: false, leanY: 0, leanZ: 0, yaw: 0, pitch: 0 }`)
- Modify: `src/render/CameraRig.tsx` (apply `session.head` offset in live goalie mode only; zero per-frame allocations)
- Modify: `src/ui/Panels.tsx` (Settings section: Head tracking Off/On, Strength slider, Recenter button, privacy note, status/error)
- Test: `tests/e2e/headtrack.spec.ts` (mock `getUserMedia` stream: turn On -> active + Recenter visible -> turn Off -> tracks stopped; denied permission -> reverts to Off with clear error message; Strength persists across reload while active state stays Off)
- Commit: `feat(m6): experimental webcam head tracking (lazy runner, camera rig, settings)`

### Task 3: Docs, full checks, and review
**Files:** `docs/FEATURES.md`, `docs/ARCHITECTURE.md`, `CLAUDE.md`
- Run `npm run lint`, `npm run typecheck`, `npx vitest run`, Playwright tests, `npm run build` (check entry size < 1,355,000 B).
- Fresh whole-branch code review + fix pass.
- Commit: `docs(m6): experimental webcam head tracking`
