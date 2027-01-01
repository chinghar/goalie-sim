# Architecture

## Module boundaries

| Folder | Owns | May import |
|---|---|---|
| `src/sim` | Rules, physics, goalie and shooter models, scenarios, replays, tuning config | Only other `src/sim` files. No React, Three.js, DOM, `Math.random`, `Date.now`, or built-in trig. |
| `src/render` | Three.js scene via @react-three/fiber: rink, net, goalie, shooter, puck, cameras | `src/sim` (read-only), `src/ui/session` |
| `src/ui` | React menus, HUD, result panel, settings, tutorial, keyboard/mouse, gamepad and touch input, the session runner, Zustand store | `src/sim`, `src/render`, `src/audio` |
| `src/shootout` | Daily Shootout rules, shot scenarios, score checking, share text, scouting (`daily.ts`), and the processed shootout data (`data/`) | `src/sim` only. No browser APIs, so a server could run the same check. |
| `src/audio` | Web Audio synthesis of stick, puck, post and skate sounds, stereo placement (`spatial.ts`), crowd noise (`crowd.ts`), spoken callouts with the browser's speech (`voice.ts`) | nothing from the app |
| `tests/sim` | Vitest tests of `src/sim` (Node, no browser) | `src/sim` |
| `tests/ui` | Vitest tests of the pure stats functions in `src/ui/stats.ts` | `src/sim`, `src/ui/stats.ts` |
| `tests/e2e` | Playwright smoke tests against the built site | the page only |

`npm run lint` (`scripts/lint.mjs`) enforces the `src/sim` import and API bans; it then runs oxlint (`.oxlintrc.json`) for general correctness and React hooks rules.

Zustand holds UI state only (screen, settings, last result). Per-frame state lives in the session object, never in React state.

Shot history: each live shot's result and analysis (`src/sim/analysis.ts`: net coverage at release, suggested position, first read, late flag, goal reason; `src/ui/Feedback.tsx` puts the reason in words) becomes a `ShotRecord` saved in localStorage (`src/ui/history.ts`, at most 5,000). `src/ui/stats.ts` builds save percentages, expected goals and session trends from them; export is a JSON or CSV download.

## Coordinate system

Simulation units are feet and seconds. The NHL play-by-play layout:

- Center ice at (0, 0). `x` runs along the length, -100 to 100. `y` runs across, -42.5 to 42.5. `z` is height above the ice.
- Goal lines at x = -89 and 89. The player defends the net at x = +89 and faces -x.
- Facing -x, the goalie's right is +y. A left-catching goalie wears the glove on the -y side, a right-catching one on the +y side.
- Net opening: posts' inner edges at y = ±3, crossbar underside at z = 4. Post and crossbar are capsules centered on the goal line.
- Puck: 3 in diameter, 1 in thick, 6 oz. For collision it is a sphere of the puck's radius; resting center height is half its thickness.

Three.js is Y-up. The only conversion is `toThree()` in `src/render/coords.ts`: three = (x, z, -y). Both frames are right-handed.

## Simulation loop

- Fixed step of 240 Hz (`DT = 1/240`). `step(sim, input)` advances exactly one tick.
- The page runs an accumulator: real time multiplied by the slow-motion scale (1, 0.5, 0.25) is consumed in whole ticks. The renderer interpolates between the previous and current snapshot by the leftover fraction.
- Each tick, in order: apply input to the goalie, advance the shooter, integrate the puck, detect collisions, classify the outcome, emit sound events.
- Puck forces: gravity and quadratic air drag while airborne, plus a small sideways curve from spin and, for wobbling or knuckling pucks, a seeded sinusoidal swerve; kinetic friction while sliding. Fast landings bounce off the ice; the boards and glass (a rounded rectangle) reflect the puck. Semi-implicit Euler.
- Other skaters are static capsules: a screener beside the shot path, or a tipper/defender whose stick blade sits on the path and redirects the puck toward a seeded point. A one-timer's pass slides from the passer to the release point, ending on the release tick.
- Goalie contacts rebound by part (restitution and friction per piece of equipment; the glove catches; the blocker steers to its own side).
- Collision is swept. Each shape (goalie parts as oriented boxes, posts and crossbar as capsules) gives a convex signed distance. Along the tick's relative path (puck motion minus part motion), distance is convex in time: a golden-section search finds the minimum, then bisection finds the first contact time. The earliest contact across all shapes wins. Because the whole segment is tested, speed cannot tunnel through a part.
- Outcomes: `goal` (fully across the goal line inside the frame, including off a rebound), else `save` (goalie touched it before any frame contact) or `post` / `crossbar` (frame touched first) once 0.4 s pass with no goal, else `miss` (past the goal line outside the frame, stopped, or timed out). The puck keeps moving after the result, for the replay.
- After the result, `src/sim/playOn.ts` moves the skaters and any loose or carried puck for up to 20 s (`skating.playOn`): live five-a-side play, a faceoff, or a goal celebration and then a faceoff at center. It shares skating, passing and reception code with overtime, draws from its own generator seeded from the shot, never shoots at the player, and leaves the puck alone until the result's details are final. `S_MOOD` in the snapshot tells the renderer who celebrates and who is beaten, and `S_LIGHT` where the light on the scorer is. In a full game `sim.ours` lists what the player's team still does at the far net (goals, or a shootout attempt, in `src/sim/farNet.ts`), counted off in `playOn.done`; `src/ui/fullgame.ts` adds each goal to the score as it goes in. `sim.leaving` sends everyone to the bench (`src/sim/bench.ts`, also used by overtime).
- When a full game is over, `session.leave(won)` sets `sim.leaving` and `sim.won`. `src/sim/bench.ts` then has the winners celebrate for `skating.bench.partyS` and takes everyone to the bench; overtime uses the same code. If the winner is the arena's home team, `session.homeWins()` starts the show: `src/render/homeWin.ts` holds only its start time, and the lights, the crowd, the sound and `src/render/WinShow.tsx` (four instanced draw calls, animated on the graphics card) read its level from there each frame.
- With continuous play off (`sim.stops`, set by the session every frame) none of that happens: the skaters finish their glide (`playGlide`) and the sim stops a second after the result. The Next shot button starts the next shot from its own first tick, with no `sim.lead`. A goal still to come, `sim.leaving` or `sim.endless` starts it again from there.
- Full game with continuous play on: with `sim.lead` set (`createLeadIn` in `src/sim/leadIn.ts`), that play has no time limit. After a while it moves everyone to where the next shot starts and gets the puck to whoever opens it, then sets `playOn.ready`. The session starts the next shot with its own seed and scenario, untouched, and `pictureGap` / `easeGap` glide the drawing over the small difference that is left, and the speed everyone comes in with, in 0.8 s. The skating animation follows each skater (`keepSkating`). A fast forward (`session.fastForward`) plans everyone's way into those places (`planPath`), so that they arrive as the next shot starts, and ends where that way begins, `shotAfterS` before the release. A second press, and the button after a period break, cut straight to it (`cutForward`); a fast forward first plays a copy of the sim on to learn when everyone can be there (`planForward`). `followPath` moves them along it. The next shot then starts with the goalie as the player has them, and its `Replay` carries that goalie.
- Full game clock: one value in `src/ui/fullgame.ts` (`clock`, read through `gameClock`). During a shot it follows the simulation tick (`runShotClock`), in a break the ticks with the puck in play (`runClock`). `session.arrivesIn` tells it when the next goal or shot comes. `sim.endless` keeps play after a result going, and `blowDead` in `src/sim/sim.ts` ends a shot at the buzzer.
- Determinism: a seeded generator (mulberry32) is the only randomness. Trig and `atan2` are polynomial implementations in `src/sim/math.ts`; only `+ - * /` and `Math.sqrt` (IEEE correctly rounded) are used for physics.
- Render snapshot: after each tick `writeSnapshot()` fills a preallocated `Float64Array`. The renderer keeps two and blends them without allocating.
- Catching hand: `Scenario.goalieCatches` (`'L'` or `'R'`, missing means left) goes to `createGoalie`. `STANCES_BY_HAND` in `config.ts` derives the right-handed stances by mirroring the left-handed ones, so each post seal comes from the other post's. `GoalieState.stickSide` (1 or -1) flips the hand ranges, the hand that reaches and the blocker's rebounds. The snapshot's `S_CATCHES_RIGHT` tells `Actors.tsx` to mirror the glove, blocker and stick meshes and `goalieLinks.ts` to swap the arms. `ShotResult.catches` and the scenario kept in each stats record say which side was the glove side. `createOvertimeSim` takes the hand for the home goalie only.

