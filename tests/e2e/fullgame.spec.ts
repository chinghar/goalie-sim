import { expect, test, type Page } from '@playwright/test';
import { openMode } from './menu';
import { PLAN_VERSION, planGame, type GamePlan } from '../../src/fullgame/plan';
import { FULL_GAME } from '../../src/sim/config';

// Full-game mode: a made-up game, saved after every shot. Saved games are seeded with the real planner.
const KEY = 'goalie-sim-game';
type Save = { current: object | null; record: { wins: number; losses: number } };
const saved = (seed: number, outcomes: string[], over: object = {}) => ({
  planVersion: PLAN_VERSION, seed, level: 'pro', difficulty: 'college', outcomes, shootout: null, summary: { home: 0, away: 0, period: 1 }, ...over,
});
/** The shots that come when every one before them was on goal. */
const regular = (p: GamePlan) => p.shots.filter((s) => !s.spare);
/** The 1st period ends with its last regular shot, whatever becomes of it: no more shots, no goal of yours. */
const endsP1 = (p: GamePlan) => {
  const first = regular(p).filter((s) => s.period === 1);
  return first.length > FULL_GAME.minOnGoal && !p.goals.some((g) => g.t > first.at(-1)!.t && g.t < 1200);
};
/** Seed localStorage once per test (not again on reload). */
const seedStore = (page: Page, key: string, value: object) => page.addInitScript(([k, v]) => {
  if (!sessionStorage.getItem(`seeded-${k}`)) { localStorage.setItem(k, v); sessionStorage.setItem(`seeded-${k}`, '1'); }
}, [key, JSON.stringify(value)] as const);
/** Continuous play is off until the player turns it on. */
const continuous = (page: Page) => seedStore(page, 'goalie-sim', { state: { settings: { continuousPlay: true } }, version: 5 });
const readSave = (page: Page) => page.evaluate((k) => JSON.parse(localStorage.getItem(k) ?? 'null') as Save | null, KEY);
/** Pick the default matchup and start. */
const playMatchup = (page: Page) => page.getByRole('button', { name: 'Play EDM vs FLA' }).click();
// A team badge that cannot load falls back to a crest with the team's letters, so FLA may appear twice.
const FRESH = /EDM 0–0(FLA)?FLA·1st · \d+:\d\d/;
const outcome = (page: Page) => expect(page.getByTestId('outcome')).toBeVisible({ timeout: 25_000 });

test('game: start and face a shot', async ({ page }) => {
  await page.goto('/');
  await openMode(page, 'Full game');
  await playMatchup(page);
  await expect(page.getByTestId('scoreboard')).toHaveText(FRESH);
  await outcome(page);
  await expect(page.getByRole('button', { name: /^Next shot/ })).toBeVisible();
});

test('the word for a result goes away after about 4 seconds, and the button stays', async ({ page }) => {
  await page.goto('/');
  await openMode(page, 'Full game');
  await playMatchup(page);
  await outcome(page);
  const since = Date.now();
  await expect(page.getByTestId('outcome')).toBeHidden({ timeout: 8_000 });
  expect(Date.now() - since).toBeGreaterThan(2_500);
  await expect(page.getByTestId('result')).not.toContainText('mph'); // nor anything else but the buttons
  await expect(page.getByRole('button', { name: /^Next shot/ })).toBeVisible();
});

