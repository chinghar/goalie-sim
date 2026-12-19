import { expect, test, type Page } from '@playwright/test';

// Phone layout: the result, hints and touch controls keep the net and shooter clear; desktop is unchanged.
type Box = { x: number; y: number; width: number; height: number };
const overlap = (a: Box, b: Box) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

async function faceShot(page: Page) {
  await page.goto('/');
  await page.getByRole('button', { name: 'Face a shot' }).click();
}
async function waitResult(page: Page) {
  await expect(page.getByTestId('outcome')).toBeVisible({ timeout: 25_000 });
  return (await page.getByTestId('result').boundingBox())!;
}
const label = (page: Page) => page.locator('[class*="hudTop"]');
// The touch layer itself is 0 px tall, so check its Pause button.
const pads = (page: Page) => page.getByTestId('touch-controls').getByText('Pause', { exact: true });
const hint = (page: Page) => page.getByText('Drag on the view to move the glove and blocker');

test.describe('phone', () => {
  test.use({ isMobile: true, hasTouch: true, viewport: { width: 390, height: 844 } });

  test('upright phone: result sheet keeps the net and shooter clear', async ({ page }) => {
    await faceShot(page);
    await expect(hint(page)).toBeVisible();
    expect(overlap((await hint(page).boundingBox())!, (await label(page).boundingBox())!)).toBe(false);
    const r = await waitResult(page);
    expect(r.y).toBeGreaterThan(844 * 0.5);
    expect(r.y + r.height).toBeLessThanOrEqual(844);
    await expect(pads(page)).toBeHidden();
    await page.screenshot({ path: 'test-results/screens/phone-upright-result.png' });
  });

  test('sideways phone: result fits, hint clear of the label', async ({ page }) => {
    await page.setViewportSize({ width: 844, height: 390 });
    await faceShot(page);
    await expect(hint(page)).toBeVisible();
    expect(overlap((await hint(page).boundingBox())!, (await label(page).boundingBox())!)).toBe(false);
    const r = await waitResult(page);
    expect(r.y + r.height).toBeLessThanOrEqual(390);
    expect(r.x).toBeGreaterThanOrEqual(844 * 0.5);
    expect(r.y + r.height).toBeLessThanOrEqual((await pads(page).boundingBox())!.y); // clear of the touch buttons
    await page.screenshot({ path: 'test-results/screens/phone-sideways-result.png' });
  });

  test('rotate mid-result', async ({ page }) => {
    await faceShot(page);
    await waitResult(page);
    await expect(pads(page)).toBeHidden();
    await page.setViewportSize({ width: 844, height: 390 });
    await expect(pads(page)).toBeVisible();
    const r = (await page.getByTestId('result').boundingBox())!;
    expect(r.x).toBeGreaterThanOrEqual(844 * 0.5);
    expect(r.y + r.height).toBeLessThanOrEqual((await pads(page).boundingBox())!.y);
  });

  test('settings fit on a phone', async ({ page }) => {
    for (const [w, h] of [[390, 844], [844, 390]] as const) {
      await page.setViewportSize({ width: w, height: h });
      await page.goto('/');
      await page.getByRole('button', { name: 'Settings' }).click();
      const p = (await page.getByRole('heading', { name: 'Settings' }).locator('..').boundingBox())!;
      expect(p.y).toBeGreaterThanOrEqual(0);
      expect(p.y + p.height).toBeLessThanOrEqual(h);
      expect(p.x + p.width).toBeLessThanOrEqual(w);
    }
  });
});

test('desktop and laptop unchanged', async ({ page }) => {
  for (const [w, h] of [[1440, 900], [1280, 720]] as const) {
    await page.setViewportSize({ width: w, height: h });
    await faceShot(page);
    const r = await waitResult(page);
    expect(w - (r.x + r.width)).toBeLessThanOrEqual(20);
    expect(Math.abs(r.width - 270)).toBeLessThanOrEqual(2);
  }
});
