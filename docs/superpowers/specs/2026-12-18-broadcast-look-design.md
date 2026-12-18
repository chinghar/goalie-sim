# Broadcast Look (Milestone 6, part 1): design

Status: draft for owner approval, 2026-12-18.

## Intent

The owner wants Goalie Sim to feel more real, and what breaks the feeling today is that it "looks like a game": box-shaped players, one key light and fog, an empty dark arena, plain flat ice. This piece makes the picture look like a TV hockey broadcast, built entirely in code with what `three` already ships. Lifelike human models (outside 3D files) are a later, separate piece, done only if the players still look too much like a game after this one.

Milestone 6 in `docs/FEATURES.md` is about fifteen independent projects. This is the first one, chosen by the owner. It covers the visual half of "Rink, lighting, crowd, and ice wear options" and the look of players and goalie gear. Nothing else from Milestone 6 is in it.

## Goals

- The goalie's first-person view, and the replay cameras, look like a hockey broadcast: bright even arena light, white boards and glass, full stands with a crowd, clean ice with soft reflections and light wear, and a slight TV-style color finish.
- Players (the shooter and the other skaters) are rounded, jointed figures with a skating stride and a shooting motion, not boxes.
- The goalie's own gear seen in first person (pads, glove, blocker, stick) and the whole goalie in replay cameras is shaped like real equipment.
- Medium quality holds a steady 60 frames per second at 1920x1080 on a typical laptop with built-in graphics (for example an Intel Iris Xe or Apple M1 class machine). High quality adds extras for stronger machines.

## Non-goals

- No change to the simulation or the Simulation Spec: shots, saves, timing and results are untouched. `src/sim` is not edited.
- No sound changes (crowd noise, spatial audio, callouts are a later piece).
- No first-person mask view: no cage drawn across the goalie's own view, no peripheral vision, focus blur or head tracking (a later piece). The goalie's mask, cage included, is still modelled for replay cameras (see Goalie gear).
- No in-game menu to pick between rink, lighting or crowd looks; the only control stays the existing Quality setting (Low, Medium, High).
- No outside 3D model, texture or image files; no new npm dependencies. Everything is generated in code, using `three` and its bundled `three/examples/jsm` modules.
- No gear designer (a later piece).

## Anti-goals (would make this a failure even if it works)

- Goalie gear that looks bigger or smaller than what actually blocks the puck. What you see stop a shot must be what the sim says stopped it.
- A skating or shooting motion that disagrees with the sim: the puck must leave the stick on the exact frame and spot the sim releases it, and a player must be where the sim says.
- Frame drops on a typical laptop at Medium, or a big jump in load time.
- Anything resembling an NHL or team logo, a real jersey design or a copied broadcast graphic. Uniforms stay generic, ad panels on the boards stay blank or plain color blocks with no text.
- New objects created per frame inside `useFrame` (project rule; `npm run lint` checks it).

## Constraints

- All rendering code lives in `src/render`. `src/render/coords.ts` stays the only sim-to-Three conversion.
- The renderer reads only `session.view` (the sim snapshot) as today. Animation that the sim does not describe (skating stride, crowd motion) is derived in the renderer from the snapshot and the frame clock, and never feeds back into the sim.
- Rendering code creates no new objects per frame inside `useFrame` (CLAUDE.md).
- Tuning values for rendering (crowd count, colors, light levels) live in `src/render` (a small `look.ts` or similar), not in `src/sim/config.ts`, because `config.ts` holds simulation tuning. This is a builder call and can be changed.
- Saved settings keep working: a player with `quality: 'low'` saved keeps Low.

## Approaches considered

1. **Upgrade the current scene with `three` built-ins (chosen by the owner).** A generated arena environment map for lighting and reflections, an instanced crowd animated on the GPU, faked ice reflections on Medium and true planar reflections on High, jointed players and shaped gear built from simple geometry, and `three`'s own post-processing passes for tone mapping and color. No new dependencies, nothing to license; every effect is hand-tuned and true reflections are High-only.
2. **Add `@react-three/drei` and `postprocessing`.** Faster to build with ready-made effects, but two new dependencies needing approval, a larger download, and most of the heavier effects would be High-only on the target laptops anyway.
3. **Bake lighting into image files at build time.** Cheapest to run and the most even light, but adds a bake step, more shipped files and rework whenever the arena changes.

## Design

### Quality tiers

| Tier | What it shows |
|------|---------------|
| Low | Today's look, kept as it is, so slow machines keep playing well: today's rink, fog, lights and renderer settings, no tone mapping, no composer, no environment map. Players and gear may use the new shapes only if that costs nothing measurable; otherwise Low keeps the boxes. (Designer's call: Low is its own scene path rather than a stripped Medium.) |
| Medium (default) | The full broadcast look: arena, stands and crowd, environment lighting, faked ice reflections, ice wear, jointed players, shaped gear, tone mapping and color finish. No real-time shadows; a cheap soft blob shadow under each player is fine. Pixel ratio capped at 1.25 (today 1.5) with 4x multisampling on the composer's render target, so edges stay clean. Target: 60 fps with a 1920x1080 window on built-in laptop graphics, including Retina screens at that cap. (Designer's call: if the cap must drop to 1.0 to hold 60 fps, that wins over sharpness.) |
| High | Medium plus real-time shadows (as today), true planar reflections in the ice, a denser crowd and up to 2x pixel ratio (as today). |

### Arena