test('game: the clock runs on after a shot, your goals count, and the next shot starts by itself', async ({ page }) => {
  await continuous(page);
  let seed = 9; // your team scores between the first two shots, and the first one is no goal, which would stop the clock for longer
  for (;; seed++) {
    const { shots: [a, b], goals } = planGame(seed, 'pro', 'college');
    if (b!.period === 1 && goals.some((g) => g.t > a!.t + 25 && g.t < b!.t)) break;
  }
  await seedStore(page, KEY, { current: saved(seed, []), record: { wins: 0, losses: 0 } });
  await page.goto('/');
  await page.getByRole('button', { name: /^Continue game/ }).click();
  await outcome(page);
  await expect(page.getByRole('button', { name: /^Fast forward/ })).toBeVisible();
  const clock = async () => (await page.getByTestId('scoreboard').textContent())!.match(/\d+:\d\d/)![0];
  const then = await clock();
  await expect.poll(clock).not.toBe(then);
  await page.keyboard.press('Escape'); // a pause holds the break
  await page.waitForTimeout(8000);
  await expect(page.getByTestId('pause')).toBeVisible();
  expect(((await readSave(page))!.current as { outcomes: string[] }).outcomes).toHaveLength(1);
  await page.getByRole('button', { name: 'Resume' }).click();
  await expect(page.getByTestId('game-note')).toContainText('scores', { timeout: 30_000 }); // the break lasts as long as the play does
  await expect(page.getByTestId('outcome')).toHaveCount(0, { timeout: 35_000 }); // play reaches the next shot, with nothing pressed
  await outcome(page);
  await expect.poll(async () => ((await readSave(page))!.current as { outcomes: string[] }).outcomes.length).toBe(2);
});

test('game: fast forward runs the break quickly, and pressed again skips the rest', async ({ page }) => {
  await continuous(page);
  await page.goto('/');
  await openMode(page, 'Full game');
  await playMatchup(page);
  await outcome(page);
  await page.getByRole('button', { name: /^Fast forward/ }).click();
  await expect(page.getByRole('button', { name: /^Skip/ })).toBeVisible();
  await expect(page.getByTestId('outcome')).toHaveCount(0, { timeout: 10_000 });
  await outcome(page);
  await page.keyboard.press('n');
  await page.keyboard.press('n');
  await expect(page.getByTestId('outcome')).toHaveCount(0, { timeout: 1000 });
  const back = Date.now(); // the player has the goalie again: 3 seconds before the shot
  await page.keyboard.press('n'); // no hurrying those
  await outcome(page);
  expect(Date.now() - back).toBeGreaterThan(3000);
});

test('game: the next shot waits for you unless continuous play is turned on, and then comes 3 seconds after the button', async ({ page }) => {
  await seedStore(page, KEY, { current: saved(3, []), record: { wins: 0, losses: 0 } }); // no goal of yours in these breaks: it would bring the last result back
  await page.goto('/');
  await page.getByRole('button', { name: /^Continue game/ }).click();
  await outcome(page);
  await page.waitForTimeout(8500); // longer than a break
  await expect(page.getByRole('button', { name: /^Next shot/ })).toBeVisible();
  const next = async (least = 0) => {
    await page.keyboard.press('n');
    const back = Date.now();
    await expect(page.getByTestId('result')).toHaveCount(0);
    await outcome(page);
    expect(Date.now() - back).toBeGreaterThan(least);
  };
  await next();
  await page.keyboard.press('r');
  await expect(page.getByTestId('replay-badge')).toBeVisible();
  await next(); // from a replay too
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Settings' }).click();
  await page.locator('div', { hasText: /^Continuous play/ }).last().getByRole('button', { name: 'On' }).click();
  await page.keyboard.press('Escape'); // straight back to play
  await expect(page.getByTestId('settings')).toHaveCount(0);
  await next(3000);
  await expect(page.getByRole('button', { name: /^Fast forward/ })).toBeVisible();
  await page.keyboard.press('r'); // a replay stops play from running on
  await expect(page.getByTestId('replay-badge')).toBeVisible();
  await page.waitForTimeout(8500);
  await expect(page.getByRole('button', { name: /^Next shot/ })).toBeVisible();
});