## Replay format

```ts
interface Replay {
  version: 1;
  seed: number;          // uint32
  scenario: Scenario;    // shooter, shot type, speed, release point, target, difficulty
  inputs: InputFrame[];  // sorted by tick, one entry per change
}
interface InputFrame {
  tick: number;          // the tick at which this input takes effect
  keys: number;          // bitmask of goalie actions
  aimLat: number;        // hand target, integer 1/256 ft, goalie-local (+ = goalie's right)
  aimH: number;          // hand target height, integer 1/256 ft above the ice
}
```

An input stays active until the next frame. Aim is quantized to integers so a replay round-trips through JSON exactly. `runReplay(replay)` re-runs the simulation and returns the result; instant replay plays the same log back through the live renderer. Goalie height is part of the scenario, because it changes the goalie's geometry.

## Input devices

Keyboard and mouse, gamepad and touch all write to the same input word and aim. The session combines them each tick: `keys | padKeys | touchKeys | stand`. The sim sees only the resulting input frames, so replays don't depend on the device. Keyboard and touch presses go through `session.press`, which also keeps each new bit until one tick has read it, so a press shorter than a drawn frame still counts. Quick presses made while the goalie is not being played (pause, the count, a held or finished shot, watching overtime) are dropped. `src/ui/gamepad.ts` polls the Gamepad API (standard mapping) once per animation frame: left stick moves, right stick aims (absolute), triggers do T-push and butterfly, bumpers hug the posts. `src/ui/TouchControls.tsx` shows a move stick and action buttons when the touch setting is "on", or when it is "auto" and the device has a coarse pointer; dragging on the view aims. The HUD shows hints for the device used last.

## Scripted plays (Milestone 3)

`scenario.play` (optional) describes a play: skaters with timed waypoints (`team` att or def), events (pass, deke, fake, and one shot that can be a pass-or-shoot choice), the shooter's skill (1–5) and tendency, and randomization ranges. `src/sim/play.ts` validates untrusted play data (share links, imports, saved state) and compiles a play once per shot, from the seed, into per-tick tracks up to the release: every skater's position and facing, the puck, and who holds it. Draw order is fixed: per skater (hand, waypoint jitter), per event (time, chance), then shot type, block jitter, and the shot draws in `shot.ts`.

- Attackers follow their paths. Defenders follow theirs, or do a job: `lane` skates to the passing lane (a covered lane cuts the pass chance), `block` skates to a spot on the shot line, `netFront` stands beside the shot line in front of the crease.
- Passes slide at a fixed speed to where the receiver's stick will be; a shot taken while a pass is still sliding (or right after it arrives) is a one-timer.
- At the release, the compiled release point, shot type and target feed the same launch as preset shots. Skaters hold still while the puck flies; the ones that aren't the shooter are collision capsules. Rebound shooters (`rebound: true`) skate to a loose puck after a save that isn't a catch, and shoot it at the open side. With them, a save stays open for `play.scrambleSeconds`.
- Built-in plays are in `src/sim/plays.ts`. Scenarios without a play resolve exactly as in Milestone 2.

## Scenario creator (Milestone 3)

