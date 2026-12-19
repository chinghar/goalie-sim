# Arena presets (Milestone 6 part 5): short design

Status: approved by the owner, 2026-12-18.

## Intent

Finish the Milestone 6 item "Rink, lighting, crowd, and ice wear options". The owner wants **variety**, so sessions don't all feel the same. The broadcast arena is built; there is no way to change it.

## Approaches

1. **Preset arenas, picked in Settings, plus a Rotate choice.** Picked by the owner.
2. Separate sliders for lighting, crowd size and ice wear: more control, little sense of a different place. It fits matching a real rink more than variety.
3. Presets that rotate with no setting: players can't keep a favourite.

## What gets built

- A new setting, **Arena**: Pro arena, Old barn, Practice rink, Night game, Rotate. Default: Pro arena, which is today's look, so nothing changes until a player picks.
- **Rotate** picks one of the four at random each time the game is opened. It is UI only, never the sim.
- The four presets:
  - **Pro arena:** today's values.
  - **Old barn:** warmer, dimmer light; wood-toned boards and kick plate; darker roof and walls; about half the seats filled; about twice the ice wear.
  - **Practice rink:** empty stands; bright, flat light; fresh ice with almost no wear; crowd noise off.
  - **Night game:** dark stands and roof; light concentrated on the ice; every seat filled; slightly stronger vignette.
- Each preset changes only colours, light levels, crowd fill, ice-wear amount and the colour grade. There is no new geometry, no logos and no team colours.
- Crowd noise follows the crowd: off in Practice rink, quieter in Old barn.
- It applies on Medium and High. Low has no arena and is unchanged; the Settings line says so.
- Changing the arena during play swaps it straight away.

## Constraints

- Generic looks only: no NHL or team logos, colours or real arena designs.
- The puck stays as easy to see as today. A unit test checks that each preset's ice stays at least as light and as clean as the Pro arena's, within a small margin.
- All values live in `src/render/look.ts` as `LOOK.arenas`, one entry per preset.
- Nothing reaches the sim; replays are unchanged.
- The entry download stays under 1,348,855 bytes.

## Not in this part

Outdoor rinks, ball and roller hockey, and youth or pro rink sizes are separate Milestone 6 items.

## Left to the builder

Exact colour and light values (the owner checks screenshots of all four), and how the preset reaches components that read `LOOK` at module load.