test("game: your team's goal is scored on the ice before the score counts it, with continuous play off", async ({ page }) => {
  let seed = 1; // one goal of yours between the first two shots
  for (;; seed++) {
    const { shots: [a, b], goals } = planGame(seed, 'pro', 'college');
    if (b!.period === 1 && goals.filter((g) => g.t < b!.t).length === 1 && goals[0]!.t > a!.t) break;
  }
  await seedStore(page, KEY, { current: saved(seed, []), record: { wins: 0, losses: 0 } });
  await page.goto('/');
  await page.getByRole('button', { name: /^Continue game/ }).click();
  await outcome(page);
  const board = page.getByTestId('scoreboard');
  await expect(board).toContainText(/0\s*–/); // not yet, and nothing says so
  await expect(page.getByTestId('game-note')).toHaveCount(0);
  await page.getByRole('button', { name: /^Next shot/ }).click();
  await expect(page.getByTestId('outcome')).toHaveCount(0);
  await expect(board).toContainText(/0\s*–/); // a few seconds before the goal
  await expect(page.getByTestId('game-note')).toContainText('scores — 1–', { timeout: 15_000 });
  await expect(board).toContainText(/1\s*–/);
  await expect(page.getByTestId('game-note')).toHaveCount(0, { timeout: 20_000 }); // then the next shot, with nothing pressed
  await outcome(page);
  await expect.poll(async () => ((await readSave(page))!.current as { outcomes: string[] }).outcomes.length).toBe(2);
});

test('game: leave mid-shot, continue faces the same shot', async ({ page }) => {
  await page.goto('/');
  await openMode(page, 'Full game');
  await playMatchup(page);
  await expect(page.getByTestId('scoreboard')).toBeVisible();
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Main menu' }).click();
  type Cur = { seed: number; outcomes: string[] };
  const before = (await readSave(page))!.current as Cur;
  expect(before.outcomes).toEqual([]);
  await page.getByRole('button', { name: 'Continue EDM–FLA (0–0, 1st)' }).click();
  await outcome(page);
  const after = (await readSave(page))!.current as Cur;
  expect(after.seed).toBe(before.seed);
  expect(after.outcomes).toHaveLength(1);
});

test('game: intermission card', async ({ page }) => {
  let seed = 1, plan = planGame(seed, 'pro', 'college');
  while (!endsP1(plan)) plan = planGame(++seed, 'pro', 'college');
  const n1 = regular(plan).filter((s) => s.period === 1).length;
  await seedStore(page, KEY, { current: saved(seed, Array(n1 - 1).fill('save')), record: { wins: 0, losses: 0 } });
  await page.goto('/');
  await page.getByRole('button', { name: /^Continue game/ }).click();
  await outcome(page);
  await page.getByRole('button', { name: /^Next shot/ }).click();
  await expect(page.getByTestId('game-card')).toContainText('End of 1st');
  await page.getByRole('button', { name: 'Start 2nd period' }).click();
  await expect(page.getByTestId('scoreboard')).toContainText('2nd');
});

test('game: the picked difficulty is used', async ({ page }) => {
  await page.goto('/');
  await openMode(page, 'Full game');
  const level = page.getByRole('group', { name: 'Difficulty' });
  await expect(level.getByRole('button', { name: 'Junior' })).toHaveAttribute('aria-pressed', 'true');
  await level.getByRole('button', { name: 'Youth' }).click();
  await playMatchup(page);
  await expect(page.getByTestId('scoreboard')).toBeVisible();
  expect(await page.evaluate((k) => JSON.parse(localStorage.getItem(k)!).current.difficulty, KEY)).toBe('youth');
});

test('game: Rematch keeps the level of the game just played', async ({ page }) => {
  let seed = 1, plan = planGame(seed, 'pro', 'college');
  while (plan.goals.some((g) => g.t > regular(plan).at(-1)!.t)) plan = planGame(++seed, 'pro', 'college'); // no goal of yours comes before the card
  await seedStore(page, KEY, { current: saved(seed, Array(regular(plan).length - 1).fill('goal')), record: { wins: 0, losses: 0 } }); // lost by far
  await page.goto('/');
  await page.getByRole('button', { name: /^Continue game/ }).click();
  await outcome(page);
  await page.getByRole('button', { name: /^Next shot/ }).click();
  await expect(page.getByTestId('game-card')).toContainText('LOSS');
  await page.getByRole('button', { name: 'Rematch' }).click();
  await expect(page.getByTestId('game-card')).toHaveCount(0);
  const now = await page.evaluate((k) => JSON.parse(localStorage.getItem(k)!).current, KEY);
  expect([now.difficulty, now.outcomes.length]).toEqual(['college', 0]); // the settings say Junior
});

