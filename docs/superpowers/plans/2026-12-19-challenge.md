# Friend Challenges Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 10-shot challenges sent to friends by link, with a chain of up to 8 players compared shot by shot.

**Architecture:** Pure rules (`src/challenge/challenge.ts`: plan, JSON codec, scoring) with no browser API. A lazy UI runner (`src/ui/challenge.ts`) drives the shots through `session.startShot` like full-game mode, and lazy cards (`src/ui/ChallengeUI.tsx`) show the intro, the strip and the end table. The entry gets only the `#c=` hash check, the store field and the full-speed lock.

**Tech Stack:** React 19, Zustand, TypeScript, Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-19-challenge-design.md`

## Global Constraints

- Client-only. No new dependency.
- Deterministic: the same seed, level, difficulty and challenge version give the same 10 shots everywhere.
- `src/challenge/` has no browser API (no `btoa`, `location`, `localStorage`), no `Math.random`/`Date.now`/built-in trig; it is added to the purity dirs in `scripts/lint.mjs`. Tuning values are a `CHALLENGE` block in `src/sim/config.ts`.
- Entry (`dist/assets/index-*.js`) under 1,354,000 B (raised from 1,353,000 B by the owner). If it does not fit, stop and ask the owner; do not raise the limit.
- Link: `#c=` + base64url JSON `{ v: 1, seed, level, difficulty, rows: [{ name, r, ms }] }`. `r` is 10 letters: S save, G goal, M any other outcome (miss, post, crossbar). Up to 8 rows. Names 1–16 characters after trimming; empty becomes "Player". `ms` 0–5000.
- `ms` = average first reaction over S and G shots, no reaction counting 1000 ms; 0 when no shot was on net.
- Stopped = S + M out of 10. Rank: more stopped first, then lower `ms`; equal both = tie.
- Slow motion runs at 1 during a challenge's shots; the saved setting is unchanged. Input-lag calibration stays.
- History label: `Challenge`.
- Copy (verbatim): intro "<name> challenges you: 10 shots, <Level>, <Difficulty>. <name> stopped <n>." plus "Played at full speed."; full link "This challenge is full (8 players)."; note "Results are in the link and can be edited, so this is for fun with friends."; bad link "Couldn't open the challenge: <reason>."; HUD "Challenge · shot <i>/10".
- No team names, logos, or claims that it improves real goaltending.

## Review Focus

1. A hand-edited link (bad base64, bad JSON, wrong `v`, 9 rows, `r` of 9 letters or other letters, a 40-character name, `ms` 9999, a seed of 2^33) shows the notice and the normal menu, never a crash. Test: Task 1 `parseChallenge rejects bad links`; Task 2 `challenge: damaged link shows a notice`.
2. A change that alters an existing seed's shots without bumping `CHALLENGE_VERSION`. Test: Task 1 `seed 1 plan is pinned` (golden kinds and seeds).
3. Slow motion at 0.25 is ignored during a challenge and back after it. Test: Task 2 `challenge: runs at full speed`.
4. Leaving mid-challenge clears it: the next "Face a shot" is a normal shot with no challenge strip. Test: Task 2 `challenge: leaving ends it`.
5. Names with markup, emoji or extra spaces: trimmed, cut to 16 characters (by code point), shown as text. Test: Task 1 `cleanName`.

---

### Task 1: Challenge rules (pure)

**Files:**
- Modify: `src/sim/config.ts` (add `CHALLENGE` before `DEFAULT_CONFIG`), `scripts/lint.mjs` (add `'src/challenge'`)
- Create: `src/challenge/challenge.ts`
- Test: `tests/sim/challenge.test.ts`

**Interfaces:**
- Produces (all from `src/challenge/challenge.ts`):
  - `CHALLENGE_VERSION = 1`
  - `type Mark = 'S' | 'G' | 'M'`; `interface Row { name: string; r: string; ms: number }`; `interface Challenge { seed: number; level: Level; difficulty: Difficulty; rows: Row[] }`
  - `type ChallengeScenario = Omit<Scenario, 'goalieHeightFt'>`
  - `planChallenge(seed: number, level: Level, difficulty: Difficulty): { scenario: ChallengeScenario; seed: number }[]` (length 10)
  - `markOf(outcome: Outcome): Mark`
  - `avgMs(r: string, reactionMs: (number | null)[]): number`
  - `stopped(r: string): number`
  - `cleanName(s: string): string`
  - `challengeJson(c: Challenge): string`; `parseChallenge(json: string): Challenge | string` (string = reason)
  - `ranked(rows: Row[]): { row: Row; index: number; place: number }[]`
  - `resultLine(rows: Row[], you: number): string`

