import { expect, test } from '@playwright/test';

type Box = { x: number; y: number; width: number; height: number };
const overlap = (a: Box, b: Box) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

test('crease radar: shown by default on desktop with no HUD or result overlap, toggles off in Settings and persists', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  await page.getByRole('button', { name: 'Face a shot' }).click();
  const radar = page.getByTestId('crease-radar');
  await expect(radar).toBeVisible();

  const hud = page.locator('[class*="hudTop"]');
  expect(overlap((await radar.boundingBox())!, (await hud.boundingBox())!)).toBe(false);

  await expect(page.getByTestId('outcome')).toBeVisible({ timeout: 25_000 });
  expect(overlap((await radar.boundingBox())!, (await page.getByTestId('result').boundingBox())!)).toBe(false);

  // Turn off in Settings and verify persistence.
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Settings' }).click();
  const row = page.locator('div', { hasText: /^Crease radar/ });
  await row.getByRole('button', { name: 'Off' }).click();
  await page.getByRole('button', { name: 'Back' }).click();
  await page.getByRole('button', { name: 'Resume' }).click();
  await expect(radar).toHaveCount(0);

  await page.reload();
  await page.getByRole('button', { name: 'Face a shot' }).click();
  await expect(radar).toHaveCount(0);
});

test('crease radar: fits cleanly on upright mobile without overlapping HUD or result', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  const page = await ctx.newPage();
  await page.goto('/');
  await page.getByRole('button', { name: 'Face a shot' }).click();
  const radar = page.getByTestId('crease-radar');
  await expect(radar).toBeVisible();
  const hud = page.locator('[class*="hudTop"]');
  expect(overlap((await radar.boundingBox())!, (await hud.boundingBox())!)).toBe(false);
  await expect(page.getByTestId('outcome')).toBeVisible({ timeout: 25_000 });
  expect(overlap((await radar.boundingBox())!, (await page.getByTestId('result').boundingBox())!)).toBe(false);
  await ctx.close();
});
