import { expect, test, type Page } from '@playwright/test';

// Gear designer: Settings > Gear… picks a preset or a colour per slot, saves it, and the goalie wears it.
const dir = 'test-results/screens/';
const openGear = async (page: Page) => {
  await page.getByRole('button', { name: 'Settings' }).click();
  await page.getByRole('button', { name: 'Gear…' }).click();
  await expect(page.getByRole('heading', { name: 'Gear' })).toBeVisible();
};
const saved = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem('goalie-sim') ?? '{}').state?.settings?.gear);

test('gear: presets and swatches save', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  await openGear(page);
  await page.getByRole('button', { name: 'Midnight' }).click();
  await expect(page.getByTestId('gear-preview').locator('[data-slot="main"]').first()).toHaveAttribute('fill', '#22252a');
  await page.getByRole('group', { name: 'Main colour' }).getByRole('button', { name: 'White' }).click();
  await expect(page.getByRole('group', { name: 'Main colour' }).getByRole('button', { name: 'White' })).toHaveAttribute('aria-pressed', 'true');
  await page.screenshot({ path: dir + 'gear-panel.png' });
  await page.getByRole('button', { name: 'Back', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Gear…' })).toBeVisible(); // back in Settings
  await page.reload();
  expect(await saved(page)).toMatchObject({ main: 'white', trim: 'silver', accent: 'teal', padStyle: 'stripes' });
});

// One paused frame from the goalie's eyes, measured in Classic and then in Midnight: the glove turns dark.
test('gear: colours show on the goalie', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.addInitScript(() => {
    if (!localStorage.getItem('goalie-sim')) localStorage.setItem('goalie-sim', JSON.stringify({ state: { settings: { liveCamera: 'firstPerson' } }, version: 4 }));
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Face a shot' }).click();
  await page.waitForTimeout(600);
  await page.keyboard.press('Escape');
  const brightness = async () => {
    await page.waitForTimeout(300);
    const png = await page.screenshot({ clip: { x: 280, y: 540, width: 200, height: 170 } });
    return page.evaluate(async (b64) => {
      const img = new Image();
      img.src = 'data:image/png;base64,' + b64;
      await img.decode();
      const c = document.createElement('canvas');
      c.width = img.width; c.height = img.height;
      const g = c.getContext('2d')!;
      g.drawImage(img, 0, 0);
      const d = g.getImageData(0, 0, c.width, c.height).data;
      let sum = 0;
      for (let i = 0; i < d.length; i += 4) sum += 0.2126 * d[i]! + 0.7152 * d[i + 1]! + 0.0722 * d[i + 2]!;
      return sum / (d.length / 4);
    }, png.toString('base64'));
  };
  const classic = await brightness();
  await page.getByRole('button', { name: 'Settings' }).click();
  await page.getByRole('button', { name: 'Gear…' }).click();
  await page.getByRole('button', { name: 'Midnight' }).click();
  await page.getByRole('button', { name: 'Back', exact: true }).click();
  await page.getByRole('button', { name: 'Back', exact: true }).click(); // Settings -> the same pause screen
  const midnight = await brightness();
  await page.screenshot({ path: dir + 'gear-midnight-play.png' });
  expect(classic - midnight).toBeGreaterThan(20);
});

test.describe('phone', () => {
  test.use({ isMobile: true, hasTouch: true, viewport: { width: 390, height: 844 } });
  test('gear: panel fits a phone', async ({ page }) => {
    await page.goto('/');
    await openGear(page);
    for (const size of [{ width: 390, height: 844 }, { width: 844, height: 390 }]) {
      await page.setViewportSize(size);
      await page.waitForTimeout(200);
      const box = (await page.getByTestId('gear-panel').boundingBox())!;
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.y).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(size.width);
      expect(box.y + box.height).toBeLessThanOrEqual(size.height);
      await page.screenshot({ path: dir + `gear-phone-${size.width}.png` });
    }
  });
});
