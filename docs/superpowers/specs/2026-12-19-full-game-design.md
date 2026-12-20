# Full-Game Mode — Design

**Status:** approved by the owner 2026-12-19 ("Approve design").
**Milestone:** 6, part 11. FEATURES item "Accounts, cloud saves, full-game mode": only full-game mode; accounts and cloud saves need a server and stay out.

## Intent

Play a whole made-up game in net, start to finish, where every goal against can cost the game. The existing modes are runs of single shots with a score; a game adds stakes (a score, a clock, periods, a result) and a longer arc. Client-only, like everything since Milestone 4.

## Owner's decisions (2026-12-19)

- **Made-up games**, not real NHL games stitched together: playable anytime.
- **Win or lose**: your team scores too; the game ends in a win or a loss.
- **Full length, saved**: about 30 shots; the game is saved after every shot and "Continue game" resumes it.
- **Planned at the start**: one seed fixes the whole game when it starts.

## Approaches considered

1. **Whole game planned at the start (chosen).** A seed fixes every shot's clock time, kind and power-play spell, and your team's goals. Each shot plays as a normal shot. Saving is the seed plus results so far. Trade-off: the game does not react to the score.
2. Next shot decided after each result. Reacts to the score (a trailing team pushes, pulled goalie) but is harder to make right, test and save.
3. Built on Real Game Scenarios. Reuses the most, but that code is shaped around real data, accuracy labels and objectives, and changes risk breaking real games.

## What the player sees

- **Main menu:** a "Full game" button. With a game in progress it reads "Continue game (2–1, 2nd)", with "New game" beside it; starting a new game over a saved one asks first ("Abandon the game in progress? It counts as a loss." — Yes / No). Under the buttons, one line: "Games: 3–2" (wins–losses), once any game is finished.
- **During a game:** the normal play screen, plus a scoreboard in the top-left corner of the HUD:
  ```
  HOME 2 – 1 AWAY · 2nd · 8:41  PK
  ```
  HOME is the player's team. The clock shows the next shot's game time counting down, as in a real broadcast. "PK" shows while the opponent has a power play. Generic names only (HOME, AWAY): no team names or logos.
- **Between shots:** the result panel as usual; its Next button reads "Next shot". When one of your team's goals falls between this shot and the next, the result panel says so ("HOME scores — 2–1, 2nd 12:05") before Next.
- **End of each period:** an intermission card: "End of 1st · HOME 1 – 0 AWAY · Shots 11 · Saves 11 · 1.000" (save % shown as .xxx, 1.000 when perfect), with "Start 2nd period".
- **Tie after three periods:** "Shootout". 3 rounds, then sudden death. Each round: the opponent's attempt is a shot you face (the existing `shootout` play preset); your team's attempt is simulated and shown as one line ("HOME shooter scores" / "HOME shooter is stopped"). Order: AWAY shoots first each round. It ends as soon as the result cannot change (as in the NHL).
- **Final screen:** "WIN" or "LOSS", final score (a shootout win shows "3–2 SO"), shots, saves, save %, and "Watch best save" (the replay of the fastest shot you saved; hidden if you saved none). Buttons: "New game", "Main menu".
- **Leaving:** Esc → pause menu as now; "Main menu" leaves the game saved. A shot not finished when you leave is not counted and is faced again on Continue (same seed, same shot).

## The plan for a game (made at the start)

A pure module (no browser APIs, like `src/shootout`), e.g. `src/fullgame/`, with `planGame(seed, settings)` → a list of events in clock order. It uses `src/sim/rng.ts` (no `Math.random`) so the same seed always gives the same game. Tuning values go in `src/sim/config.ts` under `fullGame`.

- **Shots against:** 28–34 per game (uniform), split across three 20:00 periods (each period gets a third, ±2), at random clock times within the period, at least 20 s apart.
- **Opponent power plays:** 3 per game, each 2:00 at a random time; shots inside one use the `powerPlay` play preset or `screen`/`tip` traffic; each power play holds at least 2 shots.
- **Kinds of even-strength shots:** a weighted mix of the existing presets and plays — `point`, `slot`, `oneTimer`, `breakaway` (rare), `twoOnOne`, `crossIce`, `wraparound`, `scramble` (for rebound-like chaos) — with random traffic. Weights in config; the builder sets them so a game feels varied (no more than 3 of one kind in a row).
- **Your team's goals:** a Poisson count with mean 3.0 (cap 7), at uniform random clock times in the three periods. Not affected by your results.
- **Settings:** Level and Difficulty are read when the game starts and stored with it; changing them mid-game does not change it. Goalie height stays the player's own.
- **Shootout:** if needed, its shots are planned from the same seed too (attempts drawn on demand from a seeded stream keyed by round). Your team's scoring chance per attempt: 0.32 (config).
- **Seeds:** each shot's sim seed comes from the game seed and the shot index, so a shot faced again after leaving is identical.

