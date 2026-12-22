import { expect, test, type Page } from '@playwright/test';

const outcome = (page: Page) => expect(page.getByTestId('outcome')).toBeVisible({ timeout: 25_000 });

test('embed: Copy embed in Editor, play embedded scenario, Try again, Replay', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.goto('/');
  await page.getByRole('button', { name: 'Scenario creator' }).click();
  await page.getByRole('button', { name: 'Copy embed' }).click();
  await expect(page.getByText('Embed code copied.')).toBeVisible();
  const html = await page.evaluate(() => navigator.clipboard.readText());
  expect(html).toMatch(/^<iframe src="[^"]+\?embed=1#s=[^"]+"[^>]*><\/iframe>$/);
  const src = html.match(/src="([^"]+)"/)![1]!;

  // Open the embedded URL: no main menu, plays straight into the shot.
  await page.goto(src);
  await expect(page.getByRole('button', { name: 'Face a shot' })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Open in Goalie Sim' })).toBeVisible();
  await expect(page.getByRole('button', { name: /Edit play/ })).toHaveCount(0);

  // Esc and Tab are blocked in embed mode.
  await page.keyboard.press('Escape');
  await page.keyboard.press('Tab');
  await page.waitForTimeout(200);
  await expect(page.getByTestId('pause')).toHaveCount(0);
  await expect(page.getByTestId('editor')).toHaveCount(0);

  await outcome(page);
  await expect(page.getByRole('button', { name: 'Save clip' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^Try again/ })).toBeVisible();

  // Replay works in embed mode (wait for the shot to finish settling).
  await page.waitForTimeout(1300);
  await page.getByRole('button', { name: /^Replay/ }).click();
  await expect(page.getByTestId('replay-badge')).toBeVisible();

  // Try again faces another shot.
  await page.getByRole('button', { name: /^Try again/ }).click();
  await outcome(page);

  // Embed shots are not saved to shot history.
  const hist = await page.evaluate(() => localStorage.getItem('goalie-sim-history'));
  expect(hist).toBeNull();
});

test('embed: damaged or missing hash shows an error card without HUD', async ({ page }) => {
  await page.goto('/?embed=1#s=%%%');
  await expect(page.getByTestId('embed-error')).toContainText("Couldn't open the embedded scenario: the link is damaged.");
  await expect(page.getByRole('link', { name: 'Open Goalie Sim' })).toBeVisible();
  await expect(page.getByTestId('key-hints')).toHaveCount(0);
  await page.goto('/?embed=1');
  await expect(page.getByTestId('embed-error')).toContainText("Couldn't open the embedded scenario: no scenario in the link.");
});

test('embed: persisted pick mode does not leak drill text into embed results', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('goalie-sim', JSON.stringify({ state: { settings: { mode: 'pick' } }, version: 1 }));
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Scenario creator' }).click();
  await page.getByRole('button', { name: 'Copy embed' }).click();
  const html = await page.getByLabel('Share link').inputValue();
  const src = html.match(/src="([^"]+)"/)![1]!;
  await page.goto(src);
  await outcome(page);
  await expect(page.getByTestId('result')).not.toContainText('You picked:');
});