- [ ] **Step 1: Write the failing tests** in `tests/sim/challenge.test.ts`:

```ts
test('same seed, same shots; shot setup fields null', () => {
  const a = planChallenge(7, 'pro', 'medium'), b = planChallenge(7, 'pro', 'medium');
  expect(a).toEqual(b); expect(a).toHaveLength(10);
  for (const s of a) { expect(s.scenario.level).toBe('pro'); expect(s.scenario.speedMph).toBeNull(); expect(s.scenario.target).toBeNull(); }
  expect(a.filter((s) => s.scenario.play).map((s) => s.scenario.play!.name).sort()).toEqual(['2-on-1', 'Cross-ice pass']);
  expect(planChallenge(8, 'pro', 'medium')).not.toEqual(a);
});
test('seed 1 plan is pinned', () => {
  // Changing this means existing links show different shots: bump CHALLENGE_VERSION.
  expect(planChallenge(1, 'pro', 'medium').map((s) => [s.scenario.play?.name ?? s.scenario.preset, s.seed])).toMatchInlineSnapshot();
});
test('markOf', () => { expect(['save','goal','miss','post','crossbar'].map((o) => markOf(o as Outcome))).toEqual(['S','G','M','M','M']); });
test('avgMs counts S and G only, no reaction = 1000', () => {
  expect(avgMs('SGMMMMMMMM', [200, null, 50, 50, 50, 50, 50, 50, 50, 50])).toBe(600);
  expect(avgMs('MMMMMMMMMM', Array(10).fill(100))).toBe(0);
});
test('stopped', () => { expect(stopped('SGMSSSSSGS')).toBe(8); });
test('cleanName', () => {
  expect(cleanName('  Sam  ')).toBe('Sam'); expect(cleanName('   ')).toBe('Player');
  expect(cleanName('<b>abcdefghijklmnopqrstuvwxyz')).toBe('<b>abcdefghijklm');
  expect(Array.from(cleanName('🏒'.repeat(20)))).toHaveLength(16);
});
test('link round trip', () => {
  const c = { seed: 12345, level: 'junior' as const, difficulty: 'hard' as const, rows: [{ name: 'Sam', r: 'SGSSMSSGSS', ms: 412 }] };
  expect(parseChallenge(challengeJson(c))).toEqual(c);
  expect(JSON.parse(challengeJson(c)).v).toBe(CHALLENGE_VERSION);
});
test('parseChallenge rejects bad links', () => {
  const ok = { v: 1, seed: 1, level: 'pro', difficulty: 'medium', rows: [{ name: 'A', r: 'SSSSSSSSSS', ms: 300 }] };
  const bad = (o: object) => parseChallenge(JSON.stringify({ ...ok, ...o }));
  expect(typeof parseChallenge('{')).toBe('string');
  for (const o of [{ v: 2 }, { seed: 2 ** 33 }, { seed: 1.5 }, { level: 'nhl' }, { difficulty: 'x' }, { rows: [] },
    { rows: Array(9).fill(ok.rows[0]) }, { rows: [{ name: 'A', r: 'SSSSSSSSS', ms: 1 }] }, { rows: [{ name: 'A', r: 'SSSSSSSSSX', ms: 1 }] },
    { rows: [{ name: 'A'.repeat(17), r: 'SSSSSSSSSS', ms: 1 }] }, { rows: [{ name: 'A', r: 'SSSSSSSSSS', ms: 9999 }] }])
    expect(typeof bad(o)).toBe('string');
});
test('ranked and resultLine', () => {
  const sam = { name: 'Sam', r: 'SSSSSSSGGG', ms: 400 }, me = { name: 'Me', r: 'SSSSSSSSGG', ms: 500 };
  expect(resultLine([sam, me], 1)).toBe('You 8 – 7 Sam · You win');
  expect(resultLine([sam, { ...me, r: 'SSSSSSGGGG' }], 1)).toBe('You 6 – 7 Sam · You lose');
  expect(resultLine([sam, { ...sam, name: 'Me', ms: 300 }], 1)).toBe('You 7 – 7 Sam · You win');
  expect(resultLine([sam, { ...sam, name: 'Me' }], 1)).toBe('You 7 – 7 Sam · Tie');
  expect(resultLine([sam], 0)).toBe('You stopped 7 of 10');
  const four = [sam, me, { name: 'C', r: 'SSSSSSSSSS', ms: 1 }, { name: 'D', r: 'GGGGGGGGGG', ms: 0 }];
  expect(resultLine(four, 1)).toBe("You're 2nd of 4");
  expect(ranked(four).map((x) => x.place)).toEqual([1, 2, 3, 4]);
  expect(ranked([sam, { ...sam, name: 'B' }]).map((x) => x.place)).toEqual([1, 1]);
});
```