test('game: final screen and record', async ({ page }) => {
  let seed = 1;
  const late = (p: GamePlan) => p.goals.length >= 2 && p.goals.at(-1)!.t > regular(p).at(-1)!.t; // HOME wins even if the last shot goes in, and scores after it
  while (!late(planGame(seed, 'pro', 'college'))) seed++;
  const plan = planGame(seed, 'pro', 'college');
  await seedStore(page, KEY, { current: saved(seed, Array(regular(plan).length - 1).fill('save')), record: { wins: 0, losses: 0 } });
  await page.goto('/');
  await page.getByRole('button', { name: /^Continue game/ }).click();
  await outcome(page);
  await page.getByRole('button', { name: /^Next shot/ }).click();
  await expect(page.getByTestId('game-note')).toContainText('scores', { timeout: 15_000 }); // your team scores after the last shot: that comes first
  await expect(page.getByTestId('game-card')).toContainText('WIN', { timeout: 15_000 });
  await expect(page.getByTestId('game-card')).toContainText('College'); // the game's own level, not the Junior in the settings
  await page.getByRole('button', { name: 'Main menu' }).click();
  await expect(page.getByText('Games: 1–0')).toBeVisible();
  await expect(page.getByRole('button', { name: /^Continue game/ })).toHaveCount(0);
});

test('game: settings do not change a saved game', async ({ page }) => {
  await seedStore(page, 'goalie-sim', { state: { settings: { level: 'junior' } }, version: 1 });
  await seedStore(page, KEY, { current: saved(5, [], { level: 'youth' }), record: { wins: 0, losses: 0 } });
  await page.goto('/');
  await page.getByRole('button', { name: /^Continue game/ }).click();
  await expect(page.getByTestId('scoreboard')).toContainText('· Youth');
});

test('game: old save is removed with a notice', async ({ page }) => {
  await seedStore(page, KEY, { current: saved(5, [], { planVersion: 0 }), record: { wins: 2, losses: 1 } });
  await page.goto('/');
  await expect(page.getByText('Your saved game was from an older version and was removed.')).toBeVisible();
  await expect(page.getByText('Games: 2–1')).toBeVisible();
  await page.getByRole('button', { name: /^Play/ }).click();
  await expect(page.getByRole('button', { name: 'Full game' })).toBeVisible();
});

test('game: new game over a saved one asks first', async ({ page }) => {
  await seedStore(page, KEY, { current: saved(5, ['save']), record: { wins: 0, losses: 0 } });
  await page.goto('/');
  await openMode(page, 'New game');
  await expect(page.getByText('Abandon the game in progress? It counts as a loss.')).toBeVisible();
  await page.getByRole('button', { name: 'Abandon game' }).click();
  await playMatchup(page);
  await expect(page.getByTestId('scoreboard')).toHaveText(FRESH);
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Main menu' }).click();
  await expect(page.getByText('Games: 0–1')).toBeVisible();
});

// Review fixes.
test('game: watch best save plays and the final card comes back', async ({ page }) => {
  let seed = 1;
  while (planGame(seed, 'pro', 'college').goals.length < 2) seed++;
  const plan = planGame(seed, 'pro', 'college');
  await seedStore(page, KEY, { current: saved(seed, Array(regular(plan).length - 1).fill('save')), record: { wins: 0, losses: 0 } });
  await page.goto('/');
  await page.getByRole('button', { name: /^Continue game/ }).click();
  await outcome(page);
  // The best save is one made this visit: only offered if the last shot was saved, so drive until the card shows.
  await page.getByRole('button', { name: /^Next shot/ }).click();
  await expect(page.getByTestId('game-card')).toContainText('WIN', { timeout: 15_000 }); // after your team's last goal
  const watch = page.getByRole('button', { name: 'Watch best save' });
  test.skip(!(await watch.isVisible()), 'last shot was not saved in this run');
  await watch.click();
  await expect(page.getByTestId('replay-badge')).toBeVisible();
  await expect(page.getByTestId('game-card')).toContainText('WIN', { timeout: 15_000 });
});

