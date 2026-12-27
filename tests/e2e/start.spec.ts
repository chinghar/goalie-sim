import { expect, test, type Page } from '@playwright/test';
import { openMode } from './menu';

const count = (page: Page) => page.getByTestId('start-count');

test('the first shot is counted in: play waits, then starts by itself', async ({ page }) => {
  await page.goto('/');
  const t0 = Date.now();
  await page.getByRole('button', { name: 'Face a shot' }).click();
  await expect(count(page)).toContainText('3');
  await expect(page.getByRole('status').filter({ hasText: 'Get ready' })).toHaveCount(1);
  // Nobody moves while it counts: the radar, which draws the shooter and the puck, stays the same.
  const radar = () => page.getByTestId('crease-radar').innerHTML();
  const still = await radar();
  await page.waitForTimeout(1200);
  expect(await radar()).toBe(still);
  await expect(count(page)).toHaveCount(0);
  expect(Date.now() - t0).toBeGreaterThan(3500);
  await expect(page.getByTestId('outcome')).toBeVisible({ timeout: 30_000 });
  // The next shot comes at once.
  await page.keyboard.press('KeyN');
  await expect(page.getByTestId('outcome')).toHaveCount(0);
  await page.waitForTimeout(1300);
  await expect(count(page)).toHaveCount(0);
});

test('Space or a click skips the count, and the press that started the game does not', async ({ page }) => {
  await page.goto('/');
  const face = page.getByRole('button', { name: 'Face a shot' });
  await face.focus();
  await page.keyboard.press('Enter');
  await expect(count(page)).toContainText('3');
  await page.keyboard.press('Space');
  await expect(count(page)).toHaveCount(0);
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: /menu/i }).first().click();
  await face.click();
  await expect(count(page)).toContainText('3');
  await page.mouse.click(700, 450);
  await expect(count(page)).toHaveCount(0);
});

test('pausing restarts the count, and leaving during it goes back to a working menu', async ({ page }) => {
  await page.goto('/');
  await openMode(page, 'Full game');
  await page.locator('dialog [data-primary]').click();
  await expect(count(page)).toContainText('2');
  await page.keyboard.press('Escape');
  await expect(count(page)).toHaveCount(0);
  await page.waitForTimeout(1500);
  await page.keyboard.press('Escape');
  await expect(count(page)).toContainText('3');
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: /menu/i }).first().click();
  await expect(count(page)).toHaveCount(0);
  await page.getByRole('button', { name: /^Continue/ }).click();
  // Straight out again while the menu is still fading.
  await expect(page.getByTestId('crease-radar')).toBeVisible();
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: /menu/i }).first().click();
  await expect(page.getByRole('button', { name: /^Continue/ })).toBeVisible();
  await page.getByRole('button', { name: /^Continue/ }).click();
  await expect(count(page)).toContainText('3');
});

test('a shot in progress is not settled by the shootout screen fading out', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-18T12:00:00Z'));
  await page.goto('/');
  await openMode(page, 'Daily Shootout');
  await page.getByRole('button', { name: 'Face the shot' }).click();
  await expect(count(page)).toContainText('2');
  const rec = await page.evaluate(() => JSON.parse(localStorage.getItem('goalie-sim-shootout')!)['2026-12-18']);
  expect(rec.mine).toEqual([]);
  expect(rec.started).not.toBeNull();
});