- [ ] **Step 2: Run** `npx vitest run tests/sim/challenge.test.ts`. Expected: FAIL (module missing).
- [ ] **Step 3: Implement.** `CHALLENGE = { shots: 10, maxRows: 8, nameMax: 16, noReactionMs: 1000, maxMs: 5000, kinds: ['point', 'slot', 'oneTimer', 'twoOnOne', 'slot', 'breakaway', 'point', 'crossIce', 'oneTimer', 'slot'] }` in config. Scenarios built like `scenarioFor` in `src/fullgame/plan.ts` (`makeScenario(preset, difficulty)` minus `goalieHeightFt`, `level`, `traffic: null`, `play` from `PLAY_PRESETS` for play kinds, `preset: 'slot'` for them). Per-shot seeds: `createRng(seed)` then one `nextFloat` × 2^32 per shot (`>>> 0`). Ranking ordinal: "1st", "2nd", "3rd", "nth". Fill the inline snapshot by running once (`npx vitest run -u` for that file only), then read it.
- [ ] **Step 4: Run** `npx vitest run tests/sim/challenge.test.ts && npm run lint && npm run typecheck`. Expected: pass, `lint: ok`, 0 errors.
- [ ] **Step 5: Commit** `feat(m6): challenge rules (plan, link, scoring)`.

### Task 2: Playing a challenge

**Files:**
- Modify: `src/ui/store.ts` (field `challenge: { card: 'intro' | 'end' | null; mine: string } | null`, default null, not persisted; `settings.challengeName: string`, default `''`; export `playSpeed(st): number` = `st.challenge ? 1 : st.settings.timeScale`), `src/render/Scene.tsx:26` and `src/ui/session.ts:244` (use `playSpeed`), `src/ui/Hud.tsx` (speed badge uses `playSpeed`; mode line "Challenge · shot i/10" when `challenge`; Edit play hidden in a challenge), `src/ui/Panels.tsx:48` (Shot setup hidden when `game` or `challenge`), `src/ui/actions.ts` (`nextShot` routes to `nextChallengeStep` when `st.challenge`; `toMenu` sets `challenge: null`; `openEditor` guard adds `st.challenge`), `src/ui/App.tsx` (before `decodeShare`: a hash starting `#c=` is cleared and passed to `import('./challenge').then((m) => m.openChallengeLink(hash))`; mount lazy `ChallengeCard`), `src/ui/ResultPanel.tsx` (lazy `ChallengeStrip` when `challenge`; panel hidden when `challenge.card`; Next reads "Next shot"), `src/ui/GameMenu.tsx` ("Challenge a friend" under Full game), `src/ui/playEdit.ts` (export `toBase64Url`, `fromBase64Url`)
- Create: `src/ui/challenge.ts` (lazy runner), `src/ui/ChallengeUI.tsx` (lazy `ChallengeCard`, `ChallengeStrip`)
- Test: `tests/e2e/challenge.spec.ts`

