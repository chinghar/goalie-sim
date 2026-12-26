import { expect, test, type Page } from '@playwright/test';
import { openQuickSetup } from './menu';

// Shooter levels: the Level choice was removed from the menu and Settings (part 24), so free play is always Pro.
const levelRow = (page: Page) => page.getByText('Level', { exact: true });
const hud = (page: Page) => page.getByText(/^Free play\//);

test('level: a level saved by an older version becomes Pro, and no Level row shows', async ({ page }) => {
  await page.addInitScript(() => {
    if (!localStorage.getItem('goalie-sim')) localStorage.setItem('goalie-sim', JSON.stringify({ state: { settings: { level: 'youth' } }, version: 2 }));
  });
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'Face a shot' })).toBeVisible();
  await expect(levelRow(page)).toHaveCount(0);
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('goalie-sim') ?? '{}').state?.settings?.level)).toBe('pro');
  await page.getByRole('button', { name: 'Settings' }).click();
  await expect(page.getByTestId('settings')).toBeVisible();
  await expect(levelRow(page)).toHaveCount(0);
});

test('level: Pro shows no level in the HUD', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Face a shot' }).click();
  await expect(hud(page)).toBeVisible();
  await expect(hud(page)).not.toContainText('Pro');
  await expect(hud(page)).not.toContainText('Youth');
});

test.describe('phone', () => {
  test.use({ isMobile: true, hasTouch: true, viewport: { width: 390, height: 844 } });
  test('level: main menu still fits a phone', async ({ page }) => {
    await page.goto('/');
    const face = (await page.getByRole('button', { name: 'Face a shot' }).boundingBox())!;
    await openQuickSetup(page);
    const row = (await page.getByText('Difficulty', { exact: true }).locator('..').boundingBox())!;
    expect(row.x + row.width).toBeLessThanOrEqual(390);
    expect(face.y + face.height).toBeLessThanOrEqual(844);
    await page.screenshot({ path: 'test-results/screens/level-menu-phone.png' });
  });
});
