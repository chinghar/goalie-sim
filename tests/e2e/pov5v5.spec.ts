import { expect, test } from '@playwright/test';
import { openMode } from './menu';

const dir = 'test-results/screens/';

test('live camera: Behind goalie is default, hides Mask view, toggles with V, and shows standing + butterfly', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');

  // Behind goalie is default; enable Mask view to verify it stays hidden in Behind goalie.
  await page.getByRole('button', { name: 'Settings' }).click();
  await expect(page.getByText('Live camera', { exact: true }).locator('..').getByRole('button', { name: 'Behind goalie', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await page.getByText('Mask view', { exact: true }).locator('..').getByRole('button', { name: 'On', exact: true }).click();
  await page.getByRole('button', { name: 'Back', exact: true }).click();

  // Face a Slot shot: no bottom-left controls bar, Mask view hidden in Behind goalie; Settings icon pauses & opens Settings.
  await page.getByRole('button', { name: 'Face a shot' }).click();
  await expect(page.getByTestId('key-hints')).toHaveCount(0);
  await expect(page.getByTestId('mask-view')).toHaveCount(0);
  await expect(page.getByTestId('hud-settings')).toBeVisible();
  await page.waitForTimeout(700);
  await page.screenshot({ path: dir + 'pov-standing-1440.png' });

  // Clicking the small Settings icon pauses the game and opens Settings.
  await page.getByTestId('hud-settings').click();
  await expect(page.getByRole('heading', { name: 'Settings' })).toBeVisible();
  await page.getByRole('button', { name: 'Back', exact: true }).click();
  await page.getByRole('button', { name: 'Resume', exact: true }).click();

  // Drop into butterfly (Space) so pads & five-hole coverage are visible.
  await page.keyboard.down('Space');
  await page.waitForTimeout(350);
  await page.screenshot({ path: dir + 'pov-butterfly-1440.png' });
  await page.keyboard.up('Space');

  // Press V to switch to First person: Mask view appears immediately.
  await page.keyboard.press('KeyV');
  await expect(page.getByTestId('mask-view')).toBeVisible();
  // Press V again to switch back to Behind goalie.
  await page.keyboard.press('KeyV');
  await expect(page.getByTestId('mask-view')).toHaveCount(0);
  // The View button does the same and says which view is on. Space afterwards is butterfly, not another press.
  const view = page.getByTestId('view-button');
  await expect(view).toHaveText('View: Behind goalie (V)');
  await view.click();
  await expect(page.getByTestId('mask-view')).toBeVisible();
  await page.keyboard.press('Space');
  await expect(view).toHaveText('View: First person (V)');
  await view.click();

  await expect(page.getByTestId('outcome')).toBeVisible({ timeout: 25_000 });
  expect(errors).toEqual([]);
});

test('wraparound play runs cleanly in Behind goalie', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  await openMode(page, 'Scenario creator');
  await page.getByLabel('Template').selectOption('preset:wraparound');
  await page.getByRole('button', { name: /Play it/ }).click();
  await page.waitForTimeout(1800);
  await page.screenshot({ path: dir + 'pov-wraparound-1440.png' });
  await expect(page.getByTestId('outcome')).toBeVisible({ timeout: 25_000 });
  expect(errors).toEqual([]);
});

test('scenario creator draft does not hijack Free play; menu is organized', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  await page.screenshot({ path: dir + 'menu-1440.png' });

  // Load Wraparound in Scenario creator, then go back to menu and click Face a shot.
  await openMode(page, 'Scenario creator');
  await page.getByLabel('Template').selectOption('preset:wraparound');
  await page.getByRole('button', { name: 'Menu', exact: true }).click();
  await page.getByRole('button', { name: 'Face a shot' }).click();
  await expect(page.getByText(/Free play\/Slot\/Junior\/Shot 1/)).toBeVisible();
  expect(errors).toEqual([]);
});

test('situations: the score strip names the one you picked, and results use plain words', async ({ page }) => {
  await page.goto('/');
  await openMode(page, '5v4 Penalty kill');
  await expect(page.getByText(/^Free play\/5v4 Penalty kill\//)).toBeVisible();
  await expect(page.getByTestId('result')).toBeVisible({ timeout: 25_000 });
  await expect(page.getByTestId('result')).toContainText(/ from .+, on the power play/);
  await expect(page.getByTestId('result')).not.toContainText('PP_');
});

test.describe('phone', () => {
  test.use({ isMobile: true, hasTouch: true, viewport: { width: 390, height: 844 } });
  test('live camera: Behind goalie default on phone', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto('/');
    await page.screenshot({ path: dir + 'menu-390.png' });
    await page.getByRole('button', { name: 'Face a shot' }).click();
    await page.waitForTimeout(800);
    await page.screenshot({ path: dir + 'pov-standing-390.png' });
    const saved = () => page.evaluate(() => JSON.parse(localStorage.getItem('goalie-sim')!).state.settings.liveCamera);
    expect(await saved()).toBe('crease');
    await page.getByRole('button', { name: 'View', exact: true }).tap();
    expect(await saved()).toBe('firstPerson');
    await expect(page.getByTestId('outcome')).toBeVisible({ timeout: 25_000 });
    expect(errors).toEqual([]);
  });
});
