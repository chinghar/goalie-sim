# Real Game Scenarios (Milestone 5) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Play short stretches of real NHL games as the defending goalie: real score, clock, strength, shooters and shot spots, with objectives, replay and live modes, collections, Goalie Gauntlet and a comparison with the real play.

**Architecture:** A local script (`scripts/games.mjs`) turns NHL play-by-play into a curated set of committed JSON files: one small index and one file per game. `src/realgames/` (no browser APIs, like `src/shootout/`) turns real shots into single-shot `Scenario`s and holds the segment rules. The UI chains `session.startShot` calls the way the Daily Shootout does. There is no Simulation Spec change.

**Tech Stack:** TypeScript, React 19, Zustand, Vitest, Playwright, Node 26 for the script. No new dependencies.

**Spec:** `docs/superpowers/specs/2026-12-17-real-game-scenarios-design.md`

## Global Constraints

- Client-only: no backend, database or login. The browser never calls the NHL endpoint.
- No Simulation Spec change: one sim run is one shot. `src/sim` gets no new behavior. The only `src/sim/config.ts` change is a new `realGames` section of tuning values.
- `src/sim` stays pure. `src/realgames/` uses no browser APIs and takes its randomness from `src/sim/rng.ts` and its math from `src/sim/math.ts`.
- All tuning values live in `src/sim/config.ts`.
- Rendering creates no new objects per frame in `useFrame`.
- No logos, team colors or real jerseys: teams appear as text abbreviations. Highlights are links to nhl.com only, never embedded.
- Never claim that the site improves real goaltending. Footer copy: "Real NHL play-by-play: shooter, spot, shot type, result, score, clock and strength. Skating paths are simulated: real tracking isn't available. This is a game, not training advice."
- Accuracy labels, verbatim:
  - `Reconstructed` for real shots.
  - `Simulated` for live-mode generated shots.
  - `Tracked` exists as a type value but nothing is assigned it.
