import { expect, test, type Page } from '@playwright/test';

// "Full right": a goalie who catches with the right hand.
const hand = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem('goalie-sim') ?? '{}').state?.settings?.catches as string | undefined);
const row = (page: Page) => page.getByText('Catching hand', { exact: true }).locator('..');

test('full right: the setting is kept after a reload, and the result names the glove side on the right', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Settings' }).click();
  await expect(row(page).getByRole('button', { name: 'Left' })).toHaveAttribute('aria-pressed', 'true');
  await row(page).getByRole('button', { name: 'Right' }).click();
  await expect(page.getByTestId('settings')).toContainText('glove on your right hand');
  await page.reload();
  expect(await hand(page)).toBe('R');
  await page.getByRole('button', { name: 'Settings' }).click();
  await expect(row(page).getByRole('button', { name: 'Right' })).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Face a shot' }).click();
  await expect(page.getByTestId('result')).toBeVisible({ timeout: 45_000 });
  const net = page.getByTestId('result').getByRole('img', { name: /^Net/ });
  const glove = (await net.getByText('glove').boundingBox())!, blocker = (await net.getByText('blocker').boundingBox())!;
  expect(glove.x).toBeGreaterThan(blocker.x);
  const kept = await page.evaluate(() => JSON.stringify({ ...localStorage }));
  expect(kept).toContain('\\"goalieCatches\\":\\"R\\"'); // with the shot's record
});

test('full right: a damaged setting falls back to left', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('goalie-sim', JSON.stringify({ state: { settings: { catches: 'both' } }, version: 4 })));
  await page.goto('/');
  await page.getByRole('button', { name: 'Settings' }).click();
  await expect(row(page).getByRole('button', { name: 'Left' })).toHaveAttribute('aria-pressed', 'true');
});
