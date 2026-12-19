import { expect, test, type Page } from '@playwright/test';

// Shooter levels: a Level row on the main menu and in Settings, saved, and named in the HUD when not Pro.
const levelRow = (page: Page) => page.getByText('Level', { exact: true }).locator('..');
const hud = (page: Page) => page.getByText(/^Free play ·/);

test('level: menu row saves and the HUD shows it', async ({ page }) => {
  await page.goto('/');
  await levelRow(page).getByRole('button', { name: 'Youth', exact: true }).click();
  await page.reload();
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('goalie-sim') ?? '{}').state?.settings?.level)).toBe('youth');
  await page.getByRole('button', { name: 'Face a shot' }).click();
  await expect(hud(page)).toContainText('Youth');
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Settings' }).click();
  await expect(levelRow(page).getByRole('button', { name: 'Youth', exact: true })).toHaveAttribute('aria-pressed', 'true');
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
    const row = (await levelRow(page).boundingBox())!;
    expect(row.x + row.width).toBeLessThanOrEqual(390);
    expect(face.y + face.height).toBeLessThanOrEqual(844);
    await page.screenshot({ path: 'test-results/screens/level-menu-phone.png' });
  });
});
