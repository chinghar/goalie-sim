# VR with tracked hands — WebXR (Milestone 6, part 15) — design

Status: approved by the owner 2026-12-21 ("1").

## Intent

Build browser-based **VR with tracked hands** using Three.js's built-in WebXR API (`navigator.xr`), zero new dependencies, client-only. On a VR headset (such as Meta Quest's browser), the player opens Goalie Sim and taps **Enter VR** to stand in the crease in stereo 3D, aim their glove and blocker with tracked hands/controllers, and control stance/movement with controller buttons. On laptops and phones without VR, **Enter VR** stays hidden and nothing changes.

## Goals

- **Silent capability check:** on mount, check `navigator.xr?.isSessionSupported('immersive-vr')` (ignoring errors). Only show **Enter VR** when a VR headset is actually supported.
- **Lazy WebXR session (`src/ui/vr.ts` + `src/render/VrRig.tsx`):**
  - Requests `'immersive-vr'` with `optionalFeatures: ['local-floor', 'hand-tracking']`.
  - Enables `gl.xr` and mounts a camera rig group positioned at the goalie's crease location `(x, y, 0)` facing down-ice (`Math.PI + alpha - Math.PI / 2`), while the headset provides natural 6DoF stereo head tracking.
  - Restores the camera and cleans up cleanly on session `'end'` or **Exit VR**.
- **Tracked hands / controllers → deterministic sim inputs (`src/ui/vrMath.ts`, pure & unit-tested):**
  - Reads left (glove) and right (blocker) XR controller/hand positions in rig space (meters → sim feet) and maps them to `(aimLat, aimH)` (in `AIM_UNITS_PER_FT`), driving the existing deterministic goalie sim so replays remain 100% identical.
  - Maps XR controller buttons/thumbsticks to existing `KEY` bits (`session.vrKeys`): left thumbstick → shuffle/depth; grip or trigger → butterfly; A/X → next shot; B/Y → replay.
  - Shows subtle hand/controller markers in VR so both hands are visible in 3D.
- **Zero per-frame allocations** inside `useFrame`, and `src/sim/` stays 100% untouched.

## Non-goals

- Native headset apps, external XR libraries (`@react-three/xr`), or modifying `src/sim/` physics.
- Full 3D diegetic menus inside VR (entering VR from the menu starts a shot immediately; exiting VR returns to the normal UI).

## Constraints

- Client-only, zero new dependencies.
- Entry download stays well under 1,355,000 B (currently 1,332,427 B).
- On non-VR devices (desktop, phone, embed mode), zero WebXR code loads and no VR button appears.

## Architecture

- **`src/ui/vrMath.ts` (pure, unit-tested):**
  - `vrAimFromHands(left, right, standingEyeFt)`: converts left/right hand positions in rig meters (X right, Y up, Z back) to sim `(aimLat, aimH)` in `AIM_UNITS_PER_FT`, picking the hand with larger reach from neutral so glove-side reaches aim glove and blocker-side reaches aim blocker.
  - `vrKeysFromGamepads(sources)`: maps XR inputSource thumbsticks/triggers/grips to `KEY` bitmask + edge-triggered `next` / `replay` actions.
- **`src/ui/session.ts`:**
  - `gl: THREE.WebGLRenderer | null = null` (captured by `ClipTap.tsx` alongside `glCanvas`).
  - `vrKeys = 0`, `vrAim = { active: false, lat: 0, h: 0 }` (used in `Session.readInput()` when `vrAim.active` is true, overriding pointer aim cleanly).
- **`src/ui/store.ts`:**
  - Transient (not persisted): `vrSupported: boolean` (default `false`), `vrActive: boolean` (default `false`), `vrError: string | null` (default `null`).
- **`src/ui/vr.ts` (lazy chunk):** `enterVr()`, `exitVr()`.
- **`src/render/VrRig.tsx` (lazy chunk, mounted only when `vrActive`):**
  - Parents `camera` into a rig group positioned at the goalie's crease `(x, y, 0)` each frame, reads XR controllers/hands, writes `session.vrAim` and `session.vrKeys`, and triggers `nextShot`/`replay` on button edge.
- **`src/render/CameraRig.tsx`:** skips manual camera position/rotation writes while `st.vrActive` is true (so `VrRig` + WebXR headset control the camera).
- **`src/ui/Menu.tsx`:** shows **Enter VR** button only when `vrSupported` is true (and a brief error notice if `vrError` is set).
