import { statSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { openMode } from './menu';

// Clip export: Save clip records the replay as set, with a caption, and (on desktop) downloads a video file.
const NAME = /^goalie-sim-(save|goal|post|crossbar|miss)-\d{4}-\d{2}-\d{2}-\d{4}\.(webm|mp4)$/;
const seed = (page: Page, settings: object) => page.addInitScript((s) => {
  if (!localStorage.getItem('goalie-sim')) localStorage.setItem('goalie-sim', JSON.stringify({ state: { settings: s }, version: 1 }));
}, settings);
const toOutcome = async (page: Page) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Face a shot' }).click();
  await expect(page.getByTestId('outcome')).toBeVisible({ timeout: 25_000 });
};
const saveClip = async (page: Page) => {
  const download = page.waitForEvent('download', { timeout: 25_000 });
  await page.getByRole('button', { name: 'Save clip' }).click();
  await expect(page.getByTestId('clip-rec')).toBeVisible();
  const d = await download;
  expect(d.suggestedFilename()).toMatch(NAME);
  expect(statSync((await d.path())!).size).toBeGreaterThan(20_000);
  await expect(page.getByTestId('clip-rec')).toHaveCount(0);
  return d;
};

test('clip: saves a video file', async ({ page }) => {
  await toOutcome(page);
  await saveClip(page);
});

test('clip: Low quality', async ({ page }) => {
  await seed(page, { quality: 'low' });
  await toOutcome(page);
  await saveClip(page);
});

test('clip: during a replay, and twice', async ({ page }) => {
  await toOutcome(page);
  await page.waitForTimeout(1300); // replay is ready once the play settles, as in mask.spec.ts
  await page.keyboard.press('r');
  await expect(page.getByTestId('replay-badge')).toBeVisible();
  await saveClip(page);
  await saveClip(page);
});

test('clip: Esc discards', async ({ page }) => {
  await toOutcome(page);
  let downloads = 0;
  page.on('download', () => { downloads++; });
  await page.getByRole('button', { name: 'Save clip' }).click();
  await expect(page.getByTestId('clip-rec')).toBeVisible();
  await page.waitForTimeout(300);
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('clip-rec')).toHaveCount(0);
  await page.waitForTimeout(4000);
  expect(downloads).toBe(0);
});

test('clip: no button without MediaRecorder', async ({ page }) => {
  await page.addInitScript(() => { delete (window as { MediaRecorder?: unknown }).MediaRecorder; });
  await toOutcome(page);
  await expect(page.getByRole('button', { name: 'Replay' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Save clip' })).toHaveCount(0);
});

// Review fixes: count recorders and check none keeps running; a share sheet that needs a tap (as phones do).
const watchRecorders = (page: Page) => page.addInitScript(() => {
  const Real = window.MediaRecorder;
  const recs: MediaRecorder[] = [];
  (window as unknown as { __recs: MediaRecorder[] }).__recs = recs;
  window.MediaRecorder = class extends Real {
    constructor(...a: ConstructorParameters<typeof MediaRecorder>) { super(...a); recs.push(this); }
  } as typeof MediaRecorder;
});
const recorders = (page: Page) => page.evaluate(() => (window as unknown as { __recs: MediaRecorder[] }).__recs.map((r) => r.state));

test('clip: leaving for the shootout screen stops the recording', async ({ page }) => {
  await watchRecorders(page);
  await page.goto('/');
  await openMode(page, 'Daily Shootout');
  await page.getByRole('button', { name: 'Face the shot' }).click();
  await expect(page.getByTestId('outcome')).toBeVisible({ timeout: 20_000 });
  await page.getByRole('button', { name: 'Save clip' }).click();
  await expect(page.getByTestId('clip-rec')).toBeVisible();
  await expect.poll(() => recorders(page)).toEqual(['recording']);
  await page.getByRole('button', { name: /Back to shootout/ }).click();
  await expect.poll(() => recorders(page)).toEqual(['inactive']);
});

test('clip: a double click starts one recording', async ({ page }) => {
  await watchRecorders(page);
  await toOutcome(page);
  const download = page.waitForEvent('download', { timeout: 25_000 });
  await page.getByRole('button', { name: 'Save clip' }).dblclick();
  await download;
  expect(await recorders(page)).toEqual(['inactive']);
});

test('clip: share sheet opens from a tap', async ({ page }) => {
  await page.addInitScript(() => {
    const w = window as unknown as { __shared?: string };
    Object.defineProperty(navigator, 'canShare', { value: () => true });
    Object.defineProperty(navigator, 'share', {
      value: (d: { files: File[] }) => {
        if (!navigator.userActivation.isActive) return Promise.reject(new DOMException('no tap', 'NotAllowedError'));
        w.__shared = d.files[0].name;
        return Promise.resolve();
      },
    });
  });
  await toOutcome(page);
  await page.getByRole('button', { name: 'Save clip' }).click();
  await expect(page.getByTestId('clip-rec')).toBeVisible();
  await page.waitForTimeout(6000); // past the tap's activation window, as on a phone
  await page.getByRole('button', { name: 'Share clip' }).click({ timeout: 25_000 });
  await expect.poll(() => page.evaluate(() => (window as unknown as { __shared?: string }).__shared)).toMatch(NAME);
});