- Data scope (owner's decision):
  - Every 2024 playoff game.
  - The top 200 games of the 2023-24 regular season by game drama.
  - The games each `fetch --date` run adds.
  - The target is 3-5 MB in total.
- Objective default is always `survive`. Retries are unlimited. The first and best runs are stored, and an abandoned run is discarded (no penalty).
- Do not push. Commit only when the owner asks; the "Commit" steps below are local commits to make once the owner has said to commit.

## Review Focus

1. **Shots with missing data.** These are a shot with no `xCoord`/`yCoord`, no `shotType`, or no shooter, and a shot at an empty net (the defending goalie pulled).
   - Expected: shots with no location or no shooter are dropped and listed by `review`; an unknown type falls back to `wrist`; empty-net shots are never faced.
   - Tested in Task 2.
2. **A goalie change mid-game.**
   - Expected: each goalie's faced shots and segments are separate, and the Gauntlet for each goalie holds only the shots they faced.
   - Tested in Task 2.
3. **Clock in overtime.** Regular-season overtime is 5 min; playoff overtime is 20 min. Expected: the scorebug shows the right time remaining and `OT`/`2OT`. Tested in Task 5 (`periodLabel`, `clockLeft`).
4. **Browser storage blocked or corrupt.** Expected: the screen still works and runs last for this visit only. Tested in Task 6.
5. **Leaving or reloading mid-shot.** Expected: the run is discarded, the briefing shows again, and nothing crashes. Tested in Task 6 (unit) and Task 7 (e2e).

---

## File map

- Create `scripts/nhl.mjs`: shared cache, rate limit, `get`, `player`, `args`, `writeJSON`. Used by `shootouts.mjs` and `games.mjs`.
- Modify `scripts/shootouts.mjs`: import from `nhl.mjs`, with no change in behavior.
- Create `scripts/games.mjs`: fetch, process, select, review, reprocess. Its pure functions are exported for tests.
- Create `data/game-overrides.json`: `{}`.
- Create `src/realgames/data/index.json`, `src/realgames/data/games/<id>.json` and `src/realgames/data/latest.json`. These are generated.
- Create `src/realgames/types.ts`: the data types.
- Create `src/realgames/scenario.ts`: `shotScenario`, `realXg`, `shotSeed`.
- Create `src/realgames/segment.ts`: the runner rules, live generator, objectives, scoring and `verifySegment`.
- Create `src/realgames/browse.ts`: filters, collections, latest title, Gauntlet, clock labels.
- Modify `src/shootout/daily.ts`: export `missTarget` and `unit` (no behavior change).
- Modify `src/sim/config.ts`: add `realGames`.
- Create `src/ui/realgames.ts`: data loading, localStorage runs, `faceRealShot`.
- Create `src/ui/RealGamesScreen.tsx`: browse, briefing and result.
- Modify:
  - `src/ui/store.ts`: screen `'realgames'`, `realGame` state.
  - `src/ui/actions.ts`: `nextShot`, `toMenu`.
  - `src/ui/Menu.tsx`: the entry.
  - `src/ui/Hud.tsx`: the scorebug.
  - `src/ui/ResultPanel.tsx`: the button label.
  - `src/ui/App.tsx`: the route.
  - `src/ui/app.module.css`: scorebug style.
- Tests:
  - `tests/ui/games.test.ts` for the script.
  - `tests/sim/realgames.test.ts`.
  - `tests/ui/realgames.test.ts`.
  - `tests/e2e/realgames.spec.ts`.
  - The fixture `tests/fixtures/pbp-small.json`.
- Docs:
  - `docs/FEATURES.md`.
  - `docs/ARCHITECTURE.md`.
  - `CLAUDE.md` (current milestone and the commands line).

---

### Task 1: Shared NHL script helpers

**Files:**
- Create: `scripts/nhl.mjs`
- Modify: `scripts/shootouts.mjs:13-50`

**Interfaces:**
- Produces from `scripts/nhl.mjs`:
  - `ROOT: string`.
  - `args: Record<string,string>`, parsed from `process.argv` from index 3.
  - `get(path: string): Promise<any>`: cached in `.cache/nhl/`, with a 700 ms delay between uncached requests and the same `User-Agent`.
  - `player(id: number): Promise<{id,name,number,hand}>`.
  - `readJSON(file, fallback)`.
  - `writeJSON(dir, name, data)`.
  - `isMain(importMetaUrl: string): boolean`.

- [ ] **Step 1:** Capture the baseline: `node scripts/shootouts.mjs review > /private/tmp/so-before.txt` (it uses only the committed data and the cache).
- [ ] **Step 2:** Move `ROOT`, `CACHE`, `API`, `DELAY_MS`, `sleep`, `args`, `get`, `players`/`player`, `readJSON` and a `writeJSON(dir, name, data)` into `scripts/nhl.mjs`. Add `isMain(url)`, which returns `url === pathToFileURL(process.argv[1]).href`. Make `shootouts.mjs` import them and call `main()` only when `isMain(import.meta.url)`.
- [ ] **Step 3:** Run `node scripts/shootouts.mjs review > /private/tmp/so-after.txt && diff /private/tmp/so-before.txt /private/tmp/so-after.txt`. Expected: no output.
- [ ] **Step 4:** Run `npm run lint`. Expected: pass.
- [ ] **Step 5:** Commit: `refactor(scripts): share NHL fetch helpers`.

### Task 2: Game processing script

**Files:**
- Create: `scripts/games.mjs`, `src/realgames/types.ts`, `data/game-overrides.json`, `tests/fixtures/pbp-small.json`
- Test: `tests/ui/games.test.ts`

**Interfaces:**
- Consumes: Task 1 helpers.
- Produces: the JSON shapes in `src/realgames/types.ts` (written in this task, as types only):

```ts
export type Hand = 'L' | 'R' | null;
export interface RealPlayer { id: number; name: string; number: number | null; hand: Hand }
export type Tag = 'rush' | 'cycle' | 'faceoff' | 'rebound';
export type Situation = 'EV' | 'PP' | 'PK';         // from the defending goalie's side
export type Accuracy = 'Tracked' | 'Reconstructed' | 'Simulated';
export interface RealShot {
  t: number;            // seconds since game start (periods 1-3 are 1200 s; OT length from game type)
  period: number;
  shooter: RealPlayer;
  x: number; y: number; // feet, rotated so the defended net is at x = +89
  type: ShotType;       // mapped as SHOT in shootouts.mjs; unknown -> 'wrist'
  rawType: string | null;
  result: 'goal' | 'save' | 'miss';
  missReason: string | null;
  tag: Tag;
  strength: string;     // "4v5": defending skaters first
  situation: Situation;
  score: { us: number; them: number };  // before the shot
  clip: string | null;  // highlightClipSharingUrl (goals only)
}
export interface SegEvent { t: number; kind: 'blocked' | 'faceoff' | 'entry' }
export interface GoalieGame { goalie: RealPlayer; team: 'home' | 'away'; shots: RealShot[]; events: SegEvent[] }
export interface Segment { id: string; goalieId: number; start: number; end: number; first: number; last: number } // shot index range, inclusive
export interface GameFile {
  id: number; season: string; date: string; playoff: boolean; seriesGame: number | null; otLength: number; // 300 or 1200
  home: { abbrev: string; name: string }; away: { abbrev: string; name: string };
  goalies: GoalieGame[]; segments: Segment[];
}
export interface SegSummary { id: string; goalieId: number; start: number; period: number; situation: Situation; goals: number; otWinner: boolean;
  shots: [x: number, y: number, type: number, tag: number, result: number][] } // indices into SHOT_TYPES, TAGS, RESULTS
export interface IndexGame { id: number; season: string; date: string; playoff: boolean; game7: boolean; ot: boolean; drama: number;
  home: { abbrev: string; name: string }; away: { abbrev: string; name: string }; goalies: { id: number; name: string; team: 'home' | 'away'; shots: number }[];
  segments: SegSummary[] }
export const TAGS: readonly Tag[] = ['rush', 'cycle', 'faceoff', 'rebound'];
export const RESULTS = ['goal', 'save', 'miss'] as const;
```

- Pure exports from `scripts/games.mjs`:
  - `rotate(x, y, defendingSideSign)`.
  - `strengthOf(situationCode, defendingTeam)`, which returns `{ strength, situation, ourGoalie: boolean }`.
  - `processGame(pbp, landing|null, playerLookup)`, which returns `GameFile`.
  - `tagShot(plays, i, team)`.
  - `buildSegments(shots)`.
  - `gameDrama(pbp, seriesGame)`.
  - `summarize(game)`, which returns `IndexGame`.
  - `problems(game)`.

Processing rules (from the spec):

- **Faced shots:** the opponent's `goal`, `shot-on-goal` and `missed-shot` events while `goalieInNetId` is this goalie.
  - Skip a shot when the defending goalie is pulled (`ourGoalie === false`).
  - Skip a shot with no coordinates or no shooter, and list it in `problems`.
- **Rotation:** the defended net's side comes from `homeTeamDefendingSide` (`'right'` means +x for home), flipped for the away goalie. Multiply x and y by that sign.
- **`situationCode`** digits are: away goalie, away skaters, home skaters, home goalie.
- **Tags**, from the plays before the shot, in sort order:
  - `rebound`: a shot by the same team at most 3 s earlier.
  - `faceoff`: an offensive-zone faceoff at most 5 s earlier.
  - `rush`: an event in the shooting team's neutral or defensive zone at most 6 s earlier, with no stoppage between.
  - `cycle` otherwise.
- **Events:**
  - `blocked`: the opponent's `blocked-shot` events.
  - `faceoff`: faceoffs in the defending zone.
  - `entry`: the first opponent offensive-zone event after a neutral-zone event.
- **Segments:**
  - Cluster faced shots whose neighbors are at most 30 s apart.
  - `start = max(firstShot.t - 5, periodStart)` and `end = lastShot.t`.
  - Extend `end` to `start + 15` when the segment is shorter than 15 s.
  - Split a cluster so that no segment is longer than 60 s.
  - `id = ${gameId}-${goalieId}-${n}`.
- **Game drama:** `2 × leadChanges + ties + 2 × goalsInLast5Min + (ot ? 3 : 0) + (seriesGame === 7 ? 5 : 0)`.
- **Selection:**
  - Every playoff game, plus the top 32 regular-season games by drama (ties broken by game id; the owner cut this from 200), plus every `--date` game.
  - Each run merges with the existing index by id.
- **Commands:**
  - `fetch --season 20232024`: weekly schedule from `/schedule/{date}`, `gameType` 2.
  - `fetch --playoffs 20232024`: the same, with `gameType` 3, plus `/gamecenter/{id}/landing` for `seriesStatus.gameNumberOfSeries`.
  - `fetch --date YYYY-MM-DD`.
  - `review`.
  - `reprocess`.
  - Output files: `index.json` (an array of `IndexGame`, sorted by date), `games/<id>.json` and `latest.json` (`{ date }`, the newest `--date` run, or else the newest game date).

- [ ] **Step 1:** Build the fixture `tests/fixtures/pbp-small.json`: a hand-made play-by-play with 2 teams and 2 home goalies, where the starter is pulled for a backup at t = 1500. Events:
  - A rush shot.
  - A rebound 2 s later.
  - An offensive-zone faceoff, then a shot 3 s later.
  - A missed shot with `reason: 'wide-left'`.
  - A goal with a clip URL.
  - A shot at an empty home net (`situationCode` `1550`).
  - A shot with no `xCoord`.
  - A blocked shot.
  - Shots in period 2, where `homeTeamDefendingSide` flips.
- [ ] **Step 2:** Write the failing tests in `tests/ui/games.test.ts`:
  - `rotate puts the defended net at +89 in both periods`: a period-1 and a period-2 shot near the home net both give `x > 60`.
  - `strengthOf reads situation codes from the defender's side`: `('1451','home')` gives `{strength:'5v4', situation:'PP', ourGoalie:true}`; `('1451','away')` gives `'4v5'`/`'PK'`; `('1550','home')` gives `ourGoalie:false`.
  - `tags rebound, faceoff, rush and cycle`: the fixture's shots get tags `['rush','rebound','faceoff','cycle', …]` in order.
  - `skips empty-net and location-less shots and lists them in problems`.
  - `splits shots by goalie in net`: two `GoalieGame`s, and the backup's shots all have `t >= 1500`.
  - `segments are 15-60 s and never cross goalies`: every segment satisfies `end - start >= 15 && end - start <= 60`, and its shot range belongs to one goalie.
  - `gameDrama counts lead changes, late goals, OT and Game 7`: on a small synthetic goal list, the value matches the formula.
  - `summarize keeps the real mix of results`: the `SegSummary.shots` result indices match the `GameFile` shots.
- [ ] **Step 3:** Run `npx vitest run tests/ui/games.test.ts`. Expected: FAIL (module not found).
- [ ] **Step 4:** Implement `scripts/games.mjs` and `src/realgames/types.ts` as specified above. `main()` runs only when `isMain(import.meta.url)`.
- [ ] **Step 5:** Run `npx vitest run tests/ui/games.test.ts`. Expected: PASS.
- [ ] **Step 6:** Commit: `feat(m5): real game processing script`.

### Task 3: Fetch the curated data set

**Files:**
- Create (generated): `src/realgames/data/index.json`, `src/realgames/data/games/*.json`, `src/realgames/data/latest.json`

- [ ] **Step 1:** Run `node scripts/games.mjs fetch --season 20232024` in the background. It reads every regular-season game, keeps the top 200, and takes about 30–40 min when the cache is cold.
- [ ] **Step 2:** Run `node scripts/games.mjs fetch --playoffs 20232024`.
- [ ] **Step 3:** Run `node scripts/games.mjs review`. Expected: a list of games with flags. Exclude broken games in `data/game-overrides.json`, then run `reprocess`.
- [ ] **Step 4:** Run `du -sh src/realgames/data`. Expected: 3–5 MB. Run `node -e "const i=require('./src/realgames/data/index.json');console.log(i.length, i.filter(g=>g.game7).length, i.filter(g=>g.ot).length)"`. Expected: about 290 games, at least 1 Game 7 and some OT games. If the size is over 5 MB, lower the top-200 count in `games.mjs` and tell the owner.
- [ ] **Step 5:** Commit: `data(m5): curated 2023-24 games and 2024 playoffs`.

### Task 4: Real shot to scenario

**Files:**
- Create: `src/realgames/scenario.ts`
- Modify: `src/shootout/daily.ts` (export `missTarget`, `unit`), `src/sim/config.ts` (add `realGames`)
- Test: `tests/sim/realgames.test.ts`

**Interfaces:**
- Consumes: `RealShot` and `Tag` (Task 2); `missTarget`, `unit` and `hash` from `src/shootout/daily.ts`; `expectedGoal` from `src/sim/shot.ts`; `makeScenario`; `Play`.
- Produces:
  - `shotSeed(segmentId: string, k: number): number`, which is `hash(\`real#${segmentId}#${k}\`)`.
  - `shotScenario(shot: Pick<RealShot,'x'|'y'|'type'|'rawType'|'result'|'missReason'|'tag'|'shooter'>, seedKey: string, goalieHeightFt: number): Scenario`.
  - `realXg(shot: Pick<RealShot,'x'|'y'|'type'|'tag'>): number`.
  - `DEFAULT_CONFIG.realGames`:

```ts
realGames: {
  speedMph: { wrist: 72, snap: 78, slap: 90, backhand: 55 } as Record<ShotType, number>, // typical speed for xg
  reboundXg: 0.9, rushXg: 0.3,      // logit bumps added to expectedGoal for real shots
  pointX: 60,                        // sim ft: shots from x < pointX are point shots
  screenChance: 0.35, tipChance: 0.15, // traffic on point shots
  goalPenalty: 0.5,                  // score: minus this per goal allowed
  liveJitterFt: 3,                   // live-mode generated spot jitter
}
```

- [ ] **Step 1:** Write the failing tests:
  - `every tag gives a valid play`: for each tag and 3 spots (slot, point, sharp angle), `validatePlay(shotScenario(...).play)` returns no error string, and the play has exactly one shot event.
  - `release spot stays real`: run `createSim(scn, seed)` with no input until done. The shot's release position is within 2 ft of `(x, y)`.
  - `real misses aim at the real miss point`: a `wide-left` miss gives `target` equal to `missTarget('wide-left', sign)`.
  - `real goals are not forced`: `target` is `null` for a goal and for a save.
  - `point shots get seeded traffic`: over 200 seed keys at x = 40, between 30% and 70% get `screen` or `tip`; at x = 80, all get `none`.
  - `realXg falls with distance and rises for rebounds`.
  - `same seedKey, same scenario`: the two scenarios are deep-equal.
- [ ] **Step 2:** Run `npx vitest run tests/sim/realgames.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Implement `shotScenario`, following `attemptScenario` (`src/shootout/daily.ts:153`). It uses one attacking skater `S` with the real hand and a path that ends 1.7 ft behind the real spot. The templates by tag, with `u = unit(seedKey)`:
  - `rush`: from `(30, ±8)`, through the middle of the zone, to the spot by t = 2.2 s.
  - `cycle`: from the half-wall `(75, sign·22)` to the spot by t = 1.8 s. A point shot instead walks along the blue line from `(32, -sign·10)`.
  - `faceoff`: a short 0.8 s path to the spot.
  - `rebound`: starts 6 ft from the spot, t = 0.6 s. The shot is at path end + 0.05 s.

  Then:
  - Fakes: `u < 0.25` adds a fake with `chance` 1 for `rush` and `cycle`.
  - Dekes: `DEKE_TYPES` add a deke, as in `attemptScenario`.
  - Base: `makeScenario('slot','medium')`, `puckMotion: 'clean'`.
  - Traffic: from `unit(seedKey + '#traffic')` against `screenChance` and `tipChance` when `x < pointX`.
  - `realXg`: compute `expectedGoal` with `speedMph[type]`, `traffic: 'none'`, `puckMotion: 'clean'` and `oneTimer: false`, add the tag bump to the logit, and return the logistic using `dexp` from `src/sim/math.ts`.
- [ ] **Step 4:** Run `npx vitest run tests/sim/realgames.test.ts && npm run lint`. Expected: PASS.
- [ ] **Step 5:** Commit: `feat(m5): real shots as scenarios`.

### Task 5: Segment rules, live mode, objectives, scoring, browse model

**Files:**
- Create: `src/realgames/segment.ts`, `src/realgames/browse.ts`
- Test: `tests/sim/realgames.test.ts` (append)

**Interfaces:**
- Consumes: Tasks 2 and 4.
- Produces in `segment.ts`:

```ts
export type Mode = 'replay' | 'live';
export type Objective = 'survive' | 'maxOne' | 'beatReal';
export type Outcome = 'goal' | 'save' | 'miss';
export interface Turn { k: number; t: number; shot: RealShot; accuracy: Accuracy; seedKey: string }
/** The segment as played so far: the turns given the player's outcomes. `done` when no turn is left. */
export function turns(game: GameFile, seg: Segment, mode: Mode, mine: readonly Outcome[]): { list: Turn[]; done: boolean }
export function objectiveMet(obj: Objective, mine: readonly Outcome[], realGoals: number): boolean
export function runScore(list: readonly Turn[], mine: readonly Outcome[]): number   // Σ realXg of non-goals − goalPenalty × goals
export function realScore(list: readonly Turn[]): number                              // same, using real results
export function verifySegment(game: GameFile, seg: Segment, mode: Mode, logs: readonly (readonly InputFrame[])[], heightFt: number): Outcome[] | null
export const gauntlet: (game: GameFile, goalieId: number) => Segment  // id `${gameId}-${goalieId}-all`, all shots, replay only
```

- Rules for `turns`:
  - **Replay mode:** all real shots in the range, in order. `seedKey` is `${seg.id}#${k}`.
  - **Live mode:** identical until the first `k` where `(mine[k] === 'goal') !== (real[k].result === 'goal')`.
    - If that outcome is a goal, the list ends there (a goal ends the segment).
    - Otherwise, the rest is generated: interval `= gameLength / facedShots(goalie)` seconds, at `t = list[k].t + interval·j` while `t <= seg.end`.
    - Each generated shot copies a real shot of this goalie, picked with `pick(createRng(hash(seedKey)), shots)`, with x and y jittered by `±liveJitterFt` (x clamped to 40–86, y to ±20). The tag is `cycle`, `result: 'save'` is a placeholder never used as a target, and the accuracy is `'Simulated'`.
    - A live goal on a generated shot also ends the list.
- Produces in `browse.ts`:

```ts
export interface Filters { team: string | null; season: string | null; goalieId: number | null; situation: Situation | 'OT' | null; difficulty: 'easy' | 'medium' | 'hard' | null }
export function filterSegments(index: readonly IndexGame[], f: Filters): { game: IndexGame; seg: SegSummary }[]  // sorted by game drama, then segment xg sum, desc
export function difficultyOf(seg: SegSummary): 'easy' | 'medium' | 'hard'      // terciles of Σ realXg over the whole index (computed once, cached)
export type CollectionId = 'otWinners' | 'game7s' | 'penaltyKills' | 'famousSaves';
export function collection(index: readonly IndexGame[], id: CollectionId): { game: IndexGame; seg: SegSummary }[]
export function latestTitle(latestDate: string, nowMs: number): string   // "Last night in the NHL" if latestDate is yesterday UTC, else "Latest games: Dec 15"
export function periodLabel(period: number, playoff: boolean): string    // 1→"1st", 2→"2nd", 3→"3rd", 4→"OT", 5→"2OT" (playoff) / "SO" never appears
export function clockLeft(t: number, period: number, otLength: number): string // "mm:ss" time remaining in the period
```

- Collections:
  - `otWinners`: segments with `otWinner`.
  - `game7s`: every segment of `game7` games.
  - `penaltyKills`: `situation === 'PK'`.
  - `famousSaves`: the 50 segments that hold the highest-`realXg` real saves, ranked by that save's `realXg`.
  - No collection filters to goals only.

- [ ] **Step 1:** Write the failing tests:
  - `replay mode keeps every real shot whatever the player does`.
  - `live mode matches replay until the first different goal/no-goal`: a real miss followed by the player's save is not a difference.
  - `live mode: a goal the real goalie didn't allow ends the segment`.
  - `live mode: a save on a real goal fills the rest with Simulated shots up to seg.end`: every generated `t` is `<= seg.end`, and the run is deterministic across two calls.
  - `objectives`: `survive` with `['save','miss']` gives true; `maxOne` with `['goal','save']` gives true; `beatReal` with 1 goal against `realGoals` 1 gives false.
  - `runScore subtracts goalPenalty per goal`.
  - `verifySegment re-runs logs to the same outcomes`: record a run with a scripted input, as in `tests/sim/shootout.test.ts`, then verify it.
  - `gauntlet holds every shot of one goalie in order`.
  - `famousSaves are saves; no collection is goals-only`.
  - `latestTitle`: `('2026-12-16', Date.parse('2026-12-17T10:00Z'))` gives `'Last night in the NHL'`; `('2026-12-15', …)` gives `'Latest games: Dec 15'`.
  - `periodLabel/clockLeft in regular and playoff OT`: `clockLeft(3600+100, 4, 300)` gives `'03:20'`; `clockLeft(3600+100, 4, 1200)` gives `'18:20'`; `periodLabel(5, true)` gives `'2OT'`.
- [ ] **Step 2:** Run `npx vitest run tests/sim/realgames.test.ts`. Expected: the new tests FAIL.
- [ ] **Step 3:** Implement `segment.ts` and `browse.ts` with the signatures and rules above. For OT, the period starts at `3600 + (period-4)·otLength`.
- [ ] **Step 4:** Run `npx vitest run tests/sim && npm run lint`. Expected: PASS.
- [ ] **Step 5:** Commit: `feat(m5): segment rules, live mode, collections`.

### Task 6: UI state, storage and shot runner

**Files:**
- Create: `src/ui/realgames.ts`
- Modify: `src/ui/store.ts`, `src/ui/actions.ts:85-95` and `toMenu`, `src/ui/ResultPanel.tsx:61`
- Test: `tests/ui/realgames.test.ts`

**Interfaces:**
- Consumes: Task 5; the `session` API (`startShot`, `onLiveResult`, `lastReplay`).
- Produces:

```ts
// store.ts
screen: ... | 'realgames';
realGame: { segmentId: string; mode: Mode; k: number } | null;
// realgames.ts
export interface Run { mine: Outcome[]; logs: InputFrame[][]; done: boolean; device: string; heightFt: number }
export interface SegRecord { first: Run | null; best: Run | null; current: Run | null; started: number | null }
export function loadSeg(key: string): SegRecord          // key `${segmentId}|${mode}`; storage key 'goalie-sim-realgames'; corrupt/blocked -> empty record
export function saveSeg(key: string, r: SegRecord): void // never throws
export function settleAbandoned(r: SegRecord): SegRecord // started !== null -> current = null, started = null (run discarded)
export function finishRun(r: SegRecord, run: Run, score: (m: Outcome[]) => number): SegRecord // sets first if null; best if higher score; current = null
export function loadIndex(): Promise<{ index: IndexGame[]; latest: string }>  // dynamic import of index.json + latest.json
export function loadGame(id: number): Promise<GameFile>                    // import.meta.glob('../realgames/data/games/*.json') lazy map
export function faceRealShot(game: GameFile, seg: Segment, mode: Mode, k: number): void
```

`faceRealShot` mirrors `faceTurn` (`src/ui/shootout.ts`):
- It marks `started = k`.
- `onLiveResult` appends the outcome and the input log to `current`. When `turns(...).done`, it calls `finishRun`.
- It calls `session.startShot(shotScenario(turn.shot, turn.seedKey, heightFt), shotSeed(seg.id, k), null)` and sets `{ screen: 'play', realGame: { segmentId, mode, k } }`.

`nextShot` while `realGame` is set:
- If the run isn't done, it starts the next turn right away. The segment flows without a menu between shots.
- When the run is done, it returns to `screen: 'realgames'` with `realGame` kept, so the screen shows the result.
- `toMenu` clears `realGame`.

The `ResultPanel` button reads `Next shot (N)`, or `See result (N)` on the last turn.

- [ ] **Step 1:** Write the failing tests in `tests/ui/realgames.test.ts`, using a stub `localStorage` on `globalThis`:
  - `loadSeg survives corrupt and blocked storage`: with `'{bad'` stored, `loadSeg` returns an empty record. With a `setItem` that throws, `saveSeg` doesn't throw.
  - `abandoned run is discarded`: `settleAbandoned({started: 2, current: {...}})` gives `current === null` and `started === null`, and `first` and `best` are unchanged.
  - `finishRun keeps the first and the best`: 3 runs with scores 1, 3, 2 give `first` = run 1 and `best` = run 2.
- [ ] **Step 2:** Run `npx vitest run tests/ui/realgames.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Implement the store fields, `src/ui/realgames.ts`, the `actions.ts` routing and the `ResultPanel` label.
- [ ] **Step 4:** Run `npx vitest run tests/ui && npm run typecheck && npm run lint`. Expected: PASS.
- [ ] **Step 5:** Commit: `feat(m5): real game runs and storage`.

### Task 7: Screens, scorebug, menu entry, e2e

**Files:**
- Create: `src/ui/RealGamesScreen.tsx`, `tests/e2e/realgames.spec.ts`
- Modify: `src/ui/App.tsx:57`, `src/ui/Menu.tsx:25`, `src/ui/Hud.tsx:31`, `src/ui/app.module.css`

**Interfaces:**
- Consumes: Tasks 5 and 6. Use the existing `css.stats`, `css.table`, `css.cards`, `css.btnRow`, `css.small`, `css.smallOn`, `css.primary`, `css.secondary`, `css.note` and `Segmented`.

The screen has 3 views inside one component, chosen from local state and `realGame`:

1. **Browse** (`data-testid="realgames"`):
   - Tabs, using `Segmented`: `latestTitle(...)`, `Collections`, `Goalie Gauntlet`, `All`.
   - The filter row (team, season, goalie, situation `EV/PP/PK/OT`, difficulty), as `<select>`s with labels.
   - A list of up to 50 rows. Each row shows `AWY at HOM · date · 2nd 12:34 · 5v4 · Hard`, with no outcome shown, and opens the briefing.
   - Gauntlet tab: one row per goalie-game (`Name · AWY at HOM · 31 shots`).
2. **Briefing** (`data-testid="briefing"`):
   - The facts: teams, the goalie you replace, period and clock, score, strength, accuracy label, difficulty and shot count.
   - Objective `Segmented` (`Survive` / `Allow at most one` / `Beat the real result`), default `Survive`.
   - Mode `Segmented` (`Replay` / `Live`); Gauntlet is replay only.
   - The button `Start`.
   - The note: "The real play is fixed in Replay; in Live, the game goes its own way after your first different result."
3. **Result** (`data-testid="realgame-result"`):
   - `Objective met` / `Objective missed`.
   - Your score next to the real goalie's: `realScore`.
   - A per-shot table: `#`, time, shooter, type, xG (`%`), You, Real, Accuracy.
   - A `Watch the real goal on NHL.com` link with `target="_blank" rel="noopener noreferrer"` per real goal that has a `clip`. The other rows say `No clip (save/miss)`.
   - First and best runs.
   - Buttons `Try again` and `Back to list`.
   - The Global Constraints footer.

- **Scorebug in `Hud.tsx`.** When `realGame` is set, show a `span` with `data-testid="scorebug"` instead of the mode text. It reads `AWY 2 – 3 HOM · 2nd 12:34 · 4v5 · Reconstructed · Shot 2/5`, where the score is the real score before the shot with the player's results applied. Style it with `css.scorebug` (generic, monospace numerals).
- **Menu.** A button `Real games` after `Daily Shootout`, which sets `screen: 'realgames'`.
- **Loading.** While data loads, show `Loading real games…`. If it fails, show `Couldn't load the game data.` with a Menu button, as in `ShootoutScreen`.

- [ ] **Step 1:** Write `tests/e2e/realgames.spec.ts`, modeled on `tests/e2e/shootout.spec.ts`, at a 1440×900 viewport:
  1. Click `Real games`, expect `realgames` to be visible and take a screenshot.
  2. Open the `Collections` tab and choose `Penalty kills`. Click the first row, expect `briefing` and `Survive` to be selected, take a screenshot, then click `Start`.
  3. Loop up to 20 shots: expect `scorebug` to be visible (screenshot on the first shot), wait for `outcome` (20 s), then click `/Next shot|See result/`.
  4. Expect `realgame-result` to contain `Objective` and take a full-page screenshot. If a goal row exists, expect its link to have `href` starting `https://nhl.com/` and `target="_blank"`.
  5. **Mid-shot leave:** click `Try again` and `Start`. Once `scorebug` is visible, press `Escape` and click `Menu`, then open `Real games` again and the same row. Expect `briefing` with no error.
  6. Collect `pageerror` messages and expect `[]`.
- [ ] **Step 2:** Run `npm run e2e -- realgames`. Expected: FAIL.
- [ ] **Step 3:** Implement the screen, scorebug, menu entry and route.
- [ ] **Step 4:** Run `npm run e2e`. Expected: all specs PASS, including the existing smoke and shootout specs.
- [ ] **Step 5:** Look at `test-results/screens/realgames-*.png`. Check that the briefing shows no outcome, no team colors or logos appear, and the scorebug is readable over the scene.
- [ ] **Step 6:** Commit: `feat(m5): real games screen, briefing, scorebug`.

### Task 8: Docs and full check

**Files:**
- Modify: `docs/FEATURES.md:98-115`, `docs/ARCHITECTURE.md` (new "Real Game Scenarios" section after the shootout section), `CLAUDE.md` ("Current milestone", "Commands", "Layout")

- [ ] **Step 1: `docs/FEATURES.md`**
  - Mark the built items `[x]`.
  - Mark `Tracked` as `[~]`: the label exists, and the tracking endpoint returns 403.
  - Mark "Last night" as `[~]`: as fresh as the last `fetch --date` and deploy.
  - Mark comparison as `[x]`: goals link to nhl.com; saves and misses have no clip.
  - Add the decisions paragraph: client-only, chain shots, curated set, objective default, retries.
- [ ] **Step 2: `docs/ARCHITECTURE.md`**
  - Data flow: script, then JSON, then `src/realgames`, then the session.
  - The seed formula `hash('real#<segmentId>#<k>')`.
  - Live-mode rules.
  - The note that `realXg` is this simulator's estimate.
- [ ] **Step 3: `CLAUDE.md`**
  - "Milestone 5: Real Game Scenarios (approved 2026-12-17), client-only. Milestones 1-5 are built. Do not start Milestone 6 without the owner's approval."
  - Add `node scripts/games.mjs fetch|review|reprocess` to the commands.
  - Add `src/realgames/` to the layout.
- [ ] **Step 4:** Run `npm run build && npm test && npm run lint && npm run e2e`. Expected: all pass. Run `du -sh dist/assets` and check that the main entry chunk grew by less than 20 KB, because the game data is in lazy chunks.
- [ ] **Step 5:** Commit: `docs(m5): features, architecture, current milestone`.
