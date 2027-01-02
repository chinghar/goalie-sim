# Goalie Sim

First-person hockey goalie simulator in the browser. See `docs/FEATURES.md` (all milestones) and `docs/ARCHITECTURE.md`.

## Current milestone

Milestone 6 part 85 (approved 2027-01-02, built): in a full game the skaters play sensible hockey before every shot: the carrier attacks, each defender marks a man goal-side and one is always on the puck (`src/sim/keepMoving.ts`, `skating.sense`; lead-in in `src/sim/playOn.ts`); the crowd wears home colors with few away fans (`LOOK.crowd`, `coatFor`), and result words go away after 4 s (`useFresh` in `src/ui/exit.ts`). Part 84: in a full game attackers and defenders never stop skating before a shot (`src/sim/keepMoving.ts`; the shot, its passes and its release places stay what the play had decided), also under the 3-2-1 count (`openPlay` in `src/ui/session.ts`), and every shot is an ordinary play again: at least 5 on goal per full period (`FULL_GAME.minOnGoal`, `shotsFaced` in `src/fullgame/plan.ts`). Part 83: your team never scores twice between the same two shots, and P pauses like Esc (`src/ui/input.ts`). Part 82 (built for every skater and both goalies): realistic players on Medium and High, a CC0 MakeHuman body in draped clothes on the game's own joints (`src/render/human.ts`, `LOOK.human`, files in `src/render/human/` built by `scripts/skater/build.sh`); motion, sizes and results do not change, and Low never downloads it. Part 81: a film look on Medium and High: mirror ice on both, a low warm key light with long shadows (`LOOK.keyFrom`), lit air, split toning and grain (`LOOK.tone`, `Finish.tsx`); Low is unchanged. Part 80: after a full game the winners celebrate with their goalie before everyone goes to the bench (`sim.won`, `celebrate` in `src/sim/bench.ts`), and when the winner is the arena's home team the arena puts on a show: dimmed lights, spotlights, confetti and a cheering crowd (`src/render/homeWin.ts`, `src/render/WinShow.tsx`, `LOOK.homeWin`). Part 79: with continuous play off, Next shot starts the next play from its own first moment; the lead-in and the 3 seconds before a shot are for continuous play only (`faceRegulation` and `gameForward` in `src/ui/fullgame.ts`). Part 78: with continuous play off, the default, skaters and the clock stop after a result until the player goes on (`stops` in `src/sim/sim.ts`, `waits` in `src/ui/fullgame.ts`). Part 77: one game clock that follows play and ends the period at 0:00 (`runClock`, `runShotClock` in `src/ui/fullgame.ts`), and normal speed with a pass after Next shot. Part 76: after Next shot or a fast forward everyone is already skating into the next shot's places, and nobody stands and waits (`planPath` and `cutForward` in `src/sim/leadIn.ts`, `followPath` in `src/sim/playOn.ts`). Part 75: in a full game the player's team scores its planned goals on the ice, at the far net (`src/sim/farNet.ts`, `sim.ours`), and at the end everyone goes to the bench (`src/sim/bench.ts`); the goal horn lasts 4 seconds and the crowd is calm after 5. Part 74: continuous play in a full game is a setting, off by default (`continuousPlay`); off, the Next shot button opens a few seconds before the shot (`faceRegulation` in `src/ui/fullgame.ts`). Part 73: after a fast forward the player has the goalie for 3 seconds before the next shot (`planForward` in `src/sim/leadIn.ts`, `session.fastForward`). Part 72: in a full game, play after a result leads into the next shot without a cut (`src/sim/leadIn.ts`, `leadInto` in `src/ui/session.ts`) and the button is Fast forward; goals are celebrated by the side boards with a light on the scorer (`src/render/GoalLight.tsx`); a covered puck is dropped at a faceoff 3 s later. Part 71: after a result the skaters play on five a side, line up for a faceoff or celebrate (`src/sim/playOn.ts`, tuning in `skating.playOn`, poses in `LOOK.party`). Part 70: skaters stay out of the painted crease unless they go for a puck in it (`clampPointOutsideCrease` in `src/sim/rinkBounds.ts`). Part 69: play goes on after a result, a full game moves on by itself (`startGap` in `src/ui/fullgame.ts`), a controls list on screen, and arrow keys. Part 68: "full right", a Catching hand setting in `src/sim/config.ts` (`STANCES_BY_HAND`) and Settings. Parts 65 and 66: a full game tied after three periods goes to a 2-minute 3-on-3 overtime, then the shootout. It reuses the simulation in `src/ot/sim.ts`. The Look down and Poke check controls are gone; `src/sim` keeps their input bits so saved attempts replay the same. Milestones 1-5 and Milestone 6 parts 1-62, 64-66 and 68-85 are built; parts 63 (skater motion) and 67 (a new skating engine) were tried and dropped. Do not start any later part of Milestone 6 without the owner's approval.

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
sh scripts/skater/build.sh <MakeHuman data folder>   # Rebuilds the realistic skater's files (local only; needs Blender)
node scripts/shootouts.mjs fetch|review|reprocess|schedule   # Daily Shootout data (local only)
```

## Layout

```
src/sim/     simulation: math, rng, config, shapes, puck, goalie, shot, scenario, sim, replay, analysis
src/render/  Three.js scene (react-three-fiber), coords.ts holds the only sim->Three conversion, look.ts holds rendering tuning values
src/render/broadcast/ Medium and High look: arena, environment map, ice wear, crowd, finish (lazy chunk)
src/ui/      React app, menus, HUD, input, session runner, Zustand store, CSS modules
src/shootout/ Daily Shootout rules and processed real shootout data (no browser APIs)
src/challenge/ Friend challenges: 10-shot planner, link codec and scoring (no browser APIs)
src/audio/   Web Audio synthesized sounds
tests/sim/   Vitest (simulation)
tests/ui/    Vitest (stats, no browser)
tests/e2e/   Playwright
docs/        FEATURES.md, ARCHITECTURE.md
```

## Units

Feet and seconds. Center ice (0,0); x along the length; y across; z up. The player's net is at x = +89.
