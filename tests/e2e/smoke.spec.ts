import { expect, test, type Page } from '@playwright/test';

function collectErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(e.message));
  return errors;
}

test('loads with no console errors, one click to a shot, replay shows the same outcome', async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'Face a shot' })).toBeVisible();

  // Click 1 of at most 2: the shot starts.
  await page.getByRole('button', { name: 'Face a shot' }).click();
  await expect(page.getByText(/Shot 1/)).toBeVisible();
  await page.mouse.move(600, 500);
  await page.keyboard.down('Space'); // play the shot: drop into butterfly
  const outcome = page.getByTestId('outcome');
  await expect(outcome).toBeVisible({ timeout: 20_000 });
  await page.keyboard.up('Space');
  const live = (await outcome.textContent())!.trim();
  expect(['SAVE', 'GOAL', 'POST', 'CROSSBAR', 'MISS']).toContain(live);
  await expect(page.getByTestId('reaction')).not.toHaveText('');

  // Replay re-simulates from seed + scenario + input log.
  await page.waitForTimeout(1300);
  await page.keyboard.press('r');
  await expect(page.getByTestId('replay-badge')).toBeVisible();
  await expect(page.getByTestId('replay-outcome')).toHaveText(`Replay: ${live}`, { timeout: 20_000 });

  // Next shot starts with N.
  await page.waitForTimeout(1300);
  await page.keyboard.press('n');
  await expect(page.getByText(/Shot 2/)).toBeVisible();
  expect(errors).toEqual([]);
});

test('pause, settings and shot setup open and close without errors', async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto('/');
  await page.getByRole('button', { name: 'Face a shot' }).click();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('pause')).toBeVisible();
  await page.getByRole('button', { name: 'Settings' }).click();
  await expect(page.getByTestId('settings')).toBeVisible();
  await page.getByRole('button', { name: 'High' }).click();
  await page.getByRole('button', { name: 'Back' }).click();
  await page.getByRole('button', { name: 'Shot setup' }).click();
  await page.getByLabel('Shot type', { exact: true }).selectOption('slap');
  await page.getByRole('button', { name: 'Shoot it' }).click();
  await expect(page.getByText(/Shot 2/)).toBeVisible();
  await expect(page.getByTestId('outcome')).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText(/Slap shot/)).toBeVisible();
  expect(errors).toEqual([]);
});
