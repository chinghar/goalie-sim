# Crease Bearing & Spatial Awareness (Milestone 6, part 16) — design

Status: approved by the owner 2026-12-22 ("1").

## Intent

In first-person goalie view you face down-ice away from your own net (`x = +89`), so on a flat screen players lose track of their depth in the crease, lateral offset from the posts, and angle to the shooter. This upgrade adds a compact top-right **Crease Radar** plus subtle **post-orientation cues** (peripheral edge ticks + soft stereo post-tap sound) while keeping `src/sim/` 100% deterministic and untouched.

## Goals

- **Compact Crease Radar (`src/ui/CreaseRadar.tsx`):**
  - Top-right HUD card (`104 × 82 px` on desktop, `84 × 68 px` on phone) rendered in the Broadcast Rink Console style (`var(--surface)`, `1px solid var(--border)`).
  - Top-down view oriented the same way the goalie looks: **down-ice is UP** (toward the shooter/puck), **goal line & red net frame are at the bottom**, **left is glove side (`-y`)**, **right is blocker side (`+y`)**.
  - Draws:
    - Faint red goal line (`x = 89`) + crisp red net frame and left/right post dots (`y = ±3`).
    - Translucent ice-blue crease semicircle (`radius = 6 ft`, centered at `(89, 0)`).
    - Faint dashed angle line from the center of the net toward the puck/shooter so you can tell at a glance if you're square.
    - Live goalie dot + short facing cone/wedge (`x, y, alpha` from `session.view`).
    - Live shooter/puck bearing dot (clamped neatly to the radar's top/side perimeter when the shooter is farther than ~18 ft out).
  - **Zero React re-renders per frame:** updates SVG element attributes directly inside a lightweight `requestAnimationFrame` loop while mounted, reading `session.view` with zero allocations.
  - **No overlap:** hidden on `embed?.error`, `challenge?.card`, `game?.card`, `replayActive` (unless desired — keep hidden on replay & tutorial? Better: keep visible during live play and tutorial so players learn their crease bearings; hide on replay and on sideways phone when `result` sits top-right so it never overlaps `resultTop`!).
- **Post-orientation cues:**
  - **Peripheral post ticks:** subtle thin red tick marks (`3px × 28px`, low opacity) on the left or right viewport edge when the goalie is anchored on a post or drifted outside the pipes (`|y| >= 2.7 ft`), brightening slightly when within `0.4 ft` of a post.
  - **Soft stereo post-tap sound:** when the goalie enters post play (`KEY.POST_L` / `KEY.POST_R` or slides within post-anchor range from outside), play a quiet stereo-panned metallic post tap via `playEvent('post', 0.14, { pan: side * 0.65, gain: 0.35, behind: true })` (cooldown ~400 ms so it never spams).
- **Settings toggle:**
  - `settings.creaseRadar: boolean` (default `true`, persisted in `store.ts`), toggled in **Settings** (`Crease radar`: `On` / `Off`) with note *"Top-right crease map and post-edge cues."*

## Pure Math (`src/ui/creaseRadarMath.ts`, unit-tested)

- `radarCoords(gx, gy, alpha, px, py)`:
  - Maps sim feet (`x` along ice with net at `89`, `y` across with `+y` right) into SVG coordinates (`viewBox="0 0 104 82"`):
    - Goal line at `svgY = 66`, net back at `svgY = 76`, `scale = 4 px/ft` (covers ~`26 ft` wide × `16.5 ft` out from goal line).
    - `svgX = 52 + y * 4`, `svgY = 66 - (89 - x) * 4`, clamped neatly to the radar interior `[6..98, 6..76]`.
  - Computes facing cone endpoints from `alpha` (`dirX = sin(alpha)`, `dirY = -cos(alpha)` in SVG space) and post-edge status (`'left' | 'right' | null` when `|gy| >= 2.7`).

## Non-goals

- Changing `src/sim/` physics, camera FOV, or replay determinism.
- Adding a full-rink minimap (crease + slot only — focused strictly on goalie depth/angle).

## Constraints

- Client-only, zero new dependencies.
- `src/sim/` untouched; zero per-frame allocations in `useFrame`.
- Respects `prefers-reduced-motion` (no animated pulse/bounce on ticks or radar).
- Entry download stays well under 1,355,000 B (currently 1,333,456 B).
