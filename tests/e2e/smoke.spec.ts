import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';
import { openQuickSetup } from './menu';

function collectErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(e.message));
  return errors;
}

test('loads with no console errors, one click to a shot, replay shows the same outcome', async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'Face a shot' })).toBeVisible();

  // Click 1 of at most 2: the shot starts.
  await page.getByRole('button', { name: 'Face a shot' }).click();
  await expect(page.getByText(/Shot 1/)).toBeVisible();
  await page.mouse.move(600, 500);
  await page.keyboard.down('Space'); // play the shot: drop into butterfly
  const outcome = page.getByTestId('outcome');
  await expect(outcome).toBeVisible({ timeout: 20_000 });
  await page.keyboard.up('Space');
  const live = (await outcome.textContent())!.trim();
  expect(['SAVE', 'GOAL', 'POST', 'CROSSBAR', 'MISS', 'BLOCKED']).toContain(live);
  await expect(page.getByTestId('reaction')).not.toHaveText('');

  // Replay re-simulates from seed + scenario + input log.
  await page.waitForTimeout(1300);
  await page.keyboard.press('r');
  await expect(page.getByTestId('replay-badge')).toBeVisible();
  await expect(page.getByTestId('replay-outcome')).toHaveText(`Replay: ${live}`, { timeout: 20_000 });

  // Next shot starts with N.
  await page.waitForTimeout(1300);
  await page.keyboard.press('n');
  await expect(page.getByText(/Shot 2/)).toBeVisible();
  expect(errors).toEqual([]);
});

test('pause, settings and shot setup open and close without errors', async ({ page }) => {
  const errors = collectErrors(page);
  // A fixed shot seed: some slap shots are one-timers, which the result names instead of the type.
  await page.addInitScript(() => { crypto.getRandomValues = ((a: Uint32Array) => a.fill(11)) as typeof crypto.getRandomValues; });
  await page.goto('/');
  await page.getByRole('button', { name: 'Face a shot' }).click();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('pause')).toBeVisible();
  await page.getByRole('button', { name: 'Settings' }).click();
  await expect(page.getByTestId('settings')).toBeVisible();
  await page.getByRole('button', { name: 'High' }).click();
  await page.getByRole('button', { name: 'Back' }).click();
  await page.getByRole('button', { name: 'Shot setup' }).click();
  await page.getByLabel('Shot type', { exact: true }).selectOption('slap');
  await page.getByRole('button', { name: 'Shoot it' }).click();
  await expect(page.getByText(/Shot 2/)).toBeVisible();
  await expect(page.getByTestId('outcome')).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText(/Slap shot/)).toBeVisible();
  expect(errors).toEqual([]);
});

test('input-lag calibration measures an offset and applies it', async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto('/');
  await page.getByRole('button', { name: 'Calibrate input lag' }).click();
  await page.getByRole('button', { name: 'Start' }).click();
  // Tap ~40 ms after each beat (first beat 800 ms after Start, every 600 ms).
  const t0 = Date.now();
  for (let k = 0; k < 12; k++) {
    const wait = 800 + k * 600 + 40 - (Date.now() - t0);
    if (wait > 0) await page.waitForTimeout(wait);
    await page.keyboard.press('Space');
  }
  await expect(page.getByText(/Measured offset: \d+ ms/)).toBeVisible({ timeout: 5000 });
  const ms = Number((await page.getByText(/Measured offset/).textContent())!.match(/(\d+) ms/)![1]);
  expect(ms).toBeGreaterThanOrEqual(10);
  expect(ms).toBeLessThanOrEqual(150);
  await page.getByRole('button', { name: 'Save' }).click();
  await page.getByRole('button', { name: 'Settings' }).click();
  await expect(page.getByText(`Input lag offset: ${ms} ms`)).toBeVisible();
  expect(errors).toEqual([]);
});

