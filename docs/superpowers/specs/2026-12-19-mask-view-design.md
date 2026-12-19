# Mask view (Milestone 6 part 7): short design

Status: approved by the owner, 2026-12-19.

## Intent

The owner wants the first-person view to "feel like in net": the sense of looking out through a goalie mask's cage. It is for feel, not difficulty; it must never hide the puck, the shooter or the net.

## Goals, non-goals, anti-goals

- Goal: a "Mask view" setting that draws a cage and mask edge over the goalie camera, with a clear centre.
- Non-goals: separate head tracking (a different control scheme, left for later); making saves harder; narrowing the field of view (the existing slider stays the player's own choice).
- Anti-goals: bars across the shooter or net; anything that changes the simulation, recorded inputs or replays; a per-frame cost.

## Approaches

1. **Drawn overlay on the screen (owner's pick).** A real cage moves with the head, so bars fixed to the screen are what a goalie sees. Works on every graphics level and costs nothing per frame.
2. A 3D cage on the camera: lit, but sharp unless an expensive depth blur is added; per-frame drawing.
3. Inside the final picture pass: Medium and High only, so Low gets nothing.

## What gets built

- **Setting:** "Mask view", Off/On, in Settings near Field of view; default Off; saved and checked on load like the other settings.
- **Overlay:** a static SVG over the canvas (`pointer-events: none`), shown only on the play screen with the goalie camera (live play and goalie-camera replays), not with the shooter, overhead or puck cameras, and not under menus.
  - The mask's edge: a dark, soft rim around the screen, widest at the bottom corners, as if the chin and sides of the mask were just out of focus.
  - The cage: a few vertical bars and two or three horizontal bars in the shape of a cat-eye cage, dark grey, semi-transparent (about 35-50% opacity) and blurred (an SVG blur, drawn once), so they read as out-of-focus wire close to the eye.
  - A clear centre: no bar enters an oval covering about the middle 60% of the width and 55% of the height, where the shooter and net sit at the default view. Bars fade out as they approach it.
  - The SVG scales with the screen (viewBox, `preserveAspectRatio="none"` for the rim; bars keep their thickness on phones and laptops).
- **Medium and High:** the existing final pass (`Finish.tsx`) adds a soft blur and a little extra darkening outside the clear oval when Mask view is on. One uniform switches it; nothing is allocated per frame.
- **HUD:** the shot label, result panel, hints and touch controls stay above the overlay and unchanged.
- **Values** (colours, opacity, blur, oval size, bar positions) live in `src/render/look.ts`.

## Checks

- E2E: with Mask view on, the overlay shows in live play, hides with the shooter camera and on the menu; screenshots at 1440×900 and 390×844 (phone), read by eye.
- E2E: the centre of the view is unchanged by the overlay (mean colour of the centre oval within a small tolerance, on vs off) — the cage never covers the middle.
- Unit: the setting is checked on load (bad value falls back to Off).
- Entry download stays under 1,348,855 bytes.

## Left to the builder

The exact bar layout and rim shape, judged from screenshots; how strong the Medium/High edge blur is.