test('game: intermission score leaves out goals from the next period', async ({ page }) => {
  let seed = 1, plan = planGame(seed, 'pro', 'college');
  const p2 = (p: typeof plan) => p.shots.find((s) => s.period === 2)!.t;
  while (!endsP1(plan) || !plan.goals.some((g) => g.t >= 1200 && g.t < p2(plan))) plan = planGame(++seed, 'pro', 'college');
  const n1 = regular(plan).filter((s) => s.period === 1).length;
  const home = plan.goals.filter((g) => g.t < 1200).length;
  await seedStore(page, KEY, { current: saved(seed, Array(n1 - 1).fill('save')), record: { wins: 0, losses: 0 } });
  await page.goto('/');
  await page.getByRole('button', { name: /^Continue game/ }).click();
  await outcome(page);
  await page.getByRole('button', { name: /^Next shot/ }).click();
  await expect(page.getByTestId('game-card')).toContainText(`HOME ${home} – `);
});

test('game: Tab does not open the scenario creator', async ({ page }) => {
  let seed = 1;
  while (!planGame(seed, 'pro', 'college').shots[0]!.scenario.play) seed++;
  await seedStore(page, KEY, { current: saved(seed, []), record: { wins: 0, losses: 0 } });
  await page.goto('/');
  await page.getByRole('button', { name: /^Continue game/ }).click();
  await expect(page.getByTestId('scoreboard')).toBeVisible();
  await page.keyboard.press('Tab');
  await page.waitForTimeout(300);
  await expect(page.getByTestId('scoreboard')).toBeVisible();
});

test('game: the strip above agrees with the intermission card', async ({ page }) => {
  // A game where the opponent's or your goal comes early in the 2nd, before its first shot.
  let seed = 1, plan = planGame(seed, 'pro', 'college');
  const p2 = (p: typeof plan) => p.shots.find((s) => s.period === 2)!.t;
  while (!endsP1(plan) || !plan.goals.some((g) => g.t >= 1200 && g.t < p2(plan))) plan = planGame(++seed, 'pro', 'college');
  const n1 = regular(plan).filter((s) => s.period === 1).length;
  const home = plan.goals.filter((g) => g.t < 1200).length;
  await seedStore(page, KEY, { current: saved(seed, Array(n1 - 1).fill('save')), record: { wins: 0, losses: 0 } });
  await page.goto('/');
  await page.getByRole('button', { name: /^Continue game/ }).click();
  await outcome(page);
  await page.getByRole('button', { name: /^Next shot/ }).click();
  await expect(page.getByTestId('game-card')).toContainText('End of 1st');
  await expect(page.getByTestId('scoreboard')).toContainText(`HOME ${home} – `);
  await expect(page.getByTestId('scoreboard')).toContainText('End of 1st');
  await expect(page.getByTestId('scoreboard')).not.toContainText('2nd');
});

test('game: a shootout shows its own score and leaves the game score alone', async ({ page }) => {
  let seed = 1, plan = planGame(seed, 'pro', 'college');
  while (plan.goals.length < 1 || plan.goals.length > regular(plan).length) plan = planGame(++seed, 'pro', 'college');
  const n = plan.goals.length;
  const tie = [...Array(n).fill('goal'), ...Array(regular(plan).length - n).fill('save')];
  await seedStore(page, KEY, { current: saved(seed, tie, { shootout: { theirs: [true], mine: [true] } }), record: { wins: 0, losses: 0 } });
  await page.goto('/');
  await page.getByRole('button', { name: /^Continue game/ }).click();
  await expect(page.getByTestId('scoreboard')).toContainText('SO 1–1');
  await outcome(page);
  await expect(page.getByTestId('scoreboard')).toContainText(/SO [12]–[12]/);
  await expect(page.getByTestId('scoreboard')).toContainText(`HOME ${n}–${n}`);
});