`src/ui/Editor.tsx` edits the play in the store (`play`, saved in localStorage with the settings and validated when loaded). The map is an SVG in sim feet (svg y = -sim y, so the goalie's right is up). It shows each skater's authored waypoints and, from `compilePlay` with a preview seed, where every skater and the puck actually go, including defender jobs and the release point. Events sit on a timeline and can be dragged in time. "Play it" (Ctrl+Enter) starts shots from the play; Tab in the goalie view returns to the editor with the shot paused.

Every edit goes through `update` (one undo step), `updateLive` (a drag, slide or typing: one step until the next press or change of focus) or `replace`. The steps are whole plays in `store.playHistory`, so they survive facing the play but not a reload; a step also holds the shot setup when the edit changed it. Touch does not rely on hitting a dot: `nearestGrab` picks the closest one within 24 px.

`src/ui/playEdit.ts` holds the pure helpers: share links (`#s=` + base64url JSON of `{v: 1, play, shot, seed}`; the link is read once on load, validated like any other play data, then removed from the address bar), mirror, remix, adding and removing skaters, and plays saved on the device (`goalie-sim-plays`, at most 50).

Text-to-scenario (`src/ui/textPlay.ts`) is a keyword parser: it picks a built-in play or a single shooter at a named place (left and right are the shooter's), then applies shot type, mph, target or tendency, puck motion, skill and modifiers (one-timer, deke, fake, screen, shot block, lane cover, more randomness). It reports what it understood and refuses text with nothing it knows.

Shot-location import (`src/ui/importShots.ts`) reads CSV (header row; x, y, optional type and mph) or JSON (an array, or `{shots: [...]}`), at most 1 MB and 500 rows. Shots at the far end are rotated onto this net; rows behind the goal line or with bad numbers are skipped. The shots are stored with the settings and played in order by the Imported shots mode, each from the slot preset's shooter releasing at the spot.

## Daily Shootout (Milestone 4)

Data: `scripts/shootouts.mjs` runs locally in Node, never in the browser. `fetch --season 20232024` reads the weekly schedule, the play-by-play of each regular-season game that ended in a shootout (at most 300), and each shooter's handedness, one request every 0.7 s, cached in `.cache/nhl/` (ignored by git). It keeps only shooter, goalie, order, shot type, spot (rotated onto the net at x = +89), result and miss reason; no logos or photos. `review` lists each game with its problems (missing hand, unknown shot type, odd spot, too few attempts); flagged games are left out of the schedule until fixed in `data/shootout-overrides.json` (`{"<gameId>": {"exclude": true}}` or `{"attempts": {"<index>": {...fields}}}`) and `reprocess` is run. `schedule --from YYYY-MM-DD --weeks N` queues days, with themed days and no repeats within 60 days; offseason days are queued the same way. Days past the end of the schedule fall back to a stable pick from the date.

Rules (`src/shootout/daily.ts`): turn k alternates teams, starting with whoever shot first in the real game. `standing()` replays the shootout from the player's results: three rounds with an early end when one side can't catch up, then sudden death. Each faced turn has a fixed scenario (`attemptScenario`) and seed (FNV hash of `shootout#<day>#<k>`), so a turn plays the same for everyone.

Checking: each faced shot's input log is saved with its result. `verifyShootout(shootout, day, logs, heightFt, catches)` (`catches` is each attempt's hand; missing means left) re-runs every log with `runReplay` and rescores the shootout. Nothing runs it on a server yet (client-only by the owner's decision).

UI: `src/ui/ShootoutScreen.tsx` loads the data on open (separate chunks). `src/ui/shootout.ts` keeps the player's record per day in localStorage (`goalie-sim-shootout`). A turn is marked started before the shot; a record still marked started on the next visit (reload, or leaving mid-shot) is settled as a goal. "Next" after a shootout shot returns to the shootout screen. Practice replays a faced turn with the same seed and records nothing.

## Broadcast look (Milestone 6, part 1)

Quality paths: `settings.quality` picks the scene, and the Canvas remounts when it changes (`key={quality}`). Low renders `LowStage.tsx`: the same players and goalies sculpted on a coarser grid (`setCoarse` in `gear.ts`, `LOOK.detail.low`) in one plain material (`LOW_MAT`), and the same arena shapes with painted light (`LOOK.low`): one draw call per group, a crowd picture on flat rows, ice worked out per pixel, blob shadows, no shadow maps, mirrors or bloom. `IceReflections.tsx` draws soft reflections of players and posts on Low and Medium; High has a real mirror. Medium and High render `src/render/broadcast/BroadcastStage.tsx`. `Stage` in `Scene.tsx` builds the arena and compiles its shaders while the players are still being sculpted, and draws nothing until both are in (plain state, because React holds back each replaced Suspense placeholder for 300 ms); if the broadcast chunk fails to load, `LowStage` stands in. The Canvas has `antialias` on Low only, so thin far rink lines stay solid instead of breaking into dashes; Medium and High get MSAA from the composer. Pixel ratio per tier is in `LOOK.dpr`.

Slow computers: everyone starts on Medium. `Pace` in `Scene.tsx` times the first 1.5 s drawn in a browser (`LOOK.pace`); if Medium is too slow it changes to Low and the menu says so. `settings.paced` records that this was done, so a later choice of Medium stays.

Failures: `src/ui/Failed.tsx` wraps the app. A file that does not arrive, or a browser without WebGL, shows a message and a Reload button, never a blank page. Saved settings are checked field by field when they load (`merge` in `store.ts`); missing sound and full storage are ignored.

Lazy chunk: `BroadcastStage` is loaded with `React.lazy`, so its code (arena, crowd, ice, finish and the three.js pieces only it uses) is a separate chunk. Low never requests it; an e2e test checks that no request URL contains `BroadcastStage`.

Environment map: `envmap.ts` builds a small lit arena scene and bakes it once with `PMREMGenerator`. It lights the gear, players and ice. Medium and High differ in crowd size (`LOOK.crowd`), shadows and the ice reflection (High only).

Arena: `arena.ts` builds the stands, upper wall, roof steel, lamps and light beams from the one row layout in `LOOK.stands`; `upper.ts` holds their materials (light falloff up the bowl, suites, LED ribbon and scoreboard, soft beams). `boards.ts` holds the board, ad and glass materials; every ad name is fictional. Each arena's `glow` in `LOOK.arenas` sets its suite, screen, beam and haze light.

Crowd: `Crowd.tsx` draws spectators as instanced meshes, one per sector and tier, so sectors out of view are skipped. Seat positions come from `seats.ts` (the same rows as the stands). `people.ts` sculpts one seated fan at three detail levels, picked by sector distance (`LOOK.crowd.nearFt`). Pose, skin, hair and shirt vary per person in a small shader patch, with no per-frame object creation.

Ice: `Ice.tsx` is one opaque surface. Its shader draws the paint lines as signed distances, so arcs stay smooth at any distance, and reads a wear texture (`iceWear.ts`: blade marks in red, snow in green) that collects marks as players skate. High adds a blurred mirror image weighted by viewing angle; objects in `notReflected` are left out of it. Low keeps the simple ice (`PlainRink` in `Rink.tsx`).

Sculpted shapes: `sdf.ts` describes a shape as a signed distance function, meshes it with surface nets (`sculpt`), and cuts colour edges exactly along a second shape (`paint`). `gear.ts` and `figure.ts` build goalie gear and skaters this way. Each vertex also carries crease darkening and roughness. `coarsen` makes the lighter copy that players use beyond `LOOK.detail.farFt`; `setDetail` in `rig.ts` swaps them. On Medium and High, `sculptAhead.ts` starts up to `LOOK.sculptThreads` workers (`sculptWorker.ts`) as the page loads; they run every builder in `JOBS` and send the raw meshes back, and `Stage` waits for them. A shape that does not arrive is sculpted on the main thread, with the same result. A new sculpted shape should be added to `JOBS` or `FIGURE_SHAPES`; `tests/ui/sculptAhead.test.ts` checks this. On Medium and High, `simplify.ts` (meshoptimizer, bundled with Three.js) then drops, on the sculpting thread, triangles that flat areas do not need, before the slow crease shading; a shape sculpted on the main thread as a fallback keeps them all.

Surface maps: `noise.ts` holds repeating Perlin and cell noise (adapted from FastNoise Lite, MIT, notice in the file) and `surfaceMap`, which packs one height field into slope (red, green), height (blue) and a mask (alpha). `materials.ts` paints the jersey and leather maps the first time a Medium or High material compiles, so Low never pays for them; `Ice.tsx` paints the blade cuts the same way.

Particles: `particles.ts` holds one pool drawn in one call. A particle is written once, when it is born; the vertex shader works out its path, size and fade from its age, so nothing is updated per frame. `SkateSpray.tsx` starts the skates' snow and `ImpactParticles.tsx` the saves, posts and goals, from the settings in `LOOK.effects`. Particles fade where they meet the ice and around the puck, so the puck always shows through.

Gear fit rule: `gear.ts` builds each goalie gear part as a shaped mesh scaled to fill its unit box, at least 90% of the box on every axis, so the shape matches the collision box the sim uses. A pad whose lateral half extent is larger than its vertical one (butterfly) uses a lying-pad variant.

Skating clock (Milestone 6 part 49): `skating.ts` owns everyone's skating state. The loop that runs a sim calls `resetSkating` when it starts one, `tickSkating` after every sim tick (240 a second) and `drawSkating` for every drawn frame; both loops do this (`src/ui/session.ts` for every shot mode and replays, `src/ui/overtime.ts`). Drawing code only reads `skating[slot].drawn` and `farGoalie`: slot 0 is the shooter, slot n + 1 is skater slot n. Never step a skater in `useFrame`, or its motion will depend on the frame rate and play speed. A replay skates from tick 0 up to its first frame, so it opens on the live shot's poses. Legs freeze when the sim pauses. Arms follow the stick hands. `stride.ts` and `skatePose` in `skate.ts` are the older versions of this; only their tests use them.

Skating motion: `motionFrom` in `skate.ts` reads speed, travel direction (relative to the facing) and turn rate from two sim snapshots, and `smoothMotion` eases them (`LOOK.skate.smoothTau`, `turnTau`). `stepSkateController` in `skateController.ts` picks one of 13 states (stand, accelerate, stride, glide, crossover, stop, backward, pivot and so on) with hysteresis, advances the stride phase by the distance covered, and eases the pose toward that state's. No joint turns faster than `LOOK.skate.jointRate`. The hips turn up to `LOOK.skate.hipMax` away from the chest so the blades run along the ice. A one-tick move faster than `LOOK.skate.maxSpeed` is two players being pushed apart, not skating. `rig.ts` builds the joints (pelvis, hips, knees, ankles, torso) and applies a pose, then drops the pelvis so the lowest blade rests on the ice. Stick blades and the puck stay where the sim puts them: the shooter's stick hangs off the root, not the rig, and the other skaters' sticks are placed in world space from the sim's blade point. Low draws box players with straight legs: `poseBoxes` puts their feet, lean and stride timing where the same pose puts the jointed players' (no knees, ankles or arm motion). `tests/ui/skating.test.ts` checks all of this in every mode. Tuning is `LOOK.skate`.

Finish: `Finish.tsx` takes over rendering. It draws the scene into a half-float target with MSAA (`LOOK.msaa`), then half-resolution ambient occlusion (High only) and bloom (only light above a threshold), then one final pass that applies occlusion, bloom, the grade, tone mapping, sRGB and dither. Tone mapping is applied once, there. VR skips Finish. Before its first frame it compiles all shaders with `compileAsync` and draws nothing until they are ready (`scene.userData.compiling`), for at most `LOOK.maxWait.compile` seconds. Only High keeps the depth buffer. In High replays (not overhead) the final pass blurs what lies past the puck, shooter, goalie and net; it blurs from a half-size copy, and blurred pixels never sample sharp ones in front. In High replays the final pass also draws motion blur (`STREAKS`): it rebuilds each pixel's place from depth, moves it back by the travel of the player it stands in (`uMovers`), and projects it with the last frame's camera, shake left out (`camShake`). Limbs and sticks have no speed of their own, so they streak with their player. The puck and what stands beside it are left alone.

Shadows: `KeyLight.tsx` casts the key light's shadows over a square that follows the play. `SkaterShadows.tsx` (every quality) adds one soft shadow per player and a tight one per pad and blade; `rig.ts` notes where the blades are (`bladeSpots`) when it poses a skater.

Tuning: rendering values (colors, counts, grade, tone mapping, stride) live in `src/render/look.ts` (`LOOK`). Simulation tuning stays in `src/sim/config.ts`.

## Accessibility options (Milestone 6, part 3)

`settings.a11y` (in `src/ui/store.ts`) holds field of view, steady camera, comfort vignette, color mode, remapped keys and gamepad buttons and captions; `sanitizeA11y` in `src/ui/bindings.ts` cleans it on load. `bindings.ts` maps actions to keys and buttons (Esc, Tab and Start are fixed), and `input.ts`, `gamepad.ts` and `ControlsPanel.tsx` read it. With steady camera on, the camera and the aim origin both use `session.camEye`, an eased copy of the sim eye; otherwise they use the raw eye. The comfort vignette (`comfort.ts`, `Vignette.tsx`, `LOOK.comfort`) is a screen overlay. Color modes are `LOOK.colorModes`; analysis overlay markers also differ in shape, so color is never the only cue. Captions come from sim events into the fixed-size ring buffer in `captions.ts` (no allocation per push), drawn by `CaptionLine.tsx`.

## Sound pass (Milestone 6, part 4)

Sim events carry no position. `session.ts` places each one where the puck is at that tick (goalie skate sounds sit at the listener), using `place` in `src/audio/spatial.ts` with the goalie's facing, and `playEvent` pans it, lowers it with distance and muffles it from behind. `crowd.ts` keeps one looping filtered-noise murmur whose level follows the shot phase, plus a cheer, groan or "ooh" when the outcome is known. Teammate callouts are read from sim state after each tick by `src/ui/callouts.ts` (screen at setup, each pass, one rebound per shot when an attacker can reach it), spoken by `voice.ts` with the browser's speech and captioned. None of this feeds back into the sim, so replays are unchanged. Volume, crowd and callouts are `settings.volume`, `settings.crowd` and `settings.callouts`.

## Arena presets (Milestone 6, part 5)

`LOOK.arenas` in `src/render/look.ts` holds four presets (pro is the base look). `settings.arena` is a preset id or `rotate`; `currentArena()` in `src/ui/arena.ts` resolves Rotate once per page load. `Scene.tsx` passes the id to `BroadcastStage`, keyed by it, so a change remounts the stage and its existing cleanups dispose the old geometry, materials, textures and environment map. The stage passes the preset's colours to the board, stand and roof geometry, its light to the lights and tone mapping, its wear scale to `Ice`, its grade to `Finish`, and its crowd fill to `Crowd` (not rendered when empty). `session.ts` scales crowd noise by the preset. Low has no arena and is unchanged.

## Phone layout, offline play and trackpad aim (Milestone 6, part 6)

- Website colors, type sizes, spacing and timings are CSS variables in `src/ui/global.css`, which also styles plain inputs, selects and key caps. `src/ui/app.module.css` holds one class per control (`primary`, `secondary`, `small`, `segs`, `panel`, `sheet`); a selected button is `aria-pressed`, not another class. `menu.module.css` has only the menu's own layout.
- Phone layout is CSS media queries in `src/ui/app.module.css`: phone = `(max-width: 599px), (max-height: 499px)`; upright phone = `(max-width: 599px) and (orientation: portrait)`. Larger screens are untouched. `src/ui/screen.ts` (`useMedia`, `PHONE`, `PHONE_UPRIGHT`) holds the one rule CSS cannot: `TouchControls` hides while the result shows on an upright phone (the result's own Replay and Next cover it) and while a drill prompt shows; on a sideways phone the result leaves only Pause. The touch hint hides after the first touch drag of a visit (`dragged`, not saved), once the result shows, and in replays.
- Upright, the touch buttons sit beside and above the stick (`--stick` sets both sizes) and Replay is left out, because the result sheet has it. `.touchRight` ignores the pointer so gaps between buttons still aim. The scenario creator turns into one scrolling column below 720 px wide. `tests/e2e/phonePlay.spec.ts` checks that every control can be touched from 320x568 to a tablet (part 28).
- Offline play: `public/sw.js`, registered in `src/main.tsx` in production only. Pages are network first with the cached page as fallback; same-origin files are cache first. The `stamp-sw` plugin in `vite.config.ts` writes a per-build id and a precache list into `dist/sw.js`: the page and every built file except the shootout data, fetched at install because the first visit loads them before the worker exists. Each build has its own cache; older caches are deleted on activate. Cache lookups ignore `Vary` (module scripts send `Origin`), and cache writes never fail a request. Playwright blocks service workers except in `tests/e2e/offline.spec.ts`.
- Trackpad aim: `aimReach` and `scalePointer` in `src/ui/input.ts` scale mouse-type pointer positions (trackpads report as mouse) by `settings.trackpadReach` before the session records them, so replays are unchanged.

## Mask view (Milestone 6, part 7)

`settings.maskView` turns on `src/ui/MaskView.tsx`, a static SVG over the canvas (under the HUD, `pointer-events: none`): a radial rim, a chin gradient and blurred cage bars, all from `LOOK.mask` in `src/render/look.ts`. `maskShown` in `src/ui/mask.ts` limits it to the play screen with the goalie camera (live play, or a replay on the goalie camera); `insideClear` is the clear oval (radii 0.30 × 0.275 of the screen) that no bar or rim enters. On Medium and High, `Finish.tsx` reads `maskShown` in its `useFrame` and its grade pass blurs (two rings of 8 taps) and darkens outside the oval. The simulation and replays are untouched.

## Gear designer (Milestone 6, part 8)

`settings.gear` holds palette keys (`main`, `trim`, `accent`, `mask`, `jersey`) and `padStyle`; `sanitizeGear` in `src/render/look.ts` checks saved values slot by slot (anything unknown takes Classic's value). `gearColors` turns a design into hex from `GEAR_PALETTE`. `gearShapes(colors)` in `src/render/gear.ts` builds every goalie part (and the butterfly pad) in those colours and keeps one design: a new one disposes the old geometries. `Goalie` in `Actors.tsx` takes its geometries from it at every quality. The panel (`src/ui/GearPanel.tsx`, with the non-default presets in `src/ui/gearPresets.ts`) is loaded on demand from Settings. Shooters and defenders keep their own jerseys. The simulation and replays are untouched.

## Shooter levels (Milestone 6, part 9)

`Scenario.level` (`'youth' | 'junior' | 'pro'`, missing means Pro) is read by both paths of `resolveShot` in `src/sim/shot.ts`: `DEFAULT_CONFIG.level` multiplies shot speed and windup and adds aim spread on top of difficulty (presets) or shooter skill (plays). A hand-set speed is kept, no random draws were added, and old replays play back unchanged. `settings.level` feeds `currentScenario()`; the Level row sits under Difficulty on the main menu and in Settings, and the HUD names a non-Pro level. Daily Shootout, real-game shots and the Daily challenge drill (one shared best for everyone) stay Pro.

## Clip export (Milestone 6, part 10)

"Save clip" in the result panel loads `src/ui/clipRecorder.ts` on demand. It restarts the replay (`session.startReplay(true)`, waiting while the play settles), and on each frame, in react-three-fiber's `addAfterEffect` (after all rendering, same animation frame, so no `preserveDrawingBuffer`), copies the WebGL canvas (handed over by `src/render/ClipTap.tsx` as `session.glCanvas`) into a 2D canvas at most 1280 px wide and draws the caption. `MediaRecorder` records that canvas (`pickMime` in `src/ui/clip.ts`: MP4 first, then WebM, 5 Mbps); it stops 1 s after the replay's result, or is discarded on pause, a new shot or leaving the play screen. When `navigator.canShare` accepts files the clip waits in `store.clipFile` (`clip === 'ready'`) for "Share clip", which calls `navigator.share` inside the tap (phones refuse it later), with "Download clip" beside it; otherwise it downloads. Frame size is even (`clipSize`) for H.264. The simulation and replays are untouched.

## Full-game mode (Milestone 6, part 11)

`src/fullgame/plan.ts` (no browser APIs, lint-checked like `src/sim`) turns a seed, level and difficulty into a whole made-up game: shot times per period, opponent power plays, each shot's scenario and sim seed, and your team's goals (`planGame`). `gameState` derives score, period, clock, shots and saves from the plan plus your outcomes; A tie goes to overtime (below), then `shootoutShot` and `shootoutDone` run the shootout. Tuning values are `FULL_GAME` in `src/sim/config.ts`; `PLAN_VERSION` (`src/fullgame/version.ts`) must be bumped when a change would alter an existing seed's game. `src/ui/gameSave.ts` keeps `localStorage['goalie-sim-game']` (`current` game: seed, settings, outcomes, shootout, menu summary; `record`: wins and losses) and drops saves from another plan version. The running game (`src/ui/fullgame.ts`), its HUD scoreboard and cards (`GameUI.tsx`) and its menu block (`GameMenu.tsx`) are lazy chunks; `store.game` holds the card on screen and the result-panel note, the HUD scoreboard shows the card's own score while one is up, and `nextShot` hands Next to the game while it is set. Live shots are recorded in the history as `Full game`; shootout attempts do not count in the game's shots, saves or save %.

## Friend challenges (Milestone 6, part 12)

`src/challenge/challenge.ts` (no browser APIs, lint-checked like `src/sim`) plans 10 deterministic shots from a seed, level and difficulty (`planChallenge`), validates and serializes `#c=` link JSON (`parseChallenge`, `challengeJson`), and computes scores and rankings (`markOf`, `avgMs`, `stopped`, `ranked`, `resultLine`). Tuning values live in `CHALLENGE` in `src/sim/config.ts`; `CHALLENGE_VERSION` must be bumped if a change alters an existing seed's shots or the link format. On page load, `App.tsx` clears any `#c=` hash and hands it to the lazy runner `src/ui/challenge.ts`, which drives shots through `session.startShot` (recorded as `Challenge`) and tracks reactions. Lazy `src/ui/ChallengeUI.tsx` renders the intro card, the result-panel comparison strip (showing prior players' marks only for shots already faced), and the ranked end table with copy/share chain links (up to 8 players). `playSpeed` in `src/ui/store.ts` forces slow motion to 1x during a challenge without changing `settings.timeScale`.

## Static deploy and embeddable scenarios (Milestone 6, part 13)

`vite.config.ts` reads `VITE_BASE` (default `'/'`), `src/main.tsx` registers `${import.meta.env.BASE_URL}sw.js`, and `stampServiceWorker` stamps the resolved base path into `dist/sw.js` (`BASE` and `PRECACHE`) so offline play works at root or under a subpath such as `/goalie-sim/`. `.github/workflows/deploy.yml` runs lint, typecheck, unit tests, builds with `VITE_BASE=/<repo>/`, and deploys `dist/` to GitHub Pages on push to `main`. The site is also on Vercel at https://goaliesim.vercel.app/, served from the root path; link previews in `index.html` name that address. `vercel.json` lets browsers keep `/assets/` files for a year: their names change with their content, so the service worker's install and later updates reuse what the browser already has. In `Editor.tsx`, "Copy embed" builds an `<iframe>` snippet (`embedSnippet` in `src/ui/playEdit.ts`) pointing to `?embed=1#s=...`. On load, `App.tsx` detects `embed=1` and hands `location.hash` to the lazy runner `src/ui/embed.ts`, which decodes the shared play in memory (without touching saved plays or history), starts shot 1 with the shared seed, and locks out the menu, editor, pause panel and clip export; `Hud.tsx` shows the play name plus an "Open in Goalie Sim" link and `ResultPanel.tsx` offers Replay and Try again.

## Experimental webcam head tracking (Milestone 6, part 14)

Opt-in, browser-only webcam head tracking (always starts Off each visit; `settings.headTrackStrength` persists). Toggling On in `Panels.tsx` loads the lazy chunk `src/ui/headTrack.ts`, opens `getUserMedia` (160×120 front camera), and runs at ~15 Hz using the browser's `FaceDetector` API when present with a pure-TS YCbCr skin-centroid fallback (`findFaceCenter` and `createHeadFilter` in `src/ui/headTrackMath.ts`). Smoothed eye-lean and yaw/pitch offsets (tuned in `LOOK.headTrack` in `src/render/look.ts`) are written in-place into `session.head` and applied by `CameraRig.tsx` during live goalie views only (ignored in replays, zero per-frame allocations, `src/sim/` untouched). Turning Off or `pagehide` stops all camera tracks and resets `session.head`.

## WebXR VR with tracked hands (Milestone 6, part 15)

Zero-dependency browser WebXR using Three.js's built-in `gl.xr`. On mount, `App.tsx` silently checks `navigator.xr?.isSessionSupported('immersive-vr')`; only when true does `Menu.tsx` show **Enter VR**. Clicking it loads the lazy chunk `src/ui/vr.ts`, requests an `'immersive-vr'` session (`local-floor`, `hand-tracking`), attaches it to `session.gl` (captured by `ClipTap.tsx`), and mounts the lazy `src/render/VrRig.tsx` inside `<Canvas>`. `VrRig` parents the XR camera in a rig group scaled `1 m → 3.28084 ft` at the goalie's crease, reads tracked left/right controllers and gamepads through pure helpers in `src/ui/vrMath.ts` (`vrAimFromHands`, `vrControlsFromPads`), and writes in-place into `session.vrAim` and `session.vrKeys` with zero per-frame allocations so `src/sim/` and replays remain 100% deterministic.

## Crease Radar & Behind goalie view, 5v5 Presence & Wraparound Tracking (Milestone 6, parts 16–17)

- **Crease Radar (part 16):** Compact top-right overhead SVG (`src/ui/CreaseRadar.tsx`, toggled by `settings.creaseRadar`, default on) driven imperatively via `requestAnimationFrame` from `session.view` so zero React re-renders occur per frame. Shows the goal posts, blue crease, goalie dot with facing cone, and shooter/puck dot.
- **Live Camera (`Behind goalie`, parts 17 & 20):** Persisted `settings.liveCamera` (`'crease' | 'firstPerson'`, default `'crease'`, toggled anytime with the View button on the play screen, `V` or Settings). In `Behind goalie`, `CameraRig.tsx` sits tightly behind/above the goalie (`LOOK.creaseCam`) so the red goal posts/crossbar, blue crease, solid leg pads/five-hole/stick/hands, and incoming 5v5 attack are all visible; `Actors.tsx` renders head & torso with preallocated translucent ghost materials (`opacity: 0.24`) so upper-body coverage is shown without blocking low slot shots; `maskShown` automatically hides `MaskView`. `First person` keeps a slightly pitched-down `FP_PITCH = 0.24` lens.
- **Drills that teach the right thing (part 38):** `pickScript` in `src/ui/drills.ts` asks the simulation's `predictShot` where the puck will reach the goalie and aims the picked hand there, limited by `pickReach` (`src/sim/config.ts`), for the side and height that match `bestChoice`; the others go to fixed spots. `shot.predicted` changes at the release, so read it only after that. It only writes inputs, so the log replays as before.
- **The shot you picked (part 37):** `drawPossession` in `src/ui/drills.ts` picks the possession and seed of a menu shot. It resolves the shot and steps the seed until `fitsSetup` holds and the traffic is the one asked for, at most `setupFit.tries` times, so the simulation is untouched and the recorded scenario and seed replay as before. Seeds that are given (Daily challenge, shared plays) are never redrawn.
- **5v5 presence & deflections (part 17):** Non-breakaway presets (`point`, `slot`, `oneTimer`) spawn realistic offensive-zone 5v5 skaters in `src/sim/shot.ts` (up to 9 other skaters, kept clear of the shot corridor); scripted plays (`crossIce`, `wraparound`, `scramble`) carry 9 skaters and `twoOnOne` adds a trailing backchecker (`src/sim/plays.ts`); `shootout` and `breakaway` stay 1-on-0. Deflection/tip rates are raised in `DEFAULT_CONFIG.traffic` and `FULL_GAME.traffic`; `PLAN_VERSION` and `CHALLENGE_VERSION` are bumped to `2`.
- **Wraparound tracking (part 17):** `src/sim/goalie.ts` tracks pucks behind the goal line without the old `dx < -0.5` cutoff, widens `maxYaw` (`1.55 rad`) and `yawRate` (`7 rad/s`), and lets `postL`/`postR` angle toward the puck on that post's side during live tracking while holding `g.alpha` after release.
- **Dynamic 5v5 skater movement (part 18):** `skaterAt` in `src/sim/shot.ts` gives every non-shooter skater on non-breakaway presets (`point`, `slot`, `oneTimer`) a deterministic C¹ cubic Hermite skating path into their release/screen/tip/pass spot followed by a `0.8 s` post-release glide (`src/sim/snapshot.ts`); `playGlide` in `src/sim/sim.ts` adds smooth post-release follow-through/crease-crash glide for non-rebounder skaters in scripted plays. `shootout` and `breakaway` stay 1-on-0.
- **Coordinated 5v5 Offensive-Zone AI (part 19):** `src/sim/ai5v5.ts` (`compileAi5v5`) runs a deterministic 240 Hz steering & decision engine for five distinct offensive roles (`C`, `LW`, `RW`, `LD`, `RD`) and five defending roles (`D_LD`, `D_RD`, `D_C`, `D_LW`, `D_RW`) across five offensive-zone patterns (`cycle`, `pointShot`, `crossIce`, `netDrive`, `slotAttack`). Uses dynamic role-based targets responding to puck location and defensive pressure (crowding, slot congestion, low collapse), teammate/opponent separation, pass anticipation, post-pass role rotations, and state-based carry/pass/shoot decisions, compiling into `CompiledPlay` for standard non-breakaway shots (`PLAN_VERSION = 3`, `CHALLENGE_VERSION = 3`).
- **Puck cover & in-stride shootouts (part 21):** Remappable `KEY.COVER` (`G` / gamepad D-pad Up / TouchControls `Cover`) commits the goalie low for `0.35 s` (`goalie.ts`) and smothers any loose puck within `3.6 ft` / `z <= 0.8 ft` / `<= 38 ft/s` (`tryCover` in `sim.ts`), stopping scrambles immediately and resolving as a covered save. Breakaway (`carry()` in `sim.ts`), `PLAY_PRESETS.shootout` (`plays.ts`), and Daily Shootout (`daily.ts`) keep the shooter skating continuously right through release with zero pre-shot pause.
- **Arena audio & cooperative hand controls (part 22):** `sim.ts` emits periodic spatially-placed `skate` scrapes during live play and a synthesized dual-tone pea-whistle (`whistle` in `sfx.ts`) when play stops on saves/covers; `startGoalHorn()` / `stopGoalHorn()` in `sfx.ts` plays a sustained low brass chord on opposing goals until the next shot, replay, pause, or menu. `goalie.ts` shrinks `handDeadzone` (`0.08 ft`), boosts hand speed, and lets the off-hand cooperatively track 60% of vertical `aimH`; `Hud.tsx` displays a zero-re-render active hand indicator (`L · Glove` / `R · Blocker` / `Both hands`).

## Main menu (part 24)

- `src/ui/Menu.tsx` (lazy) is one layout: title, deck, tools. The open tray and dialog are local state; `src/ui/GameMenu.tsx` holds the Continue card and the native `<dialog>`s (abandon, matchup), which keep and return the focus. Styles are in `menu.module.css`; shared panel styles (`.panel`, `.sheet`) stay in `app.module.css`.
- `src/ui/menuNav.ts` moves the browser's own focus to the nearest control in a direction. The keyboard arrows (menu) and `gamepad.ts` (menu, dialogs, panels, pause) both use it: A presses, B clicks the top `[data-back]` button.
- Camera: `onMenuCam` in `coords.ts` says when the menu camera is on. Settings and Controls opened from the menu show the live view, since they change it. `CameraRig` places the title shot or the setup shot from `LOOK.menuCam` (aspect ratios between `tall` and `wide` blend), then swings around the goalie for `moveS` seconds on any change, including into play. Steady camera or reduced motion: no drift, straight cuts.
- First frame: `index.html` draws `#boot` before any script; `Menu` removes it. `store.sceneReady` turns true once the whole scene has drawn four frames, and the cover over the canvas fades. Buttons work before that; a shot started early waits for the scene.

## Goal netting

`src/render/netCloth.ts` is the netting as cloth: points joined by cords, pinned to the red frame. It is drawn only. `containPuckInsideGoal` in `src/sim/rinkBounds.ts` stays the hard boundary, and the cloth never changes the simulation. After a goal it also deadens the puck (`NET.backBounce`, `NET.dragPerTick`) so it comes to rest in the net; nothing before the goal counts is affected.

- Time: `session.goalTick` (set in `netGoal.ts`) runs after every simulation tick of a goal, so slow motion, pause and replays move the net exactly like the live goal. The session keeps ticking it after the shot is done, until the net is still. Overtime calls it too.
- Puck: the simulated boundary is a box, but the drawn mesh slopes, so the simulated puck can be beyond the mesh. `net.puck` is where the puck is drawn: held in the pocket, then eased back to its simulated place (`LOOK.net.holdS`, `returnS`). `Puck` in `Actors.tsx` uses it for the puck, shadow and trail.
- Drawing: `Net` in `Rink.tsx` writes points and normals only while the net moves. At rest it costs nothing.
- Reduced motion: the netting stays still and the puck is kept in front of it.

Tuning is in `LOOK.net`. Pucks hitting the outside of the net do not move it.

## Boards

`boardBounce` in `src/sim/puck.ts` keeps `boardRestitution` of the speed into the boards and `boardVerticalKeep` of the vertical speed. The speed along the boards is lost by friction that grows with the impact (`boardSlideKeep`: `boardGrip`, at most `1 - boardFriction`), so the many light touches of a rim do not stop the puck. `src/sim/puckPredict.ts`, which the players read, uses the same bounce.

## Overtime

`src/ot/sim.ts` is its own full-rink simulation. The home goalie is the same `GoalieState` as in the other modes: `session.playerInput` reads the player for both, and `predictShot` in `src/sim/goalie.ts` tells the glove button where a shot will pass. In the broadcast view `stepOvertime` gets no input and `computeAiHomeGoalieInput` plays the goalie. `stats.homeSaves` counts the home goalie's stops; `stats.saves` counts both goalies. `nextShot` and `replay` do nothing in overtime, except that `nextShot` starts a rematch after a winner.

In a full game, `faceOvertime` in `src/ui/fullgame.ts` passes `startOvertime` a `GameOvertime`: a seed from the game's seed, the game's difficulty and score, and a time limit (`FULL_GAME.overtimeS`). `overtime.ts` stops play at the goal or the limit and calls `onEnd` once; `store.game` stays set, so the game's cards draw over the rink and `nextShot` goes to the game. The save's optional `overtime` field holds the shots faced in it; saves from before overtime load without it.

The balance values are in `config.overtime`, and `tests/sim/overtime.test.ts` plays 400 games each with a good and a still goalie to hold them in place. When you measure balance, spread the seeds (the test multiplies by 2654435761): neighboring seeds give nearly the same first random number, so seeds 1, 2, 3 all give the same team the opening faceoff.

## Getting ready

Controls tutorial (`src/ui/tutorialSteps.ts` has the words and what counts as done, `Tutorial.tsx` draws it): `store.tutorialStep` 0-10 are the control steps, faced with a shooter who waits ten hours (`tutorialWait`), 11-13 the practice shots, 14 the last card. No timer changes the step. `store.taught` names the touch controls to light up. While `store.tutorialCard` is set, a gamepad moves between the card's buttons. Replay and Next have nothing to act on, so `nextShot` and `replay` tell `session.onTutorKey` instead.

Entering play from any other screen holds the game for `LOOK.start` seconds. A store subscription at the end of `src/ui/session.ts` sets `session.startIn` whenever the screen becomes `play` (not for the tutorial), and `session.advance` passes no time to the simulation or to overtime until it reaches 0. No tick runs, so recorded inputs still start at tick 0 and results are unchanged. The frame loop starts only when the scene is ready, so a slow load does not use up the count.

`starting` in the store is 0 while the camera settles and a still copy of the old screen fades out (`App.tsx`), then 3, 2, 1 (`StartCount.tsx`), then null. `session.skipStart` ends it; `input.ts` and `gamepad.ts` ignore the key or button that skipped until it is let go.

## Performance

`scripts/perf.mjs` measures the production build on the real GPU: load times, frame time with the frame cap off, script time (`--capped`), draw calls, triangles and memory (`--shots 20`). Compare two builds by alternating between them; runs then agree within about 0.1 ms.

Measured on an M2 (Milestone 6 part 25), so nobody has to try these again: frames are limited by pixels, not geometry. Removing the shadow pass, or a million triangles, does not change the frame time measurably. The largest costs are the 4x MSAA half-float target, the crowd and the final passes.
