# Accessibility Options: Design

Milestone 6 part 3. Status: approved by the owner, 2026-12-18.

## Intent

Make the game comfortable and usable for anyone who visits: players who get motion sick, players with color vision deficiency, players who need different keys or buttons, and players who cannot hear (or have muted) the sounds. Covers the Milestone 6 item "Motion-sickness options, colorblind modes, remappable controls, captions". Built in the browser only: no server, no new dependency.

## Goals

- Each option is a simple switch or slider with a sensible default, in one new **Accessibility** section of the existing Settings panel, saved in the browser like the other settings.
- Where the operating system states a preference (reduce motion), use it as the first-visit default.
- Every option works on Low, Medium and High.
- No option changes the simulation. The same input log replays identically whatever the options, so replays, the Daily Shootout check and saved results are unaffected. Options may change what the player sees, and so how they play, as any view setting does.

## Non-goals

- A whole-screen color filter or colorblind simulation of the 3D scene.
- Recoloring the rink lines, uniforms or arena.
- Rebinding touch controls or the gamepad sticks.
- Captions for speech (there is none) or a screen reader pass over the 3D view.
- Text-size or high-contrast UI themes (not asked for).

## Anti-goals

- An option that changes the simulation, shot timing, or how reaction time is measured.
- A remap that can lock the player out (no way back to pause or reset).
- Captions or a comfort vignette that cover the shooter or the net (the HUD rule still holds).
- Color still being the only cue anywhere these modes touch.

## Constraints

- `src/sim` is untouched. All work is in `src/ui`, `src/render`, `src/audio`.
- Rendering code creates no new objects per frame inside `useFrame`.
- Rendering tuning values (colors, smoothing times, vignette strength) live in `src/render/look.ts`; UI-only colors may live with the UI code that uses them, but each palette is defined once.
- Saved settings from older versions must still load: new fields take their defaults (the store's existing `merge` already does this; keep it working for nested fields).
- Entry chunk stays under the budget (currently 1,325,505 B of 1,348,855 B).

## Approaches

1. **Targeted changes (chosen).** Each option changes only the spot it affects: named color sets for the four places that use color for meaning, render-only camera smoothing, bindings moved from fixed tables into saved settings, captions hooked to the existing sound events. Works on every tier, no dependency, sim untouched.
2. **Whole-screen color filter.** One post-process effect recolors everything. Dropped: Low has no post-process pass to hang it on, it shifts the whole arena's look, and it cannot add shapes, so color stays the only cue.
3. **Keybinding library.** Dropped: needs approval to add, and saves only a few lines over extending the existing key table.

Owner's choice: approach 1.

## Design

### Motion comfort

- **Field of view** slider for the first-person camera: 60 to 100 degrees vertical, default 75 (today's `FP_FOV`). Replay cameras keep their own field of view. Pointer aim (today `TAN_HALF_V` in `src/ui/session.ts`, fixed at 75) uses the chosen field of view, so the hands still go where the cursor points on screen. (Designer's call: aim follows what the player sees; the recorded aim values keep replays identical.)
- **Steady camera** switch. In first person, the drawn camera follows the goalie's eye through a smoothing filter instead of exactly: vertical drop into butterfly and sideways moves (shuffle, T-push, post play) ease over a short time. Head pitch (look down) and facing are not smoothed. The sim's eye position, the goalie body and all hit checks are unchanged; only the camera transform differs. Smoothing advances by real frame time and resets on a new shot, a restart or a replay start, so a new view never slides in from the last one. Pointer aim casts from the drawn (smoothed) eye, so the cursor and the hands stay together on screen; the smoothed eye must therefore be readable by the session's aim code, not only by `CameraRig`. (Designer's call.)
- **Comfort vignette** switch: darkens the screen edges while the goalie is moving, fading in with goalie speed (from the sim snapshots, `prev` vs `cur`) and out when still. Only in the goalie camera; off in the shooter, overhead and puck replay cameras. It never reaches the center region where the shooter and net are.
- **Reduce motion default:** when no `a11y` settings are saved yet (a first visit, or an upgrade from a version without them), if the browser reports `prefers-reduced-motion: reduce`, steady camera and the vignette start on. A saved choice always wins.

