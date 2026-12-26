import { expect, test, type Page } from '@playwright/test';
import { openMode } from './menu';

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
    localStorage.setItem('goalie-sim', JSON.stringify({ state: { settings: { quality: q, difficulty: 'college', preset: 'slot' } }, version: 1 }));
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
    await openMode(page, 'Real games');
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

// Skating motion (stage 1): skaters mid-stride in a real game, first person then a replay camera.
test('skating screenshots: medium', async ({ page }) => {
  test.setTimeout(180_000);
  const errors = collectErrors(page);
  await setQuality(page, 'medium');
  await openMode(page, 'Real games');
  await page.getByRole('button', { name: 'Collections' }).click();
  await page.getByRole('button', { name: 'Penalty kills' }).click();
  await page.getByTestId('realgame-row').first().click();
  await page.getByRole('button', { name: 'Start', exact: true }).click();
  await page.mouse.move(720, 450);
  let last = 0;
  for (const [i, at] of [500, 900, 1300].entries()) {
    await page.waitForTimeout(at - last);
    last = at;
    await page.screenshot({ path: dir + `skating-medium-fp-${i + 1}.png` });
  }
  await expect(page.getByTestId('outcome')).toBeVisible({ timeout: 25_000 });
  await page.waitForTimeout(1300); // replay opens once the sim is done, a moment after the outcome shows
  await page.keyboard.press('r');
  await page.keyboard.press('3');
  await page.waitForTimeout(600);
  await page.screenshot({ path: dir + 'skating-medium-replay-1.png' });
  await page.waitForTimeout(600);
  await page.screenshot({ path: dir + 'skating-medium-replay-2.png' });

  // Other skaters (Skater path): the power play template, attackers and defenders skating in.
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Main menu' }).click();
  await openMode(page, 'Scenario creator');
  await page.getByLabel('Template').selectOption('preset:powerPlay');
  await page.getByRole('button', { name: /Play it/ }).click();
  await page.mouse.move(720, 450);
  await page.waitForTimeout(900);
  await page.screenshot({ path: dir + 'skating-medium-skaters-1.png' });
  await page.waitForTimeout(300);
  await page.screenshot({ path: dir + 'skating-medium-skaters-2.png' });
  expect(errors).toEqual([]);
});

// Skating motion (stage 2): a defender skating backward to the shot lane (live at 0.25x), then the carrier turning
// behind the net (replay, shooter camera, 0.5x).
test('skating screenshots: medium stage 2', async ({ page }) => {
  test.setTimeout(180_000);
  const errors = collectErrors(page);
  await page.goto('/');
  await page.evaluate(() => {
    localStorage.setItem('goalie-sim', JSON.stringify({ state: { settings: { quality: 'medium', difficulty: 'college', preset: 'slot', timeScale: 0.25 } }, version: 1 }));
  });
  await page.reload();
  const play = async (template: string) => {
    await openMode(page, 'Scenario creator');
    await page.getByLabel('Template').selectOption(template);
    await page.getByRole('button', { name: /Play it/ }).click();
    await page.mouse.move(720, 450);
  };
  const shots = async (name: string, times: number[]) => {
    let last = 0;
    for (const [i, at] of times.entries()) {
      await page.waitForTimeout(at - last);
      last = at;
      await page.screenshot({ path: dir + `skating-medium-stage2-${name}-${i + 1}.png` });
    }
  };
  await play('preset:twoOnOne'); // the defender backs in from the slot in the first 0.5 s of play
  await shots('backward', [400, 900, 1400]);
  await expect(page.getByTestId('outcome')).toBeVisible({ timeout: 25_000 });
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Main menu' }).click();
  await play('preset:wraparound');
  await expect(page.getByTestId('outcome')).toBeVisible({ timeout: 40_000 });
  // At 0.25x the replay opens a few seconds after the outcome. It starts 1.5 s before release; the turn is the last 0.5 s.
  await expect(async () => {
    await page.keyboard.press('r');
    await expect(page.getByRole('button', { name: '0.5x', exact: true })).toBeVisible({ timeout: 1000 });
  }).toPass({ timeout: 30_000 });
  await page.keyboard.press('2');
  await page.getByRole('button', { name: '0.5x', exact: true }).click();
  await shots('turn', [1900, 2300, 2700]);
  expect(errors).toEqual([]);
});

test('Low never requests the broadcast chunk', async ({ page }) => {
  const urls: string[] = [];
  page.on('request', (r) => {
    if (r.isNavigationRequest()) urls.length = 0; // setQuality opens the default (Medium) page first: only the last page counts
    urls.push(r.url());
  });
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

test('arena presets: screenshots, mid-shot switch', async ({ page }) => {
  test.setTimeout(150_000);
  const errors = collectErrors(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await setQuality(page, 'medium');
  const shots: Buffer[] = [];
  for (const [id, name] of [['pro', 'Pro'], ['barn', 'Barn'], ['practice', 'Practice'], ['night', 'Night']] as const) {
    await page.getByRole('button', { name: shots.length ? 'Next' : 'Face a shot' }).first().click();
    // Switch while the shot is under way: the arena swaps at once and the shot still finishes.
    await page.waitForTimeout(400);
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Settings' }).click();
    await page.getByText('Arena', { exact: true }).locator('..').getByRole('button', { name, exact: true }).click();
    await page.getByRole('button', { name: 'Back', exact: true }).click();
    await page.getByRole('button', { name: 'Resume' }).click();
    await expect(page.getByTestId('outcome')).toBeVisible({ timeout: 25_000 });
    await page.waitForTimeout(1500);
    shots.push(await page.screenshot({ path: dir + `arena-${id}.png`, clip: { x: 0, y: 0, width: 1440, height: 380 } }));
  }
  // Mean colour of the upper view (stands, roof, boards): every pair of arenas differs clearly, not just by shot timing.
  const means = await Promise.all(shots.map((png) => page.evaluate(async (b64) => {
    const img = new Image();
    img.src = 'data:image/png;base64,' + b64;
    await img.decode();
    const c = document.createElement('canvas');
    c.width = img.width; c.height = img.height;
    const g = c.getContext('2d')!;
    g.drawImage(img, 0, 0);
    const d = g.getImageData(0, 0, c.width, c.height).data;
    const m = [0, 0, 0];
    for (let i = 0; i < d.length; i += 4) { m[0] += d[i]!; m[1] += d[i + 1]!; m[2] += d[i + 2]!; }
    return m.map((v) => v / (d.length / 4));
  }, png.toString('base64'))));
  const dist = (a: number[], b: number[]) => Math.abs(a[0]! - b[0]!) + Math.abs(a[1]! - b[1]!) + Math.abs(a[2]! - b[2]!);
  for (let i = 0; i < means.length; i++) for (let j = i + 1; j < means.length; j++) expect(dist(means[i]!, means[j]!), `arenas ${i} and ${j}`).toBeGreaterThan(6);
  expect(errors).toEqual([]);
});
