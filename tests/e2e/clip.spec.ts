import { statSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';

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
