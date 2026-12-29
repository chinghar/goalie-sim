import { expect, test } from '@playwright/test';
import { openMode } from './menu';

const dir = 'test-results/screens/';
test.use({ viewport: { width: 1440, height: 900 } });

test('daily shootout: face every shot, share, guess, practice, archive', async ({ page }) => {
  test.setTimeout(180_000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.clock.setFixedTime(new Date('2026-12-18T12:00:00Z'));
  await page.goto('/');
  await openMode(page, 'Daily Shootout');
  await expect(page.getByText(/Daily Shootout #2/)).toBeVisible();
  await expect(page.getByText(/Next one in 12:00:00/)).toBeVisible();
  await expect(page.getByTestId('scouting')).toBeVisible();
  await page.screenshot({ path: dir + 'shootout-start.png' });

  let note = '';
  for (let i = 0; i < 14 && (await page.getByRole('button', { name: 'Face the shot' }).isVisible()); i++) {
    const shooter = (await page.getByTestId('scouting').locator('b').first().innerText()).replace(/^#\d+ /, '');
    await page.getByRole('button', { name: 'Face the shot' }).click();
    await expect(page.getByText(/Daily Shootout \/ One attempt/)).toBeVisible();
    // The round, the shooter named on the scouting card and the score are on screen while you face the shot.
    await expect(page.getByTestId('shootout-turn')).toHaveText(new RegExp(`^(Round|SD) \\d · ${shooter} · You \\d+–\\d+$`));
    if (i === 0) await page.screenshot({ path: dir + 'shootout-shot.png' });
    await expect(page.getByTestId('outcome')).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId('result')).toContainText(shooter);
    note = (await page.getByTestId('shootout-note').allInnerTexts()).join('');
    const score = (await page.getByTestId('shootout-turn').innerText()).match(/You (\d+)–(\d+)$/)!;
    await page.getByRole('button', { name: /Back to shootout/ }).click();
    await expect(page.getByTestId('rounds')).toBeVisible();
    await expect(page.getByText(`Score: your team ${score[1]}, them ${score[2]}.`)).toBeVisible();
  }
  await expect(page.getByTestId('final')).toBeVisible();
  expect(note).toMatch(/(You win|You lose|Tied) \d+–\d+\.$/); // the last shot's result says how it ended
  const share = await page.getByTestId('share').innerText();
  expect(share).toMatch(/Daily Shootout #2/);
  expect(share).toMatch(/[🧤🚨⬜]/u);
  await page.screenshot({ path: dir + 'shootout-final.png', fullPage: true });

  // Guess the game: the answer is revealed after a pick.
  await page.locator('[data-testid="shootout"] h3', { hasText: 'Guess the game' }).locator('+ div button').first().click();
  await expect(page.getByTestId('guess-result')).toContainText('It was');

  // Practice is open now and is not recorded.
  const before = (await page.getByTestId('rounds').textContent()) ?? '';
  await page.getByRole('button', { name: /^Round 1:/ }).click();
  await expect(page.getByText(/Daily Shootout \/ Practice/)).toBeVisible();
  await expect(page.getByTestId('outcome')).toBeVisible({ timeout: 20_000 });
  await page.keyboard.press('KeyN');
  await expect(page.getByTestId('rounds')).toHaveText(before);

  // The archive opens yesterday's shootout, which is not played yet.
  await page.getByRole('button', { name: '2026-12-17' }).click();
  await expect(page.getByText(/Daily Shootout #1/)).toBeVisible();
  await expect(page.getByText(/Archive: 2026-12-17/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Face the shot' })).toBeVisible();
  expect(errors).toEqual([]);
});

test('daily shootout: reloading mid-shot counts as a goal', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-19T12:00:00Z'));
  await page.goto('/');
  await openMode(page, 'Daily Shootout');
  await page.getByRole('button', { name: 'Face the shot' }).click();
  await expect(page.getByText(/Daily Shootout \/ One attempt/)).toBeVisible();
  await page.reload();
  await openMode(page, 'Daily Shootout');
  await expect(page.getByTestId('rounds').getByRole('row', { name: /^You in goal/ })).toContainText(/goalGoal$/); // the first round, and nothing after it
});

test('daily shootout: an archive shot comes back to its own day', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-18T12:00:00Z'));
  await page.goto('/');
  await openMode(page, 'Daily Shootout');
  await page.getByRole('button', { name: '2026-12-17' }).click();
  await page.getByRole('button', { name: 'Face the shot' }).click();
  await expect(page.getByTestId('outcome')).toBeVisible({ timeout: 25_000 });
  await page.getByRole('button', { name: /Back to shootout/ }).click();
  await expect(page.getByText(/Archive: 2026-12-17/)).toBeVisible();

  // Today is untouched, and the menu opens on today again.
  await page.getByTestId('shootout').getByRole('button', { name: 'Menu' }).click();
  await openMode(page, 'Daily Shootout');
  await expect(page.getByText(/Daily Shootout #2/)).toBeVisible();
  const days = await page.evaluate(() => Object.keys(JSON.parse(localStorage.getItem('goalie-sim-shootout') ?? '{}') as object));
  expect(days).toEqual(['2026-12-17']);
});
