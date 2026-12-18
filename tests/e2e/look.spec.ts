import { expect, test, type Page } from '@playwright/test';

// Broadcast look: screenshots per quality tier (test-results/screens/look-*), Low isolation, live quality switching.
const dir = 'test-results/screens/';
const QUALITIES = ['low', 'medium', 'high'] as const;

function collectErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  return errors;
}

async function setQuality(page: Page, quality: string) {
  await page.goto('/');
  await page.evaluate((q) => {
    localStorage.setItem('goalie-sim', JSON.stringify({ state: { settings: { quality: q, difficulty: 'medium', preset: 'slot' } }, version: 1 }));
  }, quality);
  await page.reload();
}

for (const quality of QUALITIES) {
  test(`look screenshots: ${quality}`, async ({ page }) => {
    test.setTimeout(180_000);
    const errors = collectErrors(page);
    await setQuality(page, quality);
    await page.getByRole('button', { name: 'Face a shot' }).click();
    await page.mouse.move(720, 450);
    await page.waitForTimeout(2200);
    await page.screenshot({ path: dir + `look-${quality}-firstperson.png` });
    await expect(page.getByTestId('outcome')).toBeVisible({ timeout: 20_000 });
    await page.waitForTimeout(1300);
    await page.keyboard.press('r');
    await page.keyboard.press('3');
    await page.waitForTimeout(1500);
    await page.screenshot({ path: dir + `look-${quality}-replay.png` });

    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Main menu' }).click();
    await page.getByRole('button', { name: 'Real games' }).click();
    await page.getByRole('button', { name: 'Collections' }).click();
    await page.getByRole('button', { name: 'Penalty kills' }).click();
    await page.getByTestId('realgame-row').first().click();
    await page.getByRole('button', { name: 'Start', exact: true }).click();
    await expect(page.getByTestId('scorebug')).toBeVisible();
    await page.mouse.move(720, 450);
    await page.waitForTimeout(1500);
    await page.screenshot({ path: dir + `look-${quality}-scorebug.png` });
    expect(errors).toEqual([]);
  });
}

test('Low never requests the broadcast chunk', async ({ page }) => {
  const urls: string[] = [];
  page.on('request', (r) => urls.push(r.url()));
  await setQuality(page, 'low');
  await page.getByRole('button', { name: 'Face a shot' }).click();
  await expect(page.getByTestId('outcome')).toBeVisible({ timeout: 20_000 });
  expect(urls.filter((u) => u.includes('BroadcastStage'))).toEqual([]);
  // Positive control: Medium does request the chunk, so a rename can't make the check above vacuous.
  await setQuality(page, 'medium');
  await expect(page.locator('canvas')).toBeVisible();
  await expect.poll(() => urls.some((u) => u.includes('BroadcastStage'))).toBe(true);
});

test('a failed broadcast chunk falls back to the Low scene, app stays up', async ({ page }) => {
  test.setTimeout(90_000);
  await page.route('**/*BroadcastStage*', (r) => r.abort());
  await setQuality(page, 'medium');
  await page.getByRole('button', { name: 'Face a shot' }).click();
  await expect(page.locator('canvas')).toBeVisible();
  await expect(page.getByTestId('outcome')).toBeVisible({ timeout: 25_000 });
  await expect(page.locator('#root')).not.toBeEmpty();
});

test('switching quality during play: no errors, a shot still completes', async ({ page }) => {
  test.setTimeout(120_000);
  const errors = collectErrors(page);
  await setQuality(page, 'low');
  await page.getByRole('button', { name: 'Face a shot' }).click();
  for (const name of ['High', 'Medium']) {
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Settings' }).click();
    await page.getByRole('button', { name, exact: true }).first().click();
    await page.getByRole('button', { name: 'Back' }).click();
    await page.getByRole('button', { name: 'Shot setup' }).click();
    await page.getByRole('button', { name: 'Shoot it' }).click();
    await page.waitForTimeout(800);
  }
  await expect(page.getByTestId('outcome')).toBeVisible({ timeout: 25_000 });
  expect(errors).toEqual([]);
});