test('repeat drill replays the identical shot on N', async ({ page }) => {
  await page.goto('/');
  await openQuickSetup(page);
  await page.getByLabel('Mode', { exact: true }).selectOption('repeat');
  await page.getByRole('button', { name: 'Face a shot' }).click();
  const meta = page.getByTestId('result').locator('p').nth(1);
  await expect(page.getByTestId('outcome')).toBeVisible({ timeout: 20_000 });
  const first = await meta.textContent();
  const spot = page.getByTestId('result').getByText(/^(Spot|Headed)$/).locator('+ span'); // a blocked shot is Headed somewhere
  const firstSpot = await spot.textContent();
  await page.waitForTimeout(1300);
  await page.keyboard.press('n');
  await expect(page.getByText(/Shot 2/)).toBeVisible();
  await expect(page.getByTestId('outcome')).toBeVisible({ timeout: 20_000 });
  expect(await meta.textContent()).toBe(first);
  expect(await spot.textContent()).toBe(firstSpot);
});

test('shots are saved to history; stats show them and export CSV', async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto('/');
  await page.evaluate(() => localStorage.removeItem('goalie-sim-history'));
  await page.reload();
  await page.getByRole('button', { name: 'Face a shot' }).click();
  await expect(page.getByTestId('outcome')).toBeVisible({ timeout: 20_000 });
  await expect(page.getByTestId('result')).toContainText(/Range\d+ ft, \d+°/);
  await page.waitForTimeout(1300);
  await page.keyboard.press('n');
  await expect(page.getByTestId('outcome')).toBeVisible({ timeout: 20_000 });
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Main menu' }).click();
  await page.getByRole('button', { name: 'Stats and history' }).click();
  await expect(page.getByTestId('stats')).toBeVisible();
  await expect(page.getByTestId('stat-shots')).toHaveText('2');
  await expect(page.getByTestId('zone-map')).toBeVisible();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export CSV' }).click();
  const file = await download;
  expect(file.suggestedFilename()).toMatch(/^goalie-sim-\d{4}-\d{2}-\d{2}\.csv$/);
  // History survives a reload.
  await page.reload();
  await page.getByRole('button', { name: 'Stats and history' }).click();
  await expect(page.getByTestId('stat-shots')).toHaveText('2');
  await page.getByRole('button', { name: 'Clear history' }).click();
  await page.getByRole('button', { name: /Delete all 2 shots/ }).click();
  await expect(page.getByText(/No shots yet/)).toBeVisible();
  expect(errors).toEqual([]);
});

test('a goal says why it went in, and Stats offers the drill for it', async ({ page }) => {
  test.setTimeout(150_000);
  await page.goto('/');
  await page.getByRole('button', { name: 'Face a shot' }).click();
  // Nobody moves, so more than half of the shots go in, most of them for a reason that has a drill.
  const label = page.getByTestId('outcome');
  let reasons = '';
  for (let i = 0; i < 14 && !/position|no move/.test(reasons); i++) {
    await expect(label).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId('why')).toHaveCount((await label.innerText()) === 'GOAL' ? 1 : 0);
    reasons += (await page.getByTestId('why').allInnerTexts()).join('');
    await page.waitForTimeout(1300);
    await page.keyboard.press('n');
    await expect(label).toHaveCount(0);
  }
  expect(reasons).toMatch(/position|no move/);
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Main menu' }).click();
  await page.getByRole('button', { name: 'Stats and history' }).click();
  await expect(page.getByTestId('why-goals')).toContainText(/Out of position|Moved too late/);
  // The whole page fits the smallest phone.
  await page.setViewportSize({ width: 320, height: 568 });
  expect(await page.getByTestId('stats').evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(0);
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.getByTestId('why-goals').getByRole('button', { name: /^Practice: / }).click();
  await expect(page.getByText(/^(Angle and depth|Repeat drill)/).first()).toBeVisible();
});

