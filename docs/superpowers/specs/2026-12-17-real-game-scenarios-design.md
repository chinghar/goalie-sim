# Milestone 5: Real Game Scenarios — Design

Status: approved by the owner (2026-12-17).

## Intent

Let the player stand in for a real NHL goalie during short stretches of real games: real score, period, clock, strength, shooters and shot locations, with a clear objective. Milestone 5 extends the Daily Shootout idea (real data, honest about what is real) from shootouts to regular play.

## Owner's decisions

- Milestone 5 is approved (2026-12-17).
- Client-only, like Milestone 4: no backend, database or login. A local script fetches and processes games; processed JSON is committed; the browser never calls the NHL endpoint. "Last night in the NHL" is only as fresh as the last script run plus a redeploy.
- Approach A, chain shots: a segment is a list of single-shot sim runs. Score, clock and strength carry between shots in a segment layer above the sim. **No Simulation Spec change.** The goalie resets between shots.

## Approaches considered

- **A. Chain single-shot runs (chosen).** Reuses `createSim` per shot, as the Daily Shootout already does in `src/ui/session.ts`. Determinism holds per shot (segment seed → per-shot seed). Honest: the data has no motion between shots.
- **B. One continuous run per segment (rejected).** Multiple shots per `Play`, live puck for 15-60 s. Needs a Simulation Spec change and a rewrite of `play.ts`/`sim.ts`, and most motion between shots would be invented.

## Goals

- Segments of 15-60 s of game clock with the real score, period, clock and strength, played as the defending goalie.
- Objectives: survive (no goals), allow at most one goal, or beat the real result (fewer goals than the real goalie allowed).
- Briefing before each segment and a scorebug during it.
- Filters (team, season, goalie, situation, difficulty), collections, latest games, Goalie Gauntlet, replay and live modes, an accuracy label, difficulty-weighted scoring, a comparison with the real play and the official highlight link, and drama ranking.

## Non-goals

- Server features: leaderboards, crowd ratings, server-side checks.
- Continuous play between shots, pass-by-pass recreation and real line changes (play-by-play has no passes and no on-ice rosters).
- Video embedding or copied broadcast assets. Highlights are links to nhl.com only.
- Milestone 6 items.

## Anti-goals

- A segment pool where every shot scores, so the player learns that every shot is a goal.
- Labels that overstate accuracy. Nothing is labeled "Tracked" unless real tracking data is used.
- Logos, real jerseys or team colors. Teams appear as text abbreviations, as in Milestone 4.
- Any claim that this improves real goaltending.

## Constraints

- The rules in `CLAUDE.md` apply: `src/sim` stays pure and deterministic, all tuning values live in `src/sim/config.ts`, no allocations per frame, ask before adding a dependency.
- Data facts, checked 2026-12-17 against the cached `api-web.nhle.com/v1/gamecenter/{id}/play-by-play`:
  - Each `goal`, `shot-on-goal` and `missed-shot` event carries `xCoord`/`yCoord`, `shotType`, the shooter id, `goalieInNetId`, `situationCode`, `timeInPeriod`, `homeTeamDefendingSide`, `reason` (misses), and the score (goals).
  - `blocked-shot`, `faceoff`, `hit`, `takeaway`, `giveaway`, `stoppage` and `penalty` events have times and locations.
  - Goals carry `highlightClipSharingUrl` (nhl.com).
  - Goals carry `pptReplayUrl` (tracking), but `wsr.nhle.com` returned **403** again on 2026-12-17. No tracking is available, so no scenario is "Tracked" today.
  - Passes, zone entries and on-ice rosters are absent.

## Design

### 1. Data pipeline: `scripts/games.mjs` (local only)

- Commands:
  - `fetch --season 20232024 [--playoffs]` fetches a season.
  - `fetch --date YYYY-MM-DD` fetches the games of one date, for "Last night".
  - `review` lists problems.
  - `reprocess` re-applies `data/game-overrides.json`.
- Shares the cache, rate limit and player-handedness lookup with `scripts/shootouts.mjs`. Move those helpers to `scripts/nhl.mjs`; `shootouts.mjs` keeps its behavior.
- For each game and each goalie, the script processes:
  - **Faced shots:** the opponent's `shot-on-goal`, `goal` and `missed-shot` events while that goalie is in net. Each keeps period, clock, strength, score before the shot, location rotated onto the net at x = +89 (as in `shootouts.mjs`), shot type, result, miss reason, shooter (name, number, hand), `xg` (below), the context tag (below) and the highlight URL.
  - **Blocked shots** are kept as segment events, shown but not faced.
  - **Segments:** clusters of the opponent's faced shots where neighbors are at most 30 s apart. Each runs from 5 s before the first shot to the last shot, padded to at least 15 s and split if longer than 60 s.
  - **Context tag per shot, from neighboring events:**
    - `rebound`: the same team shot at most 3 s earlier.
    - `rush`: the possession began in the neutral or defensive zone at most 6 s earlier.
    - `faceoff`: an offensive-zone faceoff at most 5 s earlier.
    - `cycle` otherwise.
  - **`xg`:** computed in the browser, not in the script (changed while planning). `realXg` in `src/realgames` reuses the sim's `expectedGoal` and adds bumps for rebound and rush shots from `config.ts`, so all tuning values stay in `config.ts`. The index carries each segment's shot spots, types, tags and results, so difficulty, "famous saves" and segment drama are computed when the data loads. Game drama (which needs no `xg`) stays in the script and drives the selection.
  - **Drama:**
    - Per game: lead changes, ties, goals in the last 5 minutes, overtime, playoff Game 7.
    - Per segment: score margin, time left, strength, sum of `xg`.
