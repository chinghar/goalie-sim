import { expect, test } from '@playwright/test';
import { openMode } from './menu';

const dir = 'test-results/screens/';
test.use({ viewport: { width: 1440, height: 900 } });

test('real games: browse, brief, play a segment, result, leave mid-shot', async ({ page }) => {
  test.setTimeout(240_000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/');
  await openMode(page, 'Real games');
  await expect(page.getByTestId('realgames')).toBeVisible();
  await page.screenshot({ path: dir + 'realgames-list.png' });

  await page.getByRole('button', { name: 'Collections' }).click();
  await page.getByRole('button', { name: 'Penalty kills' }).click();
  const row = page.getByTestId('realgame-row').first();
  // Rows read as words, not codes or raw dates.
  await expect(row).toContainText(/[A-Z]{3} at [A-Z]{3}[A-Z][a-z]{2} \d{1,2}, \d{4} · .+ left\d+ shots? · Penalty kill · (Easy|Medium|Hard)/);
    await row.click();
  await expect(page.getByTestId('briefing')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Survive' })).toHaveAttribute('aria-pressed', 'true');
  await page.screenshot({ path: dir + 'realgames-briefing.png' });
  await page.getByRole('button', { name: 'Start', exact: true }).click();

  for (let i = 0; i < 20; i++) {
    await expect(page.getByTestId('scorebug')).toBeVisible();
    if (i === 0) await page.screenshot({ path: dir + 'realgames-scorebug.png' });
    await expect(page.getByTestId('outcome')).toBeVisible({ timeout: 20_000 });
    // The result names the real shooter, not the play's own "S".
    await expect(page.getByTestId('result')).toContainText(/(from|on) .+ — \S+/);
    await expect(page.getByTestId('result')).not.toContainText(/— (S|C|LW|RW|LD|RD)(Left|Right)-handed/);
    await page.getByRole('button', { name: /Next shot|See result/ }).click();
    await expect(page.getByTestId('outcome')).toBeHidden();
    await expect(page.getByTestId('scorebug').or(page.getByTestId('realgame-result'))).toBeVisible();
    if (await page.getByTestId('realgame-result').isVisible()) break;
  }
  await expect(page.getByTestId('realgame-result')).toContainText('Objective');
  await page.screenshot({ path: dir + 'realgames-result.png', fullPage: true });
  const link = page.getByRole('link', { name: 'Watch the real goal on NHL.com' }).first();
  if (await link.count()) {
    await expect(link).toHaveAttribute('href', /^https:\/\/nhl\.com\//);
    await expect(link).toHaveAttribute('target', '_blank');
  }

  const stored = () => page.evaluate(() => JSON.parse(localStorage.getItem('goalie-sim-realgames') ?? '{}') as Record<string, { first: unknown; best: unknown; current: unknown; started: unknown }>);
  const before = await stored();
  const key = Object.keys(before).find((k) => k.endsWith('|replay') && before[k]!.first !== null)!;
  expect(key).toBeTruthy();

  // Leaving mid-shot discards the run: the briefing opens cleanly again.
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByTestId('briefing')).toBeVisible();
  await page.getByRole('button', { name: 'Start', exact: true }).click();
  await expect(page.getByTestId('scorebug')).toBeVisible();
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Main menu' }).click();
  await openMode(page, 'Real games');
  await page.getByRole('button', { name: 'Collections' }).click();
  await page.getByRole('button', { name: 'Penalty kills' }).click();
  await page.getByTestId('realgame-row').first().click();
  await expect(page.getByTestId('briefing')).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);
  // The abandoned run left no trace: nothing in progress, first and best unchanged.
  const after = await stored();
  expect(after[key]).toEqual({ ...before[key], current: null, started: null });
  expect(errors).toEqual([]);
});

test('real games: the latest game reads in order, and rows say what sets them apart', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 664 });
  await page.goto('/');
  await openMode(page, 'Real games');
  const rows = page.getByTestId('realgame-row');
  await expect(rows.first()).toContainText(/\d+ ft (wrist shot|snap shot|slap shot|backhand).* · .+ allowed (no goals|\d+ goals?)$/);
  const texts = await rows.allTextContents();
  // Period, then time left counting down.
  const at = texts.map((t) => { const m = /· (1st|2nd|3rd) (\d+):(\d+) left/.exec(t)!; return ['1st', '2nd', '3rd'].indexOf(m[1]!) * 1200 + 1200 - Number(m[2]) * 60 - Number(m[3]); });
  expect(at.length).toBeGreaterThan(10);
  expect(at).toEqual([...at].sort((a, b) => a - b));
  expect(new Set(texts).size).toBe(texts.length);
  expect(await page.getByTestId('realgames').evaluate((e) => e.scrollWidth - e.clientWidth)).toBe(0);
});

test('real games: a whole game starts on beating the real goalie', async ({ page }) => {
  await page.goto('/');
  await openMode(page, 'Real games');
  await page.getByRole('button', { name: 'Goalie Gauntlet' }).click();
  await expect(page.getByText(/Showing the top 50 of \d+/)).toBeVisible();
  await page.getByTestId('realgame-row').first().click();
  await expect(page.getByRole('button', { name: 'Beat the real result' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByText('Allow fewer goals than the real goalie did.')).toBeVisible();
});

test('real games: the Live results table fits a phone', async ({ page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 390, height: 664 });
  await page.goto('/');
  await openMode(page, 'Real games');
  await page.getByRole('button', { name: 'Collections' }).click();
  await page.getByTestId('realgame-row').first().click();
  await page.getByRole('button', { name: 'Live', exact: true }).click();
  await page.getByRole('button', { name: 'Start', exact: true }).click();
  const result = page.getByTestId('realgame-result');
  for (let i = 0; i < 20 && !(await result.isVisible()); i++) {
    await expect(page.getByTestId('outcome')).toBeVisible({ timeout: 20_000 });
    await page.getByRole('button', { name: /Next shot|See result/ }).click();
    await expect(page.getByTestId('outcome')).toBeHidden();
    await expect(page.getByTestId('scorebug').or(result)).toBeVisible();
  }
  await expect(result).toBeVisible();
  expect(await result.evaluate((e) => e.scrollWidth - e.clientWidth)).toBe(0);
});
