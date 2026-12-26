import { expect, test } from '@playwright/test';

// Trackpad aim: off by default; turning it on shows the reach slider, and both values persist.
test('trackpad aim: setting shows the reach slider and persists', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto('/');
  await page.getByRole('button', { name: 'Settings' }).click();
  await page.getByRole('button', { name: 'Mouse / Touch' }).click(); // trackpad aim applies to manual hands only
  await expect(page.getByText('For laptop trackpads: a short swipe reaches the whole net.')).toBeVisible();
  const reach = page.getByRole('slider', { name: 'Trackpad reach' });
  await expect(reach).toHaveCount(0);
  const row = page.locator('div', { has: page.getByText('Trackpad aim', { exact: true }) }).last();
  await row.getByRole('button', { name: 'On' }).click();
  await expect(reach).toBeVisible();
  await expect(page.getByText('Trackpad reach: 50%')).toBeVisible();
  await reach.fill('35');
  await expect(page.getByText('Trackpad reach: 35%')).toBeVisible();
  await page.reload();
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('goalie-sim')!).state.settings);
  expect(saved.trackpadAim).toBe(true);
  expect(saved.trackpadReach).toBeCloseTo(0.35, 6);
  expect(errors).toEqual([]);
});