test('the One-timer setup gives one-timers', async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto('/');
  await page.getByRole('button', { name: 'Shot setup' }).click();
  await page.getByRole('radio', { name: 'One-timer' }).or(page.getByRole('button', { name: 'One-timer' })).click();
  await page.getByRole('button', { name: 'Back' }).click();
  await page.getByRole('button', { name: 'Face a shot' }).click();
  const label = page.getByTestId('outcome');
  for (let i = 0; i < 3; i++) {
    await expect(label).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId('result')).toContainText('One-timer');
    await page.waitForTimeout(1300);
    await page.keyboard.press('n');
    await expect(label).toHaveCount(0);
  }
});

test('a new player starts at Junior and is offered an easier level after 10 shots with few saves', async ({ page }) => {
  test.setTimeout(150_000);
  await page.addInitScript(() => {
    if (localStorage.getItem('goalie-sim-history')) return;
    const goal = { t: Date.now(), session: 'a', mode: 'free', preset: 'slot', difficulty: 'junior', outcome: 'goal', scenario: {}, xg: 0.1, reactionMs: null, timeScale: 1, anticipation: 0, read: 'none', reason: null };
    localStorage.setItem('goalie-sim-history', JSON.stringify(Array.from({ length: 9 }, () => goal)));
  });
  await page.setViewportSize({ width: 390, height: 664 });
  await page.goto('/');
  await page.getByRole('button', { name: 'Face a shot' }).click();
  await expect(page.getByTestId('hud-shot')).toContainText('Junior');
  // The 10th shot on net brings the offer; a miss does not count.
  const label = page.getByTestId('outcome');
  for (let i = 0; i < 10; i++) {
    await expect(label).toBeVisible({ timeout: 20_000 });
    const onNet = ['SAVE', 'GOAL'].includes(await label.innerText());
    await expect(page.getByTestId('offer')).toHaveCount(onNet ? 1 : 0);
    if (onNet) break;
    await page.waitForTimeout(1300);
    await page.keyboard.press('n');
    await expect(label).toHaveCount(0);
  }
  await expect(page.getByTestId('offer')).toContainText(/^Last 10 at Junior: [01] saved\./);
  await page.waitForTimeout(1300);
  await page.getByRole('button', { name: 'Try Youth' }).click();
  await expect(page.getByTestId('hud-shot')).toContainText('Youth');
  await expect(page.getByTestId('offer')).toHaveCount(0);
});

test('Stats can show one difficulty at a time, and exports keep them all', async ({ page }) => {
  await page.addInitScript(() => {
    const shot = (difficulty: string, outcome: string) => ({ t: Date.now(), session: 'a', mode: 'free', preset: 'slot', difficulty, outcome, scenario: {}, shotType: 'wrist', traffic: 'none', distanceFt: 20, netY: 0, netZ: 1, xg: 0.1, reactionMs: null, timeScale: 1, anticipation: 0, read: 'none', reason: null });
    // 'hard' is how older records say Pro.
    localStorage.setItem('goalie-sim-history', JSON.stringify([shot('youth', 'save'), shot('youth', 'save'), shot('college', 'goal'), shot('hard', 'goal')]));
  });
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto('/');
  await page.getByRole('button', { name: 'Stats and history' }).click();
  await expect(page.getByTestId('stat-svpct')).toHaveText('.500');
  const level = page.getByRole('group', { name: 'Difficulty' });
  await expect(level.getByRole('button')).toHaveText(['All levels', 'Youth', 'College', 'Pro']); // only the ones played
  expect(await page.getByTestId('stats').evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(0);
  await level.getByRole('button', { name: 'Youth' }).click();
  await expect(page.getByTestId('stat-svpct')).toHaveText('1.000');
  await expect(page.getByTestId('stat-shots')).toHaveText('2');
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export JSON' }).click();
  expect(JSON.parse(await readFile((await (await download).path())!, 'utf8'))).toHaveLength(4);
  await page.getByRole('button', { name: 'Clear history' }).click();
  await page.getByRole('button', { name: 'Delete all 4 shots' }).click();
  await expect(page.getByText(/No shots yet/)).toBeVisible();
});
