import { expect, test, type Page } from '@playwright/test';

// Mask view: the cage overlay shows on the goalie camera only, on phones, and on Low graphics.
const seed = (page: Page, settings: object) => page.addInitScript((s) => {
  if (!localStorage.getItem('goalie-sim')) localStorage.setItem('goalie-sim', JSON.stringify({ state: { settings: s }, version: 2 }));
}, settings);
const mask = (page: Page) => page.getByTestId('mask-view');
const dir = 'test-results/screens/';

test('mask view: shows on the goalie camera only', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seed(page, { maskView: true, liveCamera: 'firstPerson' });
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
    await seed(page, { maskView: true, liveCamera: 'firstPerson' });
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
  await seed(page, { maskView: true, quality: 'low', liveCamera: 'firstPerson' });
  await page.goto('/');
  await page.getByRole('button', { name: 'Face a shot' }).click();
  await expect(mask(page)).toBeVisible();
});

// Medium: the final pass softens the screen edges outside the clear oval. One paused frame is measured with Mask view
// off, then on (switched in Settings), so the content is identical. The DOM cage is hidden in the screenshot, so only
// the shader counts: the top-right corner (stands, outside the oval; the glove fills the top-left) is less sharp.
test('mask view: edge blur on Medium', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seed(page, { liveCamera: 'firstPerson' });
  await page.goto('/');
  await expect(page.locator('[class*="coverGone"]')).toBeAttached({ timeout: 30_000 }); // the arena is drawn: a busy machine needs longer
  await page.getByRole('button', { name: 'Face a shot' }).click();
  await page.waitForTimeout(600);
  await page.keyboard.press('Escape');
  const corner = async () => {
    await page.waitForTimeout(300);
    const png = await page.screenshot({ clip: { x: 1296, y: 160, width: 144, height: 180 }, style: '[data-testid="mask-view"] { display: none }' });
    return page.evaluate(async (b64) => {
      const img = new Image();
      img.src = 'data:image/png;base64,' + b64;
      await img.decode();
      const c = document.createElement('canvas');
      c.width = img.width; c.height = img.height;
      const g = c.getContext('2d')!;
      g.drawImage(img, 0, 0);
      const d = g.getImageData(0, 0, c.width, c.height).data;
      const luma = (i: number) => 0.2126 * d[i]! + 0.7152 * d[i + 1]! + 0.0722 * d[i + 2]!;
      // Mean neighbour difference over mean brightness: the edge darkening scales both, so only blur lowers it.
      let sum = 0, bright = 0;
      for (let y = 0; y < c.height; y++) for (let x = 0; x + 1 < c.width; x++) {
        const i = (y * c.width + x) * 4;
        sum += Math.abs(luma(i + 4) - luma(i)); bright += luma(i);
      }
      return sum / Math.max(1, bright);
    }, png.toString('base64'));
  };
  const off = await corner();
  await page.getByRole('button', { name: 'Settings' }).click();
  await page.getByText('Mask view', { exact: true }).locator('..').getByRole('button', { name: 'On', exact: true }).click();
  await page.getByRole('button', { name: 'Back', exact: true }).click(); // same pause screen as the "off" measure
  const on = await corner();
  // Blur on measures about 0.6-0.8 of off, depending on the shot; blur off measures about 1.1 (darkening is applied
  // before tone mapping), so 0.9 separates them with margin either side.
  expect(on).toBeLessThan(off * 0.9);
});
