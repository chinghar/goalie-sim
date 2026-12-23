# STYLE.md — Night-Game TV Broadcast (Goalie POV)

## 1. Visual Thesis
A **night-game TV broadcast seen from inside the crease**: high-wattage overhead arena lights carve a crisp, reflective ice stage out of a darkened stadium bowl. Nothing in the background ever competes with the puck or the shooter's release. Every save and goal registers viscerally in under 400 ms.

## 2. Color Palette

| Role | Token / Value | Usage |
| --- | --- | --- |
| Broadcast Void | `#060a10` | Arena ceiling, deep bowl shadow, app backdrop |
| Chyron Surface | `rgba(8, 13, 21, 0.90)` | HUD pills, scorebug, menu & result panels |
| Surface Elevated | `#0f1724` | Input wells, net diagram frame, stat cards |
| Hairline Border | `rgba(176, 208, 240, 0.16)` | Crisp 1px broadcast framing |
| Broadcast Accent | `#38bdf8` (ice cyan) / `#2589e8` (action blue) | Primary CTA, active tab indicator, scorebug live bar |
| Save Signal | `#34d399` | Save outcome, save flash, pad spray accent |
| Goal Signal | `#ef4444` | Goal outcome, goal-light pulse, red lamp glow |
| Post / Warning | `#f59e0b` | Post/crossbar, unbound key notice, slow-mo badge |
| Primary Ink | `#f1f5f9` | Primary labels, headlines, scorebug digits |
| Secondary Ink | `#94a3b8` | Metadata, units, micro-labels |
| Ice Sheet | `#e6eff7` (cool glacial white) | High-contrast stage for dark puck & shadow |
| Crease Ice | `#5aa7de` (semi-translucent glaze) | Painted beneath clear ice, never flat matte cyan |
| Goal Frame | `#cc1f2c` (enamel red) | Semi-gloss steel posts, crossbar, base skirt |

## 3. Lighting & Atmosphere
- **Stage vs. Bowl separation:** Strong cool-white key light (`#f0f7ff`) concentrated on the attacking zone and crease; arena stands, risers, and crowd are pulled into deep cool slate-navy shadow (`shade: 0.42`, muted seat tones) so the skater's stick and puck read cleanly.
- **Overhead light banks:** Softened warm-white broadcast fixtures (`#e8f1ff` / `#dce9f8`) with realistic housing rather than glaring raw strips.
- **Ice depth:** Crisp low-roughness specular sheen (`roughness: 0.09`), subtle skate-blade wear heaviest in the crease and slot, and a painted-under-ice look for red/blue lines and crease fill.
- **Color grade:** Filmic ACES tone mapping, cool broadcast whites `[0.96, 0.99, 1.04]`, punchy contrast (`1.10`), subtle vignette (`0.26`) framing the crease without narrowing visibility.

## 4. Shot Readability (Non-Negotiable)
- **Puck separation:** Vulcanized rubber body (`#0b0e13`, subtle specular roughness `0.32`) with a thin cool-white/silver rim highlight ring so it never disappears against black hockey pants or dark boards.
- **Contact shadow:** Soft dark radial shadow projected directly onto the ice (`y = 0.014`) beneath the puck; scales slightly wider and softer as puck height `z` increases, making elevation immediately legible at a glance.
- **Short motion trail:** A tight, tapered translucent ice-white/cyan streak (`10–14` ring-buffered points, ~100 ms tail) active only when puck speed exceeds a shot threshold (`> 22 ft/s`), tapering cleanly to zero so it communicates speed and trajectory without cluttering the crease or obscuring deflections.
- **Perspective & scale:** Subtle visual-only distance-assist scale (`1.0x` near crease up to `1.18x` at the blue line) so long point shots stay legible on mobile screens without touching physics hitboxes.

## 5. Tactile Feedback (`< 400 ms`, Reduced-Motion Safe)
All feedback intensities and durations live in one config object (`src/render/feedbackConfig.ts`) and respect `prefers-reduced-motion: reduce`:
- **Save:** Crisp ice/snow spray burst (`180–300 ms`) from impact point, brief visual-only micro hit-stop (`35 ms` visual freeze on post-contact frame without altering live input timing), subtle camera punch (`0.06 ft`, `140 ms`), and subtle emerald HUD edge flash.
- **Goal:** Net mesh ripple wave (`360 ms`) radiating from impact point on the back/side mesh, red goal-light lamp pulse behind the net (`380 ms`), brief arena crowd-flash surge (`320 ms`), subtle heavier camera shake (`0.11 ft`, `220 ms`), and crimson HUD accent pulse.
- **Post / Crossbar:** Metallic spark burst (`220 ms`) + sharp micro camera jolt (`0.08 ft`, `120 ms`).
- **Next-shot clarity:** Every effect decays cleanly under `400 ms` and resets immediately on `nextShot` / `replay`.

## 6. Typography & Broadcast UI
- **Display / Scorebug / Outcomes:** `Barlow Condensed`, bold/extrabold (`700–800`), uppercase with tight tracking (`0.02em–0.04em`) on outcomes (`SAVE`, `GOAL`, `POST`) and section headers.
- **Body / Controls:** `Plus Jakarta Sans`, clean `13–14px` UI labels.
- **Telemetry / Numbers:** `JetBrains Mono` with `font-variant-numeric: tabular-nums` for shot speed (`89 MPH`), reaction (`29 MS`), shot counters, and save percentage.
- **Broadcast Chyron Style:**
  - Sharper broadcast corners (`6px–10px` instead of bubbly `14px` cards).
  - Left or top `2px–3px` semantic accent bar (ice-cyan on menu/HUD, emerald on Save, crimson on Goal, amber on Post).
  - Clean segmented pills and ghost action buttons — no raw underlined blue browser links.
  - Corners-only HUD: top-left broadcast scorebug/tag, top-right crease radar, bottom-left compact settings gear + hand indicator. Mobile keeps thumb zones clear.