### Colorblind modes

A **Color mode** setting: Standard, Red-green, Blue-yellow. Each mode is one named palette used in every place below.

| Place | Today | Change |
|---|---|---|
| Replay analysis overlay (`AnalysisOverlay.tsx`) | suggested position green ring, actual position orange ring, angle lines amber | colors from the palette; the two markers also differ in shape (for example a full ring vs a dashed or notched ring) in every mode |
| Net diagram (`NetDiagram.tsx`) | guess amber hollow ring, real puck white filled dot | colors from the palette (already differ in shape) |
| Result outcome (`app.module.css` `.save` / `.goal`) | green SAVE, red GOAL | colors from the palette (already labeled with text) |
| Stats zone map (`StatsScreen.tsx`) | red-to-green scale by save % | scale from the palette (numbers already printed) |

Palettes are chosen so each pair stays distinct under the named deficiency (for example blue/orange for red-green). Any color-only legend these places show uses the palette too.

### Remappable controls

- **Keyboard:** every action can be rebound: shuffle left/right, move out/in, T-push, butterfly, post left/right, look down, stand/crouch toggle, replay, next shot, replay cameras 1 to 4. A binding is a `KeyboardEvent.code`.
- **Gamepad:** every button action can be rebound (butterfly, T-push, post left/right, look down, stand/crouch, replay, next shot). Sticks stay fixed. Pause stays on Start only.
- **Fixed, never rebindable:** Esc pauses and Tab opens the creator (keyboard), Start pauses (gamepad). This keeps a way out whatever the bindings. Pressing Esc, Tab or Start while rebinding is refused with a short message; it never steals them. (Designer's call.)
- **Rebinding UI:** a list of actions with their current key/button; click one, press the new key or button. If it is already used by another action, that other action becomes unbound and shows a warning until it gets a key. Conflicts are checked across all keyboard actions, replay-only ones included: one key, one action. Play is not blocked by an unbound action; the Settings list and a one-line notice on the play screen say which action has no key. "Reset to defaults" restores all. (Designer's call.)
- **Hints follow bindings:** the tutorial, the HUD key hint line and the gamepad hint list show the current bindings, not fixed letters.
- Actions, not keys, reach the sim (unchanged `KEY` bits), so recordings are unaffected.

### Captions

- **Captions** switch, off by default.
- When on, each sound event shows a short bracketed caption, one per event kind: `stick` [stick], `puck` (puck on the goalie's gear) [pads], `post` [post], `skate` [skates], `board` [boards], `net` [net], in a line near the bottom edge, below the net and clear of the HUD, fading after about one second. Several close events show the latest few on one line.
- Captions follow the same events and timing as the sounds, in live play and replays, and also show when the sound is muted or audio is not yet unlocked. Every event gets a caption, as every event makes a sound (`playEvent` never drops a quiet one). (Designer's call.)

### Settings and storage

A nested `a11y` object in `Settings` holding: `fovDeg`, `steadyCamera`, `vignette`, `colorMode`, `captions`, `keys` (action to code), `pad` (action to button index). Defaults equal today's behavior, except the reduce-motion default above. The store's `merge` is shallow today; `a11y` must be merged field by field with its defaults, and saved values validated on load (field of view clamped to 60 to 100, unknown key codes, button indices or reserved keys replaced by the default). (Designer's call.)

## Testing

- Unit (tests/ui): binding conflict and reset logic; key-to-action lookup uses the saved bindings; old saved settings without `a11y` load with defaults; steady-camera smoothing is time-based, resets on a new shot and converges to the true eye position; each palette pair meets a minimum distinguishability check under the matching deficiency simulation; caption mapping covers every sound event kind.
- E2E: rebinding a key changes which key shuffles and the tutorial/HUD hint shows the new key; captions appear on a shot with captions on and not with them off; screenshots of the analysis overlay, net diagram, result panel and zone map in each color mode, and of the vignette.
- Determinism: an existing replay test played with non-default options gives the identical outcome.

## Left to the builder

- Exact palette colors (within the distinguishability check), marker shapes, smoothing time constants, vignette strength and fade, caption fade timing and placement details, the layout of the Accessibility section.
