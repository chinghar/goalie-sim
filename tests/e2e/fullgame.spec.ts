import { expect, test, type Page } from '@playwright/test';
import { PLAN_VERSION, planGame } from '../../src/fullgame/plan';

// Full-game mode: a made-up game, saved after every shot. Saved games are seeded with the real planner.
const KEY = 'goalie-sim-game';
type Save = { current: object | null; record: { wins: number; losses: number } };
const saved = (seed: number, outcomes: string[], over: object = {}) => ({
  planVersion: PLAN_VERSION, seed, level: 'pro', difficulty: 'medium', outcomes, shootout: null, summary: { home: 0, away: 0, period: 1 }, ...over,
});
/** Seed localStorage once per test (not again on reload). */
const seedStore = (page: Page, key: string, value: object) => page.addInitScript(([k, v]) => {
  if (!sessionStorage.getItem(`seeded-${k}`)) { localStorage.setItem(k, v); sessionStorage.setItem(`seeded-${k}`, '1'); }
}, [key, JSON.stringify(value)] as const);
const readSave = (page: Page) => page.evaluate((k) => JSON.parse(localStorage.getItem(k) ?? 'null') as Save | null, KEY);
const outcome = (page: Page) => expect(page.getByTestId('outcome')).toBeVisible({ timeout: 25_000 });

test('game: start and face a shot', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Full game' }).click();
  await expect(page.getByTestId('scoreboard')).toHaveText(/HOME 0 – 0 AWAY · 1st · \d+:\d\d/);
  await outcome(page);
  await expect(page.getByRole('button', { name: /^Next shot/ })).toBeVisible();
});

test('game: leave mid-shot, continue faces the same shot', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Full game' }).click();
  await expect(page.getByTestId('scoreboard')).toBeVisible();
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Main menu' }).click();
  type Cur = { seed: number; outcomes: string[] };
  const before = (await readSave(page))!.current as Cur;
  expect(before.outcomes).toEqual([]);
  await page.getByRole('button', { name: 'Continue game (0–0, 1st)' }).click();
  await outcome(page);
  const after = (await readSave(page))!.current as Cur;
  expect(after.seed).toBe(before.seed);
  expect(after.outcomes).toHaveLength(1);
});

test('game: intermission card', async ({ page }) => {
  const plan = planGame(5, 'pro', 'medium');
  const n1 = plan.shots.filter((s) => s.period === 1).length;
  await seedStore(page, KEY, { current: saved(5, Array(n1 - 1).fill('save')), record: { wins: 0, losses: 0 } });
  await page.goto('/');
  await page.getByRole('button', { name: /^Continue game/ }).click();
  await outcome(page);
  await page.getByRole('button', { name: /^Next shot/ }).click();
  await expect(page.getByTestId('game-card')).toContainText('End of 1st');
  await page.getByRole('button', { name: 'Start 2nd period' }).click();
  await expect(page.getByTestId('scoreboard')).toContainText('2nd');
});

test('game: final screen and record', async ({ page }) => {
  let seed = 1;
  while (planGame(seed, 'pro', 'medium').goals.length < 2) seed++; // HOME wins even if the last shot goes in
  const plan = planGame(seed, 'pro', 'medium');
  await seedStore(page, KEY, { current: saved(seed, Array(plan.shots.length - 1).fill('save')), record: { wins: 0, losses: 0 } });
  await page.goto('/');
  await page.getByRole('button', { name: /^Continue game/ }).click();
  await outcome(page);
  await page.getByRole('button', { name: /^Next shot/ }).click();
  await expect(page.getByTestId('game-card')).toContainText('WIN');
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
  await expect(page.getByRole('button', { name: 'Full game' })).toBeVisible();
  await expect(page.getByText('Games: 2–1')).toBeVisible();
});

test('game: new game over a saved one asks first', async ({ page }) => {
  await seedStore(page, KEY, { current: saved(5, ['save']), record: { wins: 0, losses: 0 } });
  await page.goto('/');
  await page.getByRole('button', { name: 'New game' }).click();
  await expect(page.getByText('Abandon the game in progress? It counts as a loss.')).toBeVisible();
  await page.getByRole('button', { name: 'Yes' }).click();
  await expect(page.getByTestId('scoreboard')).toHaveText(/HOME 0 – 0 AWAY · 1st/);
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Main menu' }).click();
  await expect(page.getByText('Games: 0–1')).toBeVisible();
});
