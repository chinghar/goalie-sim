import { expect, test, type Page } from '@playwright/test';

// Mask view: the cage overlay shows on the goalie camera only, on phones, and on Low graphics.
const seed = (page: Page, settings: object) => page.addInitScript((s) => {
  if (!localStorage.getItem('goalie-sim')) localStorage.setItem('goalie-sim', JSON.stringify({ state: { settings: s }, version: 1 }));
}, settings);
const mask = (page: Page) => page.getByTestId('mask-view');
const dir = 'test-results/screens/';

test('mask view: shows on the goalie camera only', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seed(page, { maskView: true });
  await page.goto('/');
  await expect(mask(page)).toHaveCount(0);
  await page.getByRole('button', { name: 'Face a shot' }).click();
  await expect(mask(page)).toBeVisible();
  await page.waitForTimeout(800);
  await page.screenshot({ path: dir + 'mask-1440.png' });
  await expect(page.getByTestId('outcome')).toBeVisible({ timeout: 25_000 });
  await page.waitForTimeout(1300); // replay is ready once the play settles, as in a11y.spec.ts
  await page.keyboard.press('r');
  await expect(page.getByTestId('replay-badge')).toBeVisible();
  await page.keyboard.press('Digit2');
  await expect(mask(page)).toHaveCount(0);
  await page.keyboard.press('Digit1');
  await expect(mask(page)).toBeVisible();
});

test.describe('phone', () => {
  test.use({ isMobile: true, hasTouch: true, viewport: { width: 390, height: 844 } });
  test('mask view: phone', async ({ page }) => {
    await seed(page, { maskView: true });
    await page.goto('/');
    await page.getByRole('button', { name: 'Face a shot' }).click();
    await expect(mask(page)).toBeVisible();
    await page.waitForTimeout(800);
    await page.screenshot({ path: dir + 'mask-phone-upright.png' });
    await expect(page.getByTestId('outcome')).toBeVisible({ timeout: 25_000 });
    await page.setViewportSize({ width: 844, height: 390 });
    await page.waitForTimeout(300);
    await page.screenshot({ path: dir + 'mask-phone-sideways.png' });
  });
});

test('mask view: Low graphics', async ({ page }) => {
  await seed(page, { maskView: true, quality: 'low' });
  await page.goto('/');
  await page.getByRole('button', { name: 'Face a shot' }).click();
  await expect(mask(page)).toBeVisible();
});
