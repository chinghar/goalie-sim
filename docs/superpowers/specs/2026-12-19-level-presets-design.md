# Level presets (Milestone 6 part 9) — design

**Status:** approved by the owner 2026-12-19 ("Approve design"). This changes the Simulation Spec: approval of this doc is the owner's OK for that change.

## Intent

The owner wants practice to **fit their level**. They play on **indoor ice only**, so this part builds shooter levels and no surfaces (outdoor, ball and roller hockey stay unbuilt).

## Approaches considered

1. **Level setting beside Difficulty** (owner's pick, "Level setting"): Youth, Junior, Pro. Level sets how hard and how cleanly shooters shoot; Easy/Medium/Hard still apply on top. Pro = today.
2. Merge level and difficulty into one choice: rejected, it changes what Easy/Medium/Hard mean in drills, stats and the Daily Shootout.
3. Max shot speed slider: rejected, slow shots would still come with pro windup and pro aim.

## Design

- `Scenario.level?: 'youth' | 'junior' | 'pro' | null`. Missing or null means Pro, so every saved replay, shared shot and Daily Shootout result plays back exactly as before. No new random draws.
- `DEFAULT_CONFIG.level` in `src/sim/config.ts` (builder's numbers, for the owner to approve):

| Level | Shot speed × | Windup × | Extra aim spread (ft) | Wrist shot | Slap shot |
|-------|--------------|----------|-----------------------|------------|-----------|
| Youth (about 10–13) | 0.55 | 1.4 | +0.35 | 30–44 mph | 44–58 mph |
| Junior (about 16–20) | 0.85 | 1.15 | +0.10 | 47–68 mph | 68–89 mph |
| Pro (today) | 1.0 | 1.0 | 0 | 55–80 mph | 80–105 mph |

- Applied in both shot paths in `src/sim/shot.ts` (presets with Easy/Medium/Hard, and scripted plays with shooter skill), multiplying on top of what is there: speed and windup multiply; aim spread adds to the existing noise. A speed the player set by hand in Shot setup stays as set.
- **Setting:** `settings.level` (default `'pro'`, checked on load). A "Level" row next to Difficulty on the main menu and in Settings. It applies to free play and drills from the next shot. The HUD shows the level beside the difficulty when it is not Pro.
- **Stays Pro:** Daily Shootout and real-game shots (real pro shooters). They never set `level`.

## Non-goals

Surfaces (outdoor, ball, roller); changing skater skating speed, passes or goalie physics; level-specific stats views or leaderboards.

## Constraints

Deterministic sim (`src/sim` rules unchanged: `rng.ts`, `math.ts`, no browser APIs). Client-only, no dependency. Entry download under 1,350,000 B. Old replays must replay identically (test: a stored Pro replay with no `level` field gives the same result before and after).

## Left to the builder

Exact UI placement within each panel row, HUD wording, test names.
