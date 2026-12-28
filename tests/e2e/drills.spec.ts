import { expect, test, type Page } from '@playwright/test';
import { openMode, openQuickSetup } from './menu';

function collectErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(e.message));
  return errors;
}

async function start(page: Page, mode: string) {
  await page.goto('/');
  await openQuickSetup(page);
  await page.getByLabel('Mode', { exact: true }).selectOption(mode);
  await page.getByRole('button', { name: 'Face a shot' }).click();
  await page.mouse.move(720, 450);
}

test('shot reading: freezes at release, takes a guess, scores it', async ({ page }) => {
  const errors = collectErrors(page);
  await start(page, 'reading');
  await expect(page.getByTestId('read-prompt')).toBeVisible({ timeout: 20_000 });
  await page.getByTestId('read-prompt').locator('svg').click({ position: { x: 150, y: 110 } });
  await expect(page.getByTestId('outcome')).toBeVisible({ timeout: 20_000 });
  await expect(page.getByTestId('read-result')).toContainText(/ft from where it crossed|never reached/);
  await expect(page.getByTestId('guess-marker')).toBeVisible();
  await expect(page.getByText(/Shot reading · avg miss/)).toBeVisible();
  expect(errors).toEqual([]);
});

test('shot reading, blackout style: the view goes black until the result', async ({ page }) => {
  await page.goto('/');
  await openQuickSetup(page);
  await page.getByLabel('Mode', { exact: true }).selectOption('reading');
  await page.getByText('Black out the view at release').click();
  await page.getByRole('button', { name: 'Face a shot' }).click();
  await expect(page.getByTestId('read-prompt')).toBeVisible({ timeout: 20_000 });
  await expect(page.getByTestId('blackout')).toBeVisible();
  await page.getByTestId('read-prompt').locator('svg').click({ position: { x: 100, y: 60 } });
  await expect(page.getByTestId('outcome')).toBeVisible({ timeout: 20_000 });
  await expect(page.getByTestId('blackout')).toHaveCount(0);
});

test('pick the save: the goalie sets itself, the pick plays out', async ({ page }) => {
  const errors = collectErrors(page);
  await start(page, 'pick');
  await expect(page.getByTestId('pick-prompt')).toBeVisible({ timeout: 20_000 });
  await page.getByRole('button', { name: 'Butterfly' }).click();
  await expect(page.getByTestId('outcome')).toBeVisible({ timeout: 20_000 });
  await expect(page.getByTestId('pick-result')).toContainText('You picked: Butterfly.');
  await expect(page.getByTestId('reaction')).toHaveCount(0); // the pick is made with the shot stopped, so there is no reaction to time
  expect(errors).toEqual([]);
});

test('tracking and angle drills score each shot', async ({ page }) => {
  await start(page, 'tracking');
  await expect(page.getByTestId('outcome')).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText(/Cursor on the puck: \d+% of the time/)).toBeVisible();
  await expect(page.getByText(/Tracking through traffic · avg \d+% on the puck/)).toBeVisible();
  await start(page, 'angle');
  await expect(page.getByTestId('outcome')).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText(/Angle and depth · avg \d+\/100/)).toBeVisible();
  await expect(page.getByTestId('why')).toContainText(/^Position \d+\/100: .+\.$/);
});

test('warm-up routine runs 10 shots, then a summary', async ({ page }) => {
  test.setTimeout(150_000);
  const errors = collectErrors(page);
  await start(page, 'warmup');
  const shots = ['Slot/Youth', 'Slot/Youth', 'Point/Youth', 'Point/Junior', 'Slot/Junior', 'Slot/Junior', 'Point/College', 'One-timer/College', 'Breakaway/College', 'Slot/Pro'];
  for (let i = 1; i <= 10; i++) {
    await expect(page.getByText(new RegExp(`Warm-up routine ${i}/10`))).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId('hud-shot')).toContainText(shots[i - 1]); // the shot being faced, not the menu's setup
    await expect(page.getByTestId('outcome')).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId('hud-shot')).toContainText(`Warm-up routine ${i}/10`); // the count moves on with the next shot, not the result
    await expect(page.getByTestId('hud-shot')).not.toContainText('Shot'); // one count only
    if (i < 10) {
      await page.waitForTimeout(1300);
      await page.keyboard.press('n');
    }
  }
  await expect(page.getByTestId('drill-summary')).toBeVisible();
  await expect(page.getByTestId('drill-summary')).toContainText('(10 shots)');
  await expect(page.getByTestId('result').getByRole('button', { name: /^Next/ })).toHaveCount(0); // the summary's buttons lead on
  await page.getByRole('button', { name: 'Run it again' }).click();
  await expect(page.getByText(/Warm-up routine 1\/10/)).toBeVisible();
  expect(errors).toEqual([]);
});

test('a finished routine does not follow you into another mode', async ({ page }) => {
  test.setTimeout(150_000);
  await start(page, 'warmup');
  for (let i = 1; i <= 10; i++) {
    await expect(page.getByText(new RegExp(`Warm-up routine ${i}/10`))).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId('outcome')).toBeVisible({ timeout: 20_000 });
    if (i < 10) {
      await page.waitForTimeout(1300);
      await page.keyboard.press('n');
    }
  }
  await page.getByTestId('drill-summary').getByRole('button', { name: 'Main menu' }).click();
  await openMode(page, 'Challenge a friend');
  await expect(page.getByTestId('outcome')).toBeVisible({ timeout: 25_000 });
  await expect(page.getByTestId('drill-summary')).toHaveCount(0);
});