**Interfaces:**
- Consumes: Task 1 exports.
- Produces (`src/ui/challenge.ts`): `currentChallenge(): Challenge | null`, `mineReaction(): (number | null)[]`, `startChallenge(): void` (fresh seed from `randomSeed`, the player's level and difficulty, no rows, starts shot 1), `openChallengeLink(hash: string): void` (bad → `notice`; good → intro card), `beginChallenge(): void` (intro Start), `nextChallengeStep(): void`, `challengeUrl(name: string): string` (`location.origin + location.pathname + '#c=' + toBase64Url(challengeJson({ ...c, rows: [...c.rows, mine] })))`), `leaveChallenge(): void`.
- Shot flow as `face()` in `src/ui/fullgame.ts`: `session.startShot({ ...scenario, goalieHeightFt: settings.heightFt }, seed, 'Challenge')`; `onLiveResult` appends `markOf(r.outcome)` and the reaction in ms (`r.reactionTicks === null ? null : Math.max(0, Math.round(r.reactionTicks / TICK_HZ * 1000 - settings.lagMs))`), guarded against a stale shot by index. After shot 10, Next shows the end card.
- End card: table from `ranked`, `resultLine` (you = last row), name box bound to `settings.challengeName`, "Copy challenge link" (`navigator.clipboard.writeText`, "Link copied." on success) or "Send it on" when the link had rows, "Share challenge" only when `navigator.share` exists, the full-link line at 8 rows (no copy button then), the note, "Main menu".

- [ ] **Step 1: Write the failing tests** in `tests/e2e/challenge.spec.ts` (links built with Task 1's `challengeJson` and a base64url helper in the spec):
  - `challenge: start, play 10, copy link` — menu "Challenge a friend"; HUD shows `Challenge · shot 1/10`; for each shot wait for `outcome` and click Next shot; end card shows "You stopped"; type "Sam" in the name box; Copy challenge link; the clipboard (grant `clipboard-read`) holds `#c=`, and `parseChallenge` of it has 1 row named Sam with a 10-letter `r`.
  - `challenge: open a link, intro, compare` — goto `/#c=…` with 1 row `{name:'Ann', r:'SSSSSSSSSS', ms:300}`; intro shows `Ann challenges you: 10 shots, Pro, Medium. Ann stopped 10.` and `Played at full speed.`; the hash is gone; Start; after shot 1 the strip shows Ann's mark for shot 1 only; play all 10; end line matches `/^You \d+ – 10 Ann · (You win|You lose|Tie)$/`; "Send it on" visible.
  - `challenge: full link` — link with 8 rows; after 10 shots the end card shows `This challenge is full (8 players).` and no Send it on.
  - `challenge: damaged link shows a notice` — goto `/#c=%%%`; notice `Couldn't open the challenge: the link is damaged.`; menu visible.
  - `challenge: runs at full speed` — set slow motion 0.25 in Settings; start a challenge; no `0.25x` badge during the shot; Main menu; Settings still shows 0.25.
  - `challenge: leaving ends it` — start, Esc, Main menu, Face a shot; no `Challenge ·` in the HUD, no strip.
  - `challenge: Tab does not open the scenario creator` — start; press Tab on shot 4 (twoOnOne); HUD still visible.
- [ ] **Step 2: Run** `npx playwright test tests/e2e/challenge.spec.ts`. Expected: FAIL (no button).
- [ ] **Step 3: Implement** the files above.
- [ ] **Step 4: Run** the spec, then `npx playwright test tests/e2e/smoke.spec.ts tests/e2e/fullgame.spec.ts tests/e2e/editor.spec.ts`, then `npm run build` and the entry size. Read screenshots of the intro card and end card. Expected: pass; entry < 1,353,000 B.
- [ ] **Step 5: Commit** `feat(m6): friend challenges (link, intro, strip, end card, chain)`.

### Task 3: Docs and full checks

**Files:** `docs/FEATURES.md` (the head-to-head line → `[~]`: what is built; online play and shooter-vs-goalie need a server), `docs/ARCHITECTURE.md` (section "Friend challenges (Milestone 6, part 12)"), `CLAUDE.md` (milestone line: part 12, parts 1-11 built; add `src/challenge/` to Layout).

- [ ] `npm run lint`, `npm run typecheck`, `npx vitest run`, `npm run e2e`, `npm run build` (entry under 1,353,000 B). Commit `docs(m6): friend challenges`.
