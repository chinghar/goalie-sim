import { expect, test } from '@playwright/test';

const dir = 'test-results/screens/';

test('live camera: Crease view persists, hides Mask view, and renders 5v5 slot shot', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');

  // Toggle Crease view and Mask view in Settings.
  await page.getByRole('button', { name: 'Settings' }).click();
  await page.getByText('Live camera', { exact: true }).locator('..').getByRole('button', { name: 'Crease view', exact: true }).click();
  await page.getByText('Mask view', { exact: true }).locator('..').getByRole('button', { name: 'On', exact: true }).click();
  await page.getByRole('button', { name: 'Back', exact: true }).click();

  // Persists across reload.
  await page.reload();
  await page.getByRole('button', { name: 'Settings' }).click();
  await expect(page.getByText('Live camera', { exact: true }).locator('..').getByRole('button', { name: 'Crease view', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Back', exact: true }).click();

  // Face a Slot shot: Mask view stays hidden in Crease view.
  await page.getByRole('button', { name: 'Face a shot' }).click();
  await expect(page.getByTestId('mask-view')).toHaveCount(0);
  await page.waitForTimeout(850);
  await page.screenshot({ path: dir + 'pov-crease-1440.png' });
  await expect(page.getByTestId('outcome')).toBeVisible({ timeout: 25_000 });
  expect(errors).toEqual([]);
});

test('wraparound play runs cleanly in Crease view', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.addInitScript(() => {
    if (!localStorage.getItem('goalie-sim')) {
      localStorage.setItem('goalie-sim', JSON.stringify({ state: { settings: { liveCamera: 'crease' } }, version: 1 }));
    }
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Scenario creator' }).click();
  await page.getByLabel('Template').selectOption('preset:wraparound');
  await page.getByRole('button', { name: /Play it/ }).click();
  await page.waitForTimeout(1800);
  await page.screenshot({ path: dir + 'pov-wraparound-1440.png' });
  await expect(page.getByTestId('outcome')).toBeVisible({ timeout: 25_000 });
  expect(errors).toEqual([]);
});

test.describe('phone', () => {
  test.use({ isMobile: true, hasTouch: true, viewport: { width: 390, height: 844 } });
  test('live camera: Crease view on phone', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.addInitScript(() => {
      if (!localStorage.getItem('goalie-sim')) {
        localStorage.setItem('goalie-sim', JSON.stringify({ state: { settings: { liveCamera: 'crease' } }, version: 1 }));
      }
    });
    await page.goto('/');
    await page.getByRole('button', { name: 'Face a shot' }).click();
    await page.waitForTimeout(850);
    await page.screenshot({ path: dir + 'pov-crease-390.png' });
    await expect(page.getByTestId('outcome')).toBeVisible({ timeout: 25_000 });
    expect(errors).toEqual([]);
  });
});