/** Every shot faced and the score level. */
const tied = (seed: number) => {
  const plan = planGame(seed, 'pro', 'college'), n = plan.goals.length;
  return [...Array(n).fill('goal'), ...Array(regular(plan).length - n).fill('save')] as string[];
};

test('game: a tie goes to 3-on-3 overtime, and a goal there ends the game', async ({ page }) => {
  // Seed 709: your team has 1 goal, a goalie who never moves lets in the last shot, and your team scores 20 s into overtime.
  const n = regular(planGame(709, 'pro', 'college')).length;
  await seedStore(page, KEY, { current: saved(709, Array(n - 1).fill('save')), record: { wins: 0, losses: 0 } });
  await page.goto('/');
  await page.getByRole('button', { name: /^Continue game/ }).click();
  await outcome(page);
  await page.getByRole('button', { name: /^Next shot/ }).click();
  const card = page.getByTestId('game-card');
  await expect(card).toContainText('Overtime');
  await expect(card).toContainText('2 minutes, 3-on-3');
  await expect(page.getByTestId('scoreboard')).toContainText('End of 3rd');
  await page.getByRole('button', { name: 'Start overtime' }).click();
  await expect(card).toHaveCount(0);
  await expect(page.getByTestId('ot-clock')).toHaveText(/^(2:00|1:5\d)$/);
  await expect(page.getByTestId('ot-scorebug')).toContainText('1 – 1');
  await expect(page.getByRole('button', { name: /Broadcast Cam|Exit OT/ })).toHaveCount(0); // you play it to the end
  await page.keyboard.press('n'); // nothing to move on from yet
  await expect(card).toContainText('WIN', { timeout: 100_000 });
  await expect(card).toContainText('HOME 2 – 1 AWAY');
  await expect(card).toContainText('Decided in overtime');
  await expect(page.getByTestId('ot-victory')).toHaveCount(0);
  await page.getByRole('button', { name: 'Main menu' }).click();
  await expect(page.getByText('Games: 1–0')).toBeVisible();
});

test('game: overtime without a goal goes to the shootout', async ({ page }) => {
  test.setTimeout(400_000);
  // Seed 194: nobody scores in overtime in front of a goalie who never moves.
  await seedStore(page, KEY, { current: saved(194, tied(194), { summary: { home: 4, away: 4, period: 'OT' } }), record: { wins: 0, losses: 0 } });
  await page.goto('/');
  // Left halfway, overtime starts again.
  await page.getByRole('button', { name: 'Continue game (4–4, OT)' }).click();
  await expect(page.getByTestId('ot-clock')).toBeVisible();
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Main menu' }).click();
  await page.getByRole('button', { name: 'Continue game (4–4, OT)' }).click();
  await expect(page.getByTestId('ot-clock')).toBeVisible();
  const card = page.getByTestId('game-card');
  await expect(card).toContainText('Shootout', { timeout: 360_000 });
  await expect(page.getByTestId('ot-clock')).toHaveText('0:00');
  expect((await readSave(page))!.current).toMatchObject({ overtime: { shots: 1, saves: 1 }, shootout: { theirs: [], mine: [] }, summary: { period: 'SO' } });
  await page.getByRole('button', { name: 'Start shootout' }).click();
  await expect(page.getByTestId('ot-scorebug')).toHaveCount(0);
  await expect(page.getByTestId('scoreboard')).toContainText('SO 0–0');
  await outcome(page);
});

test('game: a game left on its last result shows its final card', async ({ page }) => {
  const plan = planGame(5, 'pro', 'college');
  await seedStore(page, KEY, { current: saved(5, Array(regular(plan).length).fill('save')), record: { wins: 0, losses: 0 } });
  await page.goto('/');
  await page.getByRole('button', { name: /^Continue game/ }).click();
  await expect(page.getByTestId('game-card')).toContainText('WIN');
  await expect(page.getByTestId('start-count')).toHaveCount(0);
});
