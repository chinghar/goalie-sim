# Gear Designer Implementation Plan (Milestone 6 part 8)

> The owner chose "Gear designer" on 2026-12-19 and said "Just get going" instead of answering design questions, so the design calls below are the builder's, recorded here for review. Executed natively (superpowers:executing-plans).

**Goal:** Players colour their own goalie gear (pads, glove, blocker), mask and chest/jersey from a palette of generic colours, or pick one of four original preset designs, and see it in play.

**Architecture:** `settings.gear` holds palette keys. `src/render/gear.ts` builders take a resolved colour set instead of module constants, with a one-entry cache that rebuilds (and disposes the old shapes) when the colours change. `Actors.tsx` `Goalie` rebuilds its geometries from the setting (Medium/High) and recolours its materials (Low). A lazy-loaded `GearPanel` (Settings > "Gear…") shows a 2D preview, presets and swatches.

**Spec:** none written (owner opted out of design questions); this plan's "Design calls" section is the spec. Rulings made without an owner-approved spec are provisional.

## Design calls (builder's, provisional)

- **Slots:** `main` (pads, glove, blocker body), `trim` (knee rolls, ridges, raised faces), `accent` (boot strip, cuffs, bands, mask stripe), `mask` (mask shell), `jersey` (chest protector), and `padStyle: 'plain' | 'stripes'` (stripes: two accent stripes across each pad face, and the side bands in accent).
- **Palette (generic, no team colours as sets):** white `#f3f5f8`, silver `#c9d3df`, black `#22252a`, navy `#2f4d78`, royal `#2f6fd6`, teal `#2a9d9d`, green `#2f7a4d`, gold `#e3b62f`, orange `#e07a2f`, red `#c23a3a`, maroon `#7a2533`, purple `#6b4fa0`. Settings store palette keys (`'white'`, `'navy'`, ...), never free hex.
- **Presets (original):** Classic (white / silver / navy, white mask, navy jersey, plain — today's look and the default), Midnight (black / silver / teal, black mask, black jersey, stripes), Sunrise (white / gold / orange, white mask, orange jersey, stripes), Forest (green / white / gold, green mask, green jersey, plain). Picking a preset sets every slot; changing any slot after that is a custom design.
- **Shooters and defenders keep their jerseys:** they are the other team, not the player's gear.
- **Panel:** "Gear…" button in Settings under "Controls…"; the Gear panel has the preview (front view: two pads, glove, blocker, mask, chest; flat SVG shapes in the slot colours), the four presets, a swatch row per colour slot, the pad style, and Back. Lazy-loaded so the entry download barely grows.
- **Default Classic** reproduces today's colours exactly (white `#f3f5f8`, grey `#c9d3df`, accent `#2f4d78`); Low's materials keep their current colours under Classic except where a slot maps (pad → main, trim → trim, navy trim boxes → accent, mask → mask, jersey → jersey).

## Global Constraints

- Client-only; no new dependency. No team logos, real jersey designs or copied broadcast assets: plain colour slots and generic presets only.
- Simulation, recorded inputs and replays untouched.
- Saved gear is checked on load: unknown palette keys or a bad pad style fall back to Classic's value for that slot.
- Nothing allocated per frame inside `useFrame`; rebuilt geometries are disposed.
- Entry download (`dist/assets/index-*.js`) under 1,350,000 bytes (raised from 1,348,855 by the owner on 2026-12-19, "Raise the limit"; the branch measures 1,348,929). Ask the owner before raising it again.

## Review Focus

1. Changing colours mid-shot (pause > Settings > Gear): the goalie updates at once on Medium/High and Low, with no leaked geometries. Test: e2e switches preset while paused and compares the hands region.
2. The butterfly pad (lying variant) uses the new colours too, not a stale shape. Test: unit test of `gearShapes(colors)` returns both pad variants in the new colours.
3. Bad saved data (`gear: { main: '#ff0000' }`, `padStyle: 'zigzag'`, missing): Classic per slot. Unit test.
4. Classic is pixel-identical in colour to today (default players see no change). Unit test: Classic resolves to the old hex values.
5. The Gear panel fits a phone (390×844 and 844×390), like the other panels. E2E check.

---

### Task 1: Colours setting and rebuildable gear shapes

**Files:** `src/render/look.ts` (`GEAR_PALETTE`, `GEAR_PRESETS`, types), `src/render/gear.ts`, `src/render/Actors.tsx`, `src/ui/store.ts`; tests `tests/ui/gear.test.ts`.

**Interfaces:**
- `type GearKey` = palette key union; `type GearSetting = { main, trim, accent, mask, jersey: GearKey; padStyle: 'plain' | 'stripes' }`; `GEAR_PRESETS: Record<'classic'|'midnight'|'sunrise'|'forest', GearSetting>`; `gearColors(s: GearSetting): { main, trim, accent, mask, jersey, dark: string; stripes: boolean }` (hex; `dark` stays `LOOK.gear.dark` for sticks and cage).
- `gearShapes(c: GearColors): { parts: Record<PartName, BufferGeometry>; lyingPad: BufferGeometry }` — one cached entry keyed by the colours; a new key disposes the previous entry's geometries.
- `sanitizeGear(saved: unknown): GearSetting` (store merge uses it).

- [ ] Write failing tests: Classic resolves to `#f3f5f8 / #c9d3df / #2f4d78`; `sanitizeGear({ main: '#ff0000', padStyle: 'zigzag' })` equals Classic, `sanitizeGear({ main: 'teal' }).main === 'teal'`; `gearShapes(midnight)` glove and lying pad carry the black main colour in their vertex colours and Classic's do not; calling with the same colours returns the same object; a different set disposes the old (spy on `dispose`). Run: fail.
- [ ] Implement; `Goalie` takes geometries from `gearShapes(gearColors(settings.gear))` via `useMemo`, keeps the pad pair in a ref for the per-frame swap, and on Low sets the module materials' colours in an effect. Run tests, typecheck, lint: pass. Commit `feat(m6): gear colours setting and rebuildable gear shapes`.

### Task 2: Gear panel

**Files:** `src/ui/GearPanel.tsx` (lazy), `src/ui/Panels.tsx` (`panel === 'gear'` via `lazy` + `Suspense`, "Gear…" button), `src/ui/store.ts` (`Panel` gains `'gear'`); test `tests/e2e/gear.spec.ts`.

- [ ] Write failing e2e: `gear: presets and swatches persist and show in play` (Settings > Gear… > Midnight; the preview's pad shape fill is black; pick main White; Back; reload: saved `gear.main === 'white'`, `padStyle === 'stripes'`); `gear: colours show on the goalie` (face a shot at Medium with Classic, pause, screenshot the lower-right blocker region; Settings > Gear… > Midnight; Back to the pause screen; screenshot the same region of the same paused frame; mean colour differs by > 20); `gear: panel fits a phone` (390×844 and 844×390: panel inside the viewport). Run: fail.
- [ ] Implement. Run gear e2e, then `look.spec.ts` and `devices.spec.ts`. Read a screenshot of the panel and of Midnight gear in play. Commit `feat(m6): gear designer panel`.

### Task 3: Docs and checks

- [ ] FEATURES.md: "Pads, mask, and jersey designer with original designs" → built, one-line summary. ARCHITECTURE.md: short "Gear designer (Milestone 6, part 8)" paragraph. CLAUDE.md current milestone: `Milestone 6 part 8: Gear designer (chosen 2026-12-19)`, built line parts 1-7.
- [ ] `npm run e2e`, `npx vitest run`, `npm run lint`, `npm run typecheck`, `npm run build` (entry under 1,350,000 B). Commit `docs(m6): gear designer`.
