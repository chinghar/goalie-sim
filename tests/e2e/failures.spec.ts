import { expect, test, type Page } from '@playwright/test';

// What a player sees when their browser or connection lets the game down: never a blank page.

test('a file that does not arrive shows a way back, and reloading works', async ({ page }) => {
  await page.route(/\/StatsScreen-[^/]*\.js/, (r) => r.abort(), { times: 1 });
  await page.goto('/');
  await page.getByRole('button', { name: 'Stats and history' }).click();
  await expect(page.getByRole('alert')).toContainText('The game stopped');
  await page.getByRole('button', { name: 'Reload' }).click();
  await page.getByRole('button', { name: 'Stats and history' }).click();
  await expect(page.getByRole('heading', { name: 'Stats and history' })).toBeVisible();
});

test('without 3D graphics the page says what is missing', async ({ page }) => {
  await page.addInitScript(() => {
    const real = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, type: string, ...rest: unknown[]) {
      return type.startsWith('webgl') ? null : (real as (...a: unknown[]) => unknown).call(this, type, ...rest);
    } as typeof real;
  });
  await page.goto('/');
  await expect(page.getByRole('alert')).toContainText('WebGL');
});

test('no sound and full storage: a shot still plays', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.addInitScript(() => {
    Reflect.deleteProperty(window, 'AudioContext');
    Storage.prototype.setItem = () => { throw new DOMException('full', 'QuotaExceededError'); };
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Face a shot' }).click();
  await expect(page.getByTestId('outcome')).toBeVisible({ timeout: 40_000 });
  expect(errors).toEqual([]);
});

test('a damaged save does not stop the game from opening', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('goalie-sim', '{"state":{"settings":{"quality":"ultra","mode":7,"preset":null,"a11y":3},"setup":{"release":"x"}},"version":4}'));
  await page.goto('/');
  await page.getByRole('button', { name: 'Face a shot' }).click();
  await expect(page.getByTestId('outcome')).toBeVisible({ timeout: 40_000 });
});

const saved = (page: Page) => page.evaluate(() => (JSON.parse(localStorage.getItem('goalie-sim') ?? '{}') as { state?: { settings?: { quality: string; paced: boolean } } }).state?.settings);

test('a computer too slow for Medium gets Low once, and Medium stays if the player picks it again', async ({ page }) => {
  await page.addInitScript(() => {
    const raf = window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame = (f) => raf(() => { setTimeout(() => raf(f), 50); });
  });
  await page.goto('/');
  await expect(page.getByTestId('menu').getByRole('alert')).toContainText('Graphics are set to Low');
  expect(await saved(page)).toMatchObject({ quality: 'low', paced: true });
  await page.getByRole('button', { name: 'Settings' }).click();
  await page.getByRole('button', { name: 'Medium', exact: true }).click();
  await page.reload();
  await expect(page.locator('[class*="coverGone"]')).toBeAttached();
  await page.waitForTimeout(4000);
  expect(await saved(page)).toMatchObject({ quality: 'medium', paced: true });
});

test('a computer fast enough for Medium keeps it', async ({ page }) => {
  await page.goto('/');
  await expect.poll(() => saved(page), { timeout: 15_000 }).toMatchObject({ quality: 'medium', paced: true });
});
