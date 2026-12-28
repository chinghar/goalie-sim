import { expect, test } from '@playwright/test';
import { openMode } from './menu';

const dir = 'test-results/screens/';
test.use({ viewport: { width: 1440, height: 900 } });

test('scenario creator: edit, play, switch back, share by link', async ({ page, context }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/');
  await openMode(page, 'Scenario creator');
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
  await expect(page.getByText(/My power play\/Junior\/Shot 1/)).toBeVisible();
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
  await openMode(page, 'Scenario creator');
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
  await openMode(page, 'Scenario creator');
  await page.getByLabel('Template').selectOption('saved:New play (remix)');
  await expect(page.getByLabel('Play name')).toHaveValue('New play (remix)');
  await expect(page.getByRole('alert')).toHaveCount(0);
});

test('scenario creator: describe a play in words, import shot locations and face them', async ({ page }) => {
  await page.goto('/');
  await openMode(page, 'Scenario creator');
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

test('scenario creator: undo and redo, typing numbers, and watching the play', async ({ page }) => {
  await page.goto('/');
  await openMode(page, 'Scenario creator');
  const undo = page.getByRole('button', { name: 'Undo' }), redo = page.getByRole('button', { name: 'Redo' });
  const name = page.getByLabel('Play name'), x = page.getByLabel('Waypoint 2 x'), y = page.getByLabel('Waypoint 2 y');
  await expect(undo).toBeDisabled();

  // A box can be emptied and typed over, minus sign and decimals included.
  await x.click();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.type('-5.5');
  await expect(x).toHaveValue('-5.5');
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.press('Backspace');
  await expect(x).toHaveValue('');
  await page.keyboard.type('58');
  await page.keyboard.press('Tab');
  await expect(x).toHaveValue('58');
  await y.fill('');
  await y.blur();
  await expect(y).toHaveValue('-12'); // left empty: the old number stays

  // All of that typing is one step. A drag is one step too.
  await undo.click();
  await expect(x).toHaveValue('62');
  await expect(undo).toBeDisabled();
  await redo.click();
  await expect(x).toHaveValue('58');
  const dot = (await page.getByTestId('wp-A1-1').boundingBox())!;
  await page.mouse.move(dot.x + dot.width / 2, dot.y + dot.height / 2);
  await page.mouse.down();
  await page.mouse.move(dot.x + 60, dot.y + 60, { steps: 8 });
  await page.mouse.up();
  await expect(x).not.toHaveValue('58');
  await page.keyboard.press('ControlOrMeta+z');
  await expect(x).toHaveValue('58');
  await expect(y).toHaveValue('-12');
  await page.keyboard.press('ControlOrMeta+Shift+z');
  await expect(x).not.toHaveValue('58');

  // Loading another play is no longer the end of this one, even after facing it.
  await name.fill('Mine');
  await page.getByLabel('Template').selectOption('blank');
  await expect(page.getByTestId('skater-panel')).toBeVisible();
  await page.getByRole('button', { name: /Play it/ }).click();
  await expect(page.getByText(/New play\/Junior\/Shot 1/)).toBeVisible();
  await page.keyboard.press('Tab');
  await undo.click();
  await expect(name).toHaveValue('Mine');

  // A described play also sets the shot. Undo puts both back.
  const shotType = () => page.evaluate(() => JSON.parse(localStorage.getItem('goalie-sim') ?? '{}').state?.setup?.shotType as string);
  await page.getByLabel('Describe a play').fill('one-timer from the left circle, slap shot');
  await page.getByRole('button', { name: 'Build' }).click();
  await expect(name).toHaveValue('One-timer');
  expect(await shotType()).toBe('slap');
  await undo.click();
  await expect(name).toHaveValue('Mine');
  expect(await shotType()).toBe('auto');

  // The play moves by itself up to the shot, then can be watched again.
  const time = page.getByLabel('Preview time');
  await page.getByRole('button', { name: 'Watch the play' }).click();
  await expect(page.getByRole('button', { name: 'Stop' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Watch the play' })).toBeVisible({ timeout: 6000 });
  expect(Number(await time.inputValue())).toBeGreaterThan(1.5);
});

test.describe('scenario creator on a phone', () => {
  test.use({ isMobile: true, hasTouch: true });
  for (const [width, height] of [[320, 568], [390, 664], [750, 342]] as const) {
    test(`${width}x${height}: a finger near a dot moves it, and messages are in view`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await page.goto('/');
      await openMode(page, 'Scenario creator');
      const map = page.getByTestId('editor-map'), x = page.getByLabel('Waypoint 2 x'), y = page.getByLabel('Waypoint 2 y');
      const dot = (await page.getByTestId('wp-A1-1').boundingBox())!;
      const at = (dx: number, dy: number) => ({ pointerId: 4, pointerType: 'touch', isPrimary: true, bubbles: true, clientX: dot.x + dot.width / 2 + dx, clientY: dot.y + dot.height / 2 + dy });
      // A tap 15 px off selects and moves nothing.
      await map.dispatchEvent('pointerdown', at(-6, 14));
      await map.dispatchEvent('pointerup', at(-6, 14));
      await expect(page.getByRole('button', { name: 'Undo' })).toBeDisabled();
      // A drag from there moves the dot by as much as the finger moved: it doesn't jump under it.
      const ftPerPx = await map.evaluate((e) => 1 / (e as unknown as SVGSVGElement).getScreenCTM()!.a);
      await map.dispatchEvent('pointerdown', at(-6, 14));
      for (const d of [5, 15, 30]) await map.dispatchEvent('pointermove', at(-6 - d, 14));
      await map.dispatchEvent('pointerup', at(-36, 14));
      expect(Math.abs(Number(await x.inputValue()) - (62 - 30 * ftPerPx))).toBeLessThan(0.3);
      expect(Math.abs(Number(await y.inputValue()) + 12)).toBeLessThan(0.3);

      await page.getByRole('button', { name: 'Save', exact: true }).tap();
      const said = page.getByTestId('editor').getByRole('status');
      await expect(said).toContainText('Saved');
      await expect(said).toBeInViewport({ ratio: 1 });
      await page.getByRole('button', { name: 'Close message' }).tap();
      await expect(said).toHaveCount(0);
      await page.getByLabel('Describe a play').fill('asdf qwerty');
      await page.getByRole('button', { name: 'Build' }).tap();
      await expect(said).toContainText("Couldn't find");
      await expect(said).toBeInViewport({ ratio: 1 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
    });
  }
});