- Output in `src/realgames/data/`:
  - `index.json`: game and segment metadata for browsing, small and loaded at startup.
  - One JSON file per game with its shots, loaded with dynamic `import()` so the main bundle does not grow and a segment loads only its own game.
  - `latest.json` names the newest fetched date.
- **Scope of the data (owner's decision, 2026-12-17): a curated set**, about 3-5 MB in total:
  - Every 2024 playoff game.
  - The top 32 games (cut from ~200 by the owner) of the 2023-24 regular season by game drama.
  - The games each `fetch --date` run adds.
  - The selection step lives in the script. The regular-season fetch still has to read every game's play-by-play to rank drama, using the cache.
  - Playoff series and game numbers come from `/gamecenter/{id}/landing` or the playoff bracket endpoint, so Game 7s can be identified.

### 2. Shot to scenario: `src/realgames/` (no browser APIs, like `src/shootout`)

`shotScenario(shot, segmentSeed, k, goalieHeight)` returns a `Scenario` with a generated `Play`, following `attemptScenario` in `src/shootout/daily.ts`:

- The real release spot, shot type and result are kept. Real misses aim at the real miss point (reuse `missTarget`, moved into a shared helper).
- The approach is generated from a template chosen by the context tag:
  - `rush`: carry in from the blue line.
  - `cycle`: walk out from the half-wall or a point shot.
  - `faceoff`: a quick shot from the slot or point.
  - `rebound`: a short play that starts near the crease.
- A point shot (x < 60 in sim feet) gets `traffic: 'screen'` or `'tip'` from the seed at a rate set in `config.ts`. This is labeled as reconstructed.
- Per-shot seed: `hash('real#' + segmentId + '#' + k)`.
- Faced real goals are **not** forced to score. The player's save counts.

### 3. Segment runner

- A segment is an ordered list of shot turns plus display events: blocked shots, and "faceoff" / "zone entry" cut-ins taken from real events.
- The UI chains `startShot` calls, as the shootout does. Between shots, the scorebug clock jumps to the next event's real time.
- **Replay mode (default):** the real sequence plays out whatever the player does. Each shot is judged on its own. The scorebug shows the score with the player's results applied.
- **Live mode:** identical until the first outcome that differs from the real one. After that the remaining time is filled with shots from a seeded generator, labeled "Simulated". The generator draws spots from this team's real shot locations in that game and draws types from the real mix. Same seed and inputs give the same result. The rest of live mode is the builder's call, after the builder check:
  - Outcomes are compared as goal against no goal. A real miss and the player's save both count as no goal.
  - Generated shots come at this team's real shot rate in that game (shots per minute at this strength), up to the segment's real end time.
  - A goal ends the segment, as a goal stops play in a real game.
- **Objectives:**
  - Survive: 0 goals.
  - Allow at most one goal.
  - Beat the real result: fewer goals than the real goalie allowed in the segment.
  - The player picks the objective in the briefing. The default is always "survive", so the default never hints at whether the real segment had a goal. "Beat the real result" is shown without the real goal count. (Builder's call, after the builder check.)
- **Retries (builder's call):** unlimited, unlike the once-a-day shootout, since there is no leaderboard. The first try and the best try are stored. Real results and highlight links appear only on the result screen.
- **Scoring:** the sum of `xg` of shots saved, minus a penalty per goal (in `config.ts`). It is shown next to the real goalie's figure for the same shots.
- **Accuracy label** on every scenario and shot:
  - Reconstructed: real spot, type and result, with a generated approach.
  - Simulated: generated shots in live mode.
  - Tracked: exists as a label but is unused while tracking returns 403.
- **Results:** input logs, results and the device are stored in localStorage, like Milestone 4. A segment can be re-checked from its logs, like `verifyShootout`.

### 4. UI

- A new "Real Games" entry in the menu.
- A browse screen with:
  - Tabs: Latest games, Collections, Goalie Gauntlet, All.
  - Filters: team, season, goalie, situation (even strength, power play, penalty kill, overtime, empty net excluded), difficulty (`xg` terciles).
  - Lists sorted by drama by default.
- **Latest games:** the newest date in the data. It is titled "Last night in the NHL" only when that date is yesterday (UTC); otherwise "Latest games: Dec 15".
- **Collections:**
  - Overtime winners.
  - Game 7s.
  - Penalty kills.
  - Famous saves: the highest-`xg` saves in the data. This is a stated rule, not an editorial pick.
- **Goalie Gauntlet:** every faced shot of one goalie in one game, in order, as one long replay-mode run with a running save percentage.
- **Briefing:** teams (text), the goalie you replace, period, clock, score, strength, objective, accuracy label and difficulty. It never reveals the real outcome.
- **Scorebug:** generic style; abbreviations, score, period, clock, strength.
- **Result screen:**
  - A per-shot table, yours against the real one, with `xg`.
  - Objective met or missed.
  - The score.
  - A "Watch the real goal on NHL.com" link per real goal (opens a new tab). Real saves and misses have no clip, which is said plainly.
- **Mixing:** segment lists and collections never filter to goals only. Every collection except overtime winners keeps the real mix of outcomes, and overtime winner segments include the shots before the goal.

## Left to the builder

- `xg` coefficients and the drama weights, kept simple and documented in the script.
- Exact play templates per context tag, reusing `PLAY_PRESETS` where they fit.
- Screen layouts within the existing CSS modules and components (`Segmented`, `Panels`, `Hud`).
- Test coverage:
  - Sim-level determinism of the segment runner and live-mode generator in `tests/sim`.
  - Pipeline unit tests on cached fixtures.
  - One e2e smoke test through browse, briefing, a shot and the result screen.
- Updates to `docs/FEATURES.md` checkboxes and `CLAUDE.md` (current milestone) when done.
