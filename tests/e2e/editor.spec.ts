import { expect, test } from '@playwright/test';

const dir = 'test-results/screens/';
test.use({ viewport: { width: 1440, height: 900 } });

test('scenario creator: edit, play, switch back, share by link', async ({ page, context }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/');
  await page.getByRole('button', { name: 'Scenario creator' }).click();
  await expect(page.getByTestId('editor')).toBeVisible();

  // Load the power play template and check the map shows its skaters.
  await page.getByLabel('Template').selectOption('preset:powerPlay');
  await expect(page.getByLabel('Play name')).toHaveValue('Power play');
  await expect(page.getByTestId('wp-W2-0')).toBeVisible();
  await page.screenshot({ path: dir + 'editor-powerplay.png' });

  // Drag a waypoint on the map.
  await page.getByRole('button', { name: 'W2', exact: true }).click();
  const before = await page.getByLabel('Waypoint 2 y').inputValue();
  const wp = (await page.getByTestId('wp-W2-1').boundingBox())!;
  await page.mouse.move(wp.x + wp.width / 2, wp.y + wp.height / 2);
  await page.mouse.down();
  await page.mouse.move(wp.x + wp.width / 2, wp.y + wp.height / 2 + 40, { steps: 5 });
  await page.mouse.up();
  await expect(page.getByLabel('Waypoint 2 y')).not.toHaveValue(before);

  // Add a fake, rename, and play it.
  await page.getByRole('button', { name: '+ Fake' }).click();
  await expect(page.getByLabel('Fake time')).toBeVisible();
  await page.getByLabel('Play name').fill('My power play');
  await page.getByRole('button', { name: /Play it/ }).click();
  await expect(page.getByText(/My power play · Medium · Shot 1/)).toBeVisible();
  await expect(page.getByTestId('outcome')).toBeVisible({ timeout: 20_000 });

  // Instant switch back with Tab: the edits are still there.
  await page.keyboard.press('Tab');
  await expect(page.getByTestId('editor')).toBeVisible();
  await expect(page.getByLabel('Play name')).toHaveValue('My power play');

  // Copy link, open it in a new page: the same play opens in the editor.
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.getByRole('button', { name: 'Copy link' }).click();
  const link = await page.getByLabel('Share link').inputValue();
  expect(link).toContain('#s=');
  const other = await context.newPage();
  await other.goto(link);
  await expect(other.getByTestId('editor')).toBeVisible();
  await expect(other.getByLabel('Play name')).toHaveValue('My power play');
  await expect(other.getByLabel('Fake time')).toBeVisible();
  // The hash is cleared after it is read.
  expect(new URL(other.url()).hash).toBe('');

  // A broken link shows a notice on the menu instead of failing.
  const broken = await context.newPage();
  await broken.goto('/#s=not-a-real-link');
  await expect(broken.getByRole('alert')).toContainText("Couldn't open the shared play");
  expect(errors).toEqual([]);
});

test('scenario creator: add a defender with a job, remix, save and reload', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Scenario creator' }).click();
  await page.getByLabel('Template').selectOption('blank');
  await page.getByRole('button', { name: '+ Defender' }).click();
  await page.getByLabel('Defender job').selectOption('block');
  await page.getByRole('button', { name: '+ Attacker' }).click();
  await page.getByLabel('May pass to').selectOption('A2');
  await expect(page.getByLabel('Pass chance')).toBeVisible();
  // Click the ice to add waypoints to the selected attacker.
  await page.getByText(/Click the ice to add waypoints/).click();
  const map = (await page.getByTestId('editor-map').boundingBox())!;
  await page.mouse.click(map.x + map.width * 0.7, map.y + map.height * 0.4);
  await expect(page.getByLabel('Waypoint 2 x')).toBeVisible();
  await page.getByRole('button', { name: 'Remix' }).click();
  await expect(page.getByLabel('Play name')).toHaveValue('New play (remix)');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('status')).toContainText('Saved');
  await page.screenshot({ path: dir + 'editor-blank-remix.png' });
  await page.reload();
  await page.getByRole('button', { name: 'Scenario creator' }).click();
  await page.getByLabel('Template').selectOption('saved:New play (remix)');
  await expect(page.getByLabel('Play name')).toHaveValue('New play (remix)');
  await expect(page.getByRole('alert')).toHaveCount(0);
});

test('scenario creator: describe a play in words, import shot locations and face them', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Scenario creator' }).click();
  await page.getByLabel('Describe a play').fill('one-timer from the left circle, slap shot, screened');
  await page.getByRole('button', { name: 'Build' }).click();
  await expect(page.getByRole('status')).toContainText('one-timer');
  await expect(page.getByLabel('Play name')).toHaveValue('One-timer');
  await page.screenshot({ path: dir + 'editor-described.png' });
  await page.getByLabel('Describe a play').fill('asdf qwerty');
  await page.getByRole('button', { name: 'Build' }).click();
  await expect(page.getByRole('status')).toContainText("Couldn't find");

  await page.getByLabel('Import shots').setInputFiles({
    name: 'shots.csv', mimeType: 'text/csv',
    buffer: Buffer.from('x,y,type,mph\n70,-12,wrist,75\n-64,15,slap,\n200,0,,\n'),
  });
  await expect(page.getByRole('status')).toContainText('Imported 2 shots (1 row skipped)');
  await page.screenshot({ path: dir + 'editor-describe-import.png' });
  await page.getByRole('button', { name: 'Face them' }).click();
  await expect(page.getByText(/Imported shots 1\/2/)).toBeVisible();
  await expect(page.getByTestId('outcome')).toBeVisible({ timeout: 20_000 });
  await page.waitForTimeout(1300);
  await page.keyboard.press('n');
  await expect(page.getByText(/Imported shots 2\/2/)).toBeVisible();
});
