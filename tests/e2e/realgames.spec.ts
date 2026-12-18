import { expect, test } from '@playwright/test';

const dir = 'test-results/screens/';
test.use({ viewport: { width: 1440, height: 900 } });

test('real games: browse, brief, play a segment, result, leave mid-shot', async ({ page }) => {
  test.setTimeout(240_000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/');
  await page.getByRole('button', { name: 'Real games' }).click();
  await expect(page.getByTestId('realgames')).toBeVisible();
  await page.screenshot({ path: dir + 'realgames-list.png' });

  await page.getByRole('button', { name: 'Collections' }).click();
  await page.getByRole('button', { name: 'Penalty kills' }).click();
  const row = page.getByTestId('realgame-row').first();
    await row.click();
  await expect(page.getByTestId('briefing')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Survive' })).toHaveAttribute('aria-pressed', 'true');
  await page.screenshot({ path: dir + 'realgames-briefing.png' });
  await page.getByRole('button', { name: 'Start', exact: true }).click();

  for (let i = 0; i < 20; i++) {
    await expect(page.getByTestId('scorebug')).toBeVisible();
    if (i === 0) await page.screenshot({ path: dir + 'realgames-scorebug.png' });
    await expect(page.getByTestId('outcome')).toBeVisible({ timeout: 20_000 });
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
  await page.getByRole('button', { name: 'Real games' }).click();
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
