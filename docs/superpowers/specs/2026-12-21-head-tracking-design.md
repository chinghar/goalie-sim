# Experimental webcam head tracking (Milestone 6, part 14) — design

Status: approved by the owner 2026-12-21 ("1").

## Intent

The owner chose **camera look + lean only** (`1`) and a **zero-dependency built-in tracker** (`1`). Leaning left/right/up/down shifts the goalie's eye slightly (letting you peek around a screen) and turns the camera independently of the glove/body. Mouse/touch still aims the glove, and `src/sim/` + replays stay 100% deterministic.

## Goals

- **Opt-in, local-only webcam tracking:** off by default and never auto-started on page load. Toggling **Head tracking (experimental)** On in Settings requests `getUserMedia({ video: { width: 160, height: 120, facingMode: 'user' } })`, processes frames locally in memory, and stops all tracks immediately when toggled Off or when the tab closes.
- **Zero-dependency tracker:** uses the browser's `FaceDetector` API when available, falling back to a lightweight pure-TS YCbCr skin-centroid detector (`findFaceCenter`) on a 64×48 offscreen canvas at ~15 Hz.
- **Smooth, jitter-free camera offset:** deadzone + exponential smoothing + automatic recenter on first face + manual **Recenter** button in Settings + **Strength** slider (30–100%, default 70%). Smoothly decays back to center if the face leaves view.
- **Sim & replay purity:** lives strictly in `src/ui/` and `src/render/`. Never alters simulation state or replays (`CameraRig` ignores head offset when `replayActive` is true). Zero per-frame allocations inside `useFrame`.
- **Clean errors:** denied permission or missing webcam turns the toggle back Off and shows a clear status message in Settings.

## Non-goals

- Body/hand/glove tracking or crease steering via webcam.
- External ML libraries, WASM downloads, or uploading/saving camera frames.
- Auto-starting the camera on reload (always starts Off each visit for privacy).

## Constraints

- Client-only, zero new dependencies.
- All rendering/camera tuning values live in `LOOK.headTrack` in `src/render/look.ts`.
- Zero per-frame object allocations in `useFrame` (`session.head` is a pre-allocated plain object).
- Entry download stays well under 1,355,000 B (currently 1,330,892 B).

## Architecture

- **`src/render/look.ts`:** add `headTrack: { maxLeanFt: 0.45, maxDropFt: 0.25, maxYawRad: 0.22, maxPitchRad: 0.14, deadzone: 0.04, smooth: 0.22, lostDecay: 0.12 }`.
- **`src/ui/headTrackMath.ts` (pure, unit-tested):**
  - `findFaceCenter(rgba, w, h)`: YCbCr skin-pixel centroid with gentle center-weighting and minimum pixel threshold.
  - `createHeadFilter()`: tracks baseline `center`, applies mirrored normalized offset, deadzone, smoothing, loss decay, and outputs `{ leanY, leanZ, yaw, pitch }` scaled by `strength`.
- **`src/ui/headTrack.ts` (lazy chunk):**
  - `startHeadTrack()`: opens webcam, creates hidden `<video>` + 64×48 `<canvas>`, runs `FaceDetector` (if present) or `findFaceCenter` every ~66 ms, writes output into `session.head`.
  - `stopHeadTrack()`: stops MediaStream tracks, cancels timer, resets `session.head` to zeros.
  - `recenterHead()`: sets current face position as the new center.
- **`src/ui/store.ts`:**
  - `settings.headTrackStrength: number` (persisted, `0.3..1`, default `0.7`).
  - `headTrack: 'off' | 'starting' | 'on'` and `headTrackError: string | null` (NOT persisted — always starts `'off'`).
- **`src/ui/session.ts`:** pre-allocated `head = { active: false, leanY: 0, leanZ: 0, yaw: 0, pitch: 0 }`.
- **`src/render/CameraRig.tsx`:** when `mode === 'goalie' && !st.replayActive && session.head.active`, applies `leanY`/`leanZ` to eye position and `yaw`/`pitch` to camera rotation.
- **`src/ui/Panels.tsx`:** Settings section **Head tracking (experimental)** with Off/On segmented control, Strength slider, Recenter button (when on), privacy note ("Runs locally in your browser; camera stops when turned off."), and status/error line.