- Boards: white, with the yellow kick plate along the bottom and a plain cap rail. Generic ad panels as blank or plain-colored blocks with no text or marks.
- Glass: clear panels with thin stanchions above the boards, taller behind the goals, with netting above the end glass.
- Stands: tiered rows of seats rising on all four sides, with aisles and a dark upper concourse, replacing the empty background and most of the fog.
- Roof: dark, with rows of bright light banks over the ice and a generic center scoreboard block with no branding.

### Lighting

- A procedural arena environment map: a small offscreen scene with bright light-bank rectangles over a dark bowl, turned into an environment map once at load with `PMREMGenerator`. Used for lighting and for reflections on ice, glass, helmets and gear.
- Direct lights kept simple: an overhead key light (shadow-casting on High, as today) plus the environment map. The hemisphere and fill lights may be retuned or removed.
- Renderer output: a filmic tone mapping (`ACESFilmicToneMapping` or `AgXToneMapping`, builder's call after comparing) and sRGB output.

### Ice

- White ice with lines and markings as today, given low roughness so the environment map shows soft light reflections.
- Ice wear: a generated scuff and skate-mark texture (drawn once into a canvas at load, fixed pattern so screenshots are stable), heaviest in the crease and slot.
- High only: a true planar reflection (`Reflector` from `three/examples/jsm/objects/Reflector.js`) under a mostly opaque ice surface, so players and boards reflect faintly.

### Crowd

- One `InstancedMesh` of a simple low-poly seated figure (torso and head merged), placed in the stand rows with small random offsets.
- Varied clothing colors from a generic palette with no team colors dominating.
- Slight idle motion done in the vertex shader from one time uniform (via `onBeforeCompile`), so the CPU does nothing per spectator per frame.
- Counts are tuning values; starting points: about 3,000 on Medium, about 8,000 on High, none on Low.

### Players

- Shooter and skaters become jointed figures built from capsules, spheres and lathe shapes: helmet, torso with jersey, hockey pants, legs with skates, arms with gloves, stick.
- Jersey colors stay generic and as today (attacking team red, defenders near-white #e9edf2, as today, on every tier); no numbers, names or logos.
- Skating stride: legs and arms swing on a cycle whose phase advances by distance travelled, taken from the change in the player's snapshot position between frames (not from the wall clock), so the stride freezes when the sim or replay is paused and slows with slow motion. A position jump larger than a set threshold (scenario load, replay seek or restart) counts as zero distance. Standing players stand still. (Designer's call.)
- Shooting motion: driven by the shooter's existing snapshot fields (phase, progress, handedness, shot type), keeping today's rule that the stick blade and puck meet at the sim's release point on the release frame.
- Body sizes stay the same as today's boxes so screens, lanes and sightlines don't change.

### Goalie gear

- Each goalie part (`padL`, `padR`, `torso`, `head`, `glove`, `blocker`, `blade`, `paddle`) is drawn as a shaped piece of equipment fitted inside that part's box from the snapshot (center and half extents). The shape never extends past the box and fills at least 90% of the box's size on each axis, so what you see block a shot is what the sim uses. Each shape is built once for a unit box and scaled per frame to the part's half extents, as today (non-uniform scaling is fine). (Designer's call on the 90% figure.)
- Head and torso stay hidden in first person, as today.
- Pads with knee rolls and vertical ridges, a catching glove with a pocket and cuff, a blocker with a raised face, a stick with paddle and blade, a mask with a cage in replay cameras. White and light grey with one generic accent color.

### Color finish

- `EffectComposer` from `three/examples/jsm/postprocessing` with a render pass, a light color grade (slightly cool whites, gentle contrast) and the output pass that applies tone mapping and sRGB. A faint vignette is optional.
- Medium and High only. Low renders straight to the screen as today.

## Testing and checks

- The simulation is untouched, so all existing sim, UI and e2e tests must pass unchanged: `npm run build && npm test && npm run lint && npm run e2e`.
- `npm run lint` must stay clean, including the per-frame allocation check over `src/render`.
- Playwright screenshots of the first-person view, a replay camera and the Real Games scorebug at Low, Medium and High, saved under `test-results/screens/` for the owner to compare. No pixel-diff assertions.
- A unit test that each goalie gear shape stays inside its unit box and fills at least 90% of it on each axis (bounding box of the generated geometry; the geometry builders are kept free of browser APIs so the test runs in Node).
- Existing e2e tests do not read canvas pixels (checked), so a changed render path does not affect them.
- Performance: the owner checks Medium on a typical laptop. The builder may add a frame-rate readout that only appears with a URL flag such as `?fps`, if it is small; otherwise this is a manual check.
- The main entry chunk should not grow by more than about 40 KB. Code-splitting is allowed and expected: the Medium/High extras (arena, crowd, environment map, composer, `Reflector`) can load as a lazy chunk when Medium or High is active, while Low uses what is already in the entry. If the budget and a feature conflict, the feature moves into the lazy chunk; the budget is on the entry only. (Designer's call.)

## Left to the builder

- Exact geometry, segment counts, palette values, light levels and crowd counts, tuned against the screenshots and the frame-rate target.
- Which tone mapping looks closer to broadcast.
- How the render code is split into files inside `src/render`.
- Whether Low keeps boxes or uses the new shapes (only if free).

## Later pieces (not this one)

- Lifelike human models from outside files (option B, owner said "later").
- Sound: crowd noise, spatial audio, callouts.
- Mask cage, peripheral vision, focus blur, head tracking.
- A menu to pick rink, lighting, crowd and ice-wear looks.
