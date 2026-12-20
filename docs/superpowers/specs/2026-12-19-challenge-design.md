# Friend challenges (Milestone 6, part 12) — design

Status: approved by the owner 2026-12-19 ("Approve design").

## Intent

The owner wants head-to-head play on identical shots, with friends, by link (owner: "Head-to-head", "Friends, by link", "10 shots", "A chain", "New challenge mode"). There is no server. One player plays 10 shots and sends a link; a friend opens it, faces the same 10 shots on their own device and sees how they compare. Each player can send it on, so a group chat builds a small leaderboard on the same 10 shots.

Success: a friend who opens the link is playing within two clicks, and the comparison at the end is clear and fair (same shots, same shooter level and difficulty).

## Goals

- "Challenge a friend" on the main menu: 10 shots from a fresh seed at the player's own Level and Difficulty.
- At the end: a name box and "Copy challenge link" (on phones, "Share challenge" opens the share sheet, with copy beside it).
- Opening a challenge link: an intro card ("Sam challenges you: 10 shots, Pro, Medium. Sam stopped 7.") with a Start button.
- During and after: a strip comparing every player shot by shot, and a final line ("You 8 – 7 Sam · You win").
- A chain: after playing, "Send it on" makes a new link with every row so far plus yours, up to 8 players.

## Non-goals

- Online live play, accounts, a server, a global leaderboard, shooter-vs-goalie.
- Verifying results. A link can be edited; the screen never calls results verified.
- Saving a challenge in progress. Leaving or reloading mid-challenge drops it; opening the link again starts over.
- Full-game challenges.

## Anti-goals

- A link that shows different shots on another device (breaks the whole point).
- Team names, logos, or any claim that it improves real goaltending.
- A friend's Level, Difficulty or shot settings changing the shots.

## Constraints

- Client-only. No new dependency.
- Deterministic: the same seed, level, difficulty and challenge version give the same 10 shots everywhere.
- Pure challenge rules (plan, link encode and decode, comparison) live in `src/challenge/`, with no browser API, lint-checked like `src/sim`. Tuning values go in `src/sim/config.ts` as a `CHALLENGE` block.
- Entry download (`dist/assets/index-*.js`) stays under 1,353,000 B (now 1,352,374 B, about 600 B of room). Everything except the hash check on page load and the menu button loads on demand. If it does not fit, stop and ask the owner (do not raise the limit alone).
- **The link only reaches friends once the site is hosted.** The site is not deployed today; a link copied from `localhost` opens only on that machine. Deploying needs the owner's go-ahead (CLAUDE.md). The feature is built and tested locally; the link uses the page's own address, so it works wherever the site is later hosted.

## Approaches

1. **A new challenge mode on the drill machinery (picked by the owner).** Its own small module turns the seed into 10 shots, encodes and decodes the link, and compares results. Opening a link works like opening a shared play. Playing reuses the normal shot flow and result panel, plus a comparison strip. Keeps the entry small.
2. On top of the full-game planner: reuses its shot mix but ties challenge links to full-game tuning and its plan version.
3. On top of the Daily Shootout: every shot a breakaway, and its data is a large download.

## The design

### The 10 shots

`planChallenge(seed, level, difficulty)` returns 10 `{ scenario, seed }`. Kinds follow a fixed order like the daily challenge (point, slot, one-timer and breakaway, plus two scripted plays: 2-on-1 and cross-ice), with per-shot seeds drawn from `createRng(seed)`. Shot setup fields (speed, target, traffic, handedness) stay null so the preset and seed decide them. The goalie's own height still applies (as in the daily challenge). `CHALLENGE_VERSION = 1`; any change that alters an existing seed's shots bumps it.

### The link

`#c=` followed by base64url JSON:

```
{ v: 1, seed, level, difficulty, rows: [ { name, r: "SGSSMSSGSS", ms: 412 } ] }
```

- `r`: one letter per shot: S save, G goal, M for any other outcome (miss, post, crossbar), the same mapping full-game mode uses (`toShot` in `src/ui/fullgame.ts`).
- `ms`: average first reaction in milliseconds over the shots that were S or G (on net), a shot with no reaction counting as `CHALLENGE.noReactionMs` (1000); 0 when no shot was on net.
- Up to 8 rows. Names 1–16 characters after trimming; empty becomes "Player".
- Decoding validates everything (version, level and difficulty from the known lists, seed a 32-bit integer, 1–8 rows, `r` exactly 10 letters of S/G/M, `ms` 0–5000, name length). A bad link shows a notice ("Couldn't open the challenge: the link is damaged.") and the normal menu, like a bad play link.
- On load the hash is cleared (as share links do), so a reload does not replay it.

### Scoring

- Stopped = shots that were not goals (saves and misses), out of 10. More stopped ranks higher.
- Ties rank by lower `ms`. Equal `ms` stays a tie.
- Final line for the player: "You 8 – 7 Sam · You win" against the sender (the first row) when two players; with more, "You're 2nd of 4" plus the full table.

### Screens

- **Menu:** "Challenge a friend" button under Full game.
- **Intro card** (opening a link): sender's name, level, difficulty, how many players so far, the sender's stopped count, and Start. Settings are not changed; the challenge uses the link's level and difficulty for its 10 shots only.
- **During:** the HUD mode line reads "Challenge · shot 3/10". The result panel shows a strip: your row filling in, and the other rows' marks only for shots you have already played, so the next shot's result is not given away.
- **End card:** the table (rank, name, ✓/✗/– per shot, stopped, average reaction), the final line, the name box, and "Copy challenge link" / "Share challenge" (or "Send it on" when you opened one), plus "Main menu". A note under it: "Results are in the link and can be edited, so this is for fun with friends."
- Shots go into the history as `Challenge`.

## Calls made after the builder check

1. Posts and crossbars count as M, as in full-game mode.
2. The reaction tie-break leaves out M shots, so standing still on a shot wide is not penalised.
3. The tutorial runs only from its own menu button, so a friend opening a link goes intro card, then Start, then shot 1. No calibration prompt is added.
4. Rows always append; nothing is merged by name (the sender playing their own link again adds a second row). At 8 rows the end card shows the table and "This challenge is full (8 players)" in place of "Send it on".
6. (Owner: "Lock to full speed".) During a challenge's 10 shots, slow motion (`settings.timeScale`) runs at 1 whatever the setting says; the saved setting is not changed, so it applies again after the challenge. The intro card says "Played at full speed." Input-lag calibration (`lagMs`) stays the player's own, since it corrects their hardware rather than making saves easier (my call).
5. Replay of the shot just played stays. Shot setup, the Scenario creator (Tab) and Edit play are blocked during a challenge; leaving to the menu ends it.

### What's left to the builder

- Exact kind order of the 10 shots (within the mix above).
- Layout of the strip and table, within the existing result panel and card styles.
- Copy for the phone share text.
