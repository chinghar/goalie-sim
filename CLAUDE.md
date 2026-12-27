# Goalie Sim

First-person hockey goalie simulator in the browser. See `docs/FEATURES.md` (all milestones) and `docs/ARCHITECTURE.md`.

## Current milestone

Milestone 6 part 31: A full game you can win (approved 2026-12-27): a full game has 16-20 shots and one opponent power play instead of 28-34 and three, and your team scores a little more, so a good goalie wins about half at College. The penalty kill and empty net situations are named on screen, and results say where a power-play shooter was in plain words. No change to results of a single shot in `src/sim` or default settings, no new packages. A game in progress from before is dropped (plan version 6); the win-loss record stays. Milestones 1-5 and Milestone 6 parts 1-30 are built. Do not start any later part of Milestone 6 without the owner's approval.

## Critical rules

- Build only the current milestone, then stop. Never start a later milestone without approval.
- The simulation is deterministic: the same seed, scenario and input log always give the same result.
- `src/sim` never imports React, Three.js or any browser API.
- In `src/sim`, never use `Math.random`, `Date.now` or built-in trig (`Math.sin/cos/tan/atan2/pow/exp/hypot`). Use `src/sim/rng.ts` and `src/sim/math.ts`.
- No NHL or team logos, real jersey designs or copied broadcast assets. Generic uniforms only.
- Never claim that the site improves real goaltending.
- Build only what is requested: no extra features, abstractions or placeholder UI for future milestones.
- All tuning values live in `src/sim/config.ts`. Exception: rendering values (colors, counts, grade, stride) live in `src/render/look.ts`.
- Rendering code creates no new objects per frame inside `useFrame`.
- Ask before: deleting files you did not create, adding a dependency that is not pre-approved, adding a backend/database/login/paid service, deploying or pushing, or changing the Simulation Spec.
- Never read or modify `.env` files or anything outside this project.

## Commands

```
npm run dev        # Vite dev server
npm run build      # typecheck + production build to dist/
npm run typecheck  # tsc --noEmit
npm run lint       # scripts/lint.mjs (sim purity, per-frame allocation) + oxlint (.oxlintrc.json)
npm test           # Vitest: tests/sim and tests/ui
npm run e2e        # Playwright smoke tests (builds and serves dist/)
node scripts/perf.mjs      # Measures the built game on the real GPU (local only; needs `npx vite preview`)
node scripts/shootouts.mjs fetch|review|reprocess|schedule   # Daily Shootout data (local only)
node scripts/games.mjs fetch|review|reprocess   # Real game data (local only)
```

## Layout

```
src/sim/     simulation: math, rng, config, shapes, puck, goalie, shot, scenario, sim, replay, analysis
src/render/  Three.js scene (react-three-fiber), coords.ts holds the only sim->Three conversion, look.ts holds rendering tuning values
src/render/broadcast/ Medium and High look: arena, environment map, ice wear, crowd, finish (lazy chunk)
src/ui/      React app, menus, HUD, input, session runner, Zustand store, CSS modules
src/shootout/ Daily Shootout rules and processed real shootout data (no browser APIs)
src/realgames/ Real game scenarios, segments, browse logic and processed real game data (no browser APIs)
src/challenge/ Friend challenges: 10-shot planner, link codec and scoring (no browser APIs)
src/audio/   Web Audio synthesized sounds
tests/sim/   Vitest (simulation)
tests/ui/    Vitest (stats, no browser)
tests/e2e/   Playwright
docs/        FEATURES.md, ARCHITECTURE.md
```

## Units

Feet and seconds. Center ice (0,0); x along the length; y across; z up. The player's net is at x = +89.