## Saving

localStorage key `goalie-sim-game` (separate from the Zustand store, like `realgameRecords`), validated on load (anything malformed is dropped, as elsewhere):

- `current`: `{ version: 1, seed, level, difficulty, outcomes: Outcome[], shootout: { mine: Outcome[], theirs: boolean[] } | null, best: Replay | null }` — `outcomes` are your results so far, in order. Everything else (score, clock, period) is recomputed from the plan and `outcomes`.
- `record`: `{ wins, losses }`. Abandoning a game counts as a loss.

Each live shot also goes into the shot history as now, labelled "Full game", so it shows in Stats.

## Scoring rules

- A goal against counts when the shot's outcome is `goal`. Post, crossbar, miss and save are not goals.
- Final: more goals wins. A tie goes to the shootout. There is no overtime period (the owner chose a shootout).
- Save % = saves / shots on goal, where shots on goal = saves + goals (misses, posts and crossbars do not count), shown as .xxx.

## Constraints

- Client-only. No new dependency. `src/sim` untouched except new config values; the plan module has no browser APIs.
- Deterministic: same seed + settings give the same game; a test checks it.
- No logos or real team names. No claim that the mode improves real goaltending.
- Entry download (`dist/assets/index-*.js`) stays under 1,353,000 B (raised from 1,352,000 by the owner on 2026-12-19, "Raise to 1,353,000"; measured 1,352,366 B). The game screen parts (intermission, final screen, game logic) load as a lazy chunk; only the menu button and the scoreboard hook may sit in the entry. If it still does not fit, stop and ask the owner (do not raise the limit alone).

## Goals / non-goals / anti-goals

- **Goals:** a full game with a clock, periods, power plays, score, shootout and a result; saved after every shot; deterministic.
- **Non-goals:** score effects (trailing team pushing, pulled goalie), overtime period, penalties on your team, your team's shots shown on screen, choosing teams, online play, accounts.
- **Anti-goals:** a game that loses progress when you leave; a game that changes when you change settings mid-game; a scoreboard that looks like a real broadcaster's.

## Left to the builder

- Exact shot-kind weights, power-play shot mix and how the clock time per shot is spread, within the numbers above.
- Where in the code the game run lives (a new `src/ui/fullgame.ts` next to `shootout.ts` / `realgames.ts` is the obvious place), and how `nextShot` routes to it.
- Exact copy of buttons and cards, within the wording above.

## Calls made after the builder check (mine, for the owner to check)

1. **Menu and size budget:** the save also holds a small summary, `{ home, away, period }`, rewritten after every shot. The menu's "Continue game (2–1, 2nd)" reads only that, so the plan code stays in the lazy chunk. During a game the chunk is already loaded, so the scoreboard renders from it.
2. **Your team's goals vs shot times:** every team goal counts in the score at its clock time. It is shown at the next stop after that time: the result panel of the shot before it, or the intermission card when it falls after the period's last shot. Team goals are never placed before the game's first shot, so the game opens on a shot. Goals after the last shot of the 3rd show on the final screen and count before the tie check.
3. **Shootout and the totals:** as in the NHL, shootout attempts do not count in shots, saves, save % or "Watch best save". They still go into shot history (every live shot does), labelled "Full game".
4. **Tuning changes:** the save carries `planVersion` (bumped whenever `config.fullGame` changes a plan). A saved game whose version does not match is dropped with a one-line notice on the menu ("Your saved game was from an older version and was removed"). It is not counted as a loss.
5. **Shot kinds in code:** `point`, `slot`, `oneTimer` and `breakaway` are `scenario.preset`. The plays (`twoOnOne`, `crossIce`, `wraparound`, `scramble`, `powerPlay`, `shootout`) go in `scenario.play` with preset `slot` (the play replaces the shooter). Level already scales both paths in `resolveShot`, so nothing extra is needed.
6. **End of a game:** when the result is known, one write clears `current` and adds the win or loss to `record`. The final screen and "Watch best save" (replay kept in memory) do not survive a reload; the record does.
