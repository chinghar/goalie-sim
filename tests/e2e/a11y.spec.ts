import { expect, test, type Page } from '@playwright/test';

async function openControls(page: Page) {
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Settings' }).click();
  await page.getByRole('button', { name: 'Controls…' }).click();
  await expect(page.getByTestId('controls')).toBeVisible();
}
const keyRow = (page: Page, name: string) => page.getByTestId('controls-keys').getByRole('button', { name: new RegExp(`^${name}:`) });
const padRow = (page: Page, name: string) => page.getByTestId('controls-pad').getByRole('button', { name: new RegExp(`^${name}:`) });
async function backToPlay(page: Page) {
  await page.getByRole('button', { name: 'Back', exact: true }).click(); // to Settings
  await page.getByRole('button', { name: 'Back', exact: true }).click(); // to Pause
  await page.getByRole('button', { name: 'Resume' }).click();
}

test('remap: a rebound key works and the hints follow', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Face a shot' }).click();
  await expect(page.getByText(/Shot 1/)).toBeVisible();
  await openControls(page);
  await keyRow(page, 'Shuffle left').click();
  await page.keyboard.press('KeyJ');
  await expect(keyRow(page, 'Shuffle left')).toHaveText('Shuffle left: J');
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('goalie-sim')!).state.settings.a11y.keys.left);
  expect(saved).toEqual(['KeyJ']);
  await backToPlay(page);
  await expect(page.getByTestId('key-hints')).toContainText('J');
  await expect(page.getByTestId('key-hints')).not.toContainText('A D');

  // Tutorial: the shuffle step names J, and holding J completes it.
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Main menu' }).click();
  await page.getByRole('button', { name: /Controls tutorial/ }).click();
  await page.mouse.move(1000, 400);
  const tut = page.getByTestId('tutorial');
  await expect(tut).toContainText(/J \/ D to shuffle/);
  await page.keyboard.down('KeyJ');
  await expect(tut).toContainText('Controls 3 / 6', { timeout: 5000 });
  await page.keyboard.up('KeyJ');
});

test('remap: freed action warns, Escape is refused, reset restores', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Face a shot' }).click();
  await expect(page.getByText(/Shot 1/)).toBeVisible();
  await openControls(page);
  await padRow(page, 'Butterfly'); // pad list exists
  await keyRow(page, 'Butterfly').click();
  await page.keyboard.press('KeyA');
  await expect(keyRow(page, 'Shuffle left')).toHaveText('Shuffle left: No key');
  await keyRow(page, 'Butterfly').click();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('controls-msg')).toHaveText('Esc, Tab and Start are fixed. Pick another key.');
  await expect(keyRow(page, 'Butterfly')).toHaveText('Butterfly: Press a key…');
  await page.keyboard.press('KeyB');
  await expect(keyRow(page, 'Butterfly')).toHaveText('Butterfly: B');
  await keyRow(page, 'Butterfly').click();
  await page.keyboard.press('KeyA');
  await backToPlay(page);
  await expect(page.getByTestId('unbound-notice')).toContainText('No key for: Shuffle left');
  await expect(page.getByTestId('outcome')).toBeVisible({ timeout: 20_000 });
  await page.waitForTimeout(1300);
  await openControls(page);
  await page.getByRole('button', { name: 'Reset to defaults' }).click();
  await expect(keyRow(page, 'Shuffle left')).toHaveText('Shuffle left: A');
  await backToPlay(page);
  await expect(page.getByTestId('unbound-notice')).toHaveCount(0);
});

test('remap: gamepad button', async ({ page }) => {
  await page.addInitScript(() => {
    const pad = { buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })), axes: [0, 0, 0, 0] };
    (window as unknown as { __pad: typeof pad }).__pad = pad;
    navigator.getGamepads = () => [{ connected: true, id: 'test pad', index: 0, mapping: 'standard', ...pad } as unknown as Gamepad];
  });
  const press = (i: number, v: boolean) => page.evaluate(([i, v]) => { (window as unknown as { __pad: { buttons: { pressed: boolean }[] } }).__pad.buttons[i as number].pressed = v as boolean; }, [i, v]);
  await page.goto('/');
  await page.getByRole('button', { name: 'Face a shot' }).click();
  await expect(page.getByText(/Shot 1/)).toBeVisible();
  await openControls(page);
  await padRow(page, 'Next shot').click();
  await press(3, true);
  await expect(padRow(page, 'Next shot')).toHaveText('Next shot: Y');
  await press(3, false);
  await expect(padRow(page, 'Stand up')).toHaveText('Stand up: No button');
  await backToPlay(page);
  await expect(page.getByTestId('outcome')).toBeVisible({ timeout: 20_000 });
  await page.waitForTimeout(1300);
  await press(3, true);
  await expect(page.getByText(/Shot 2/)).toBeVisible();
  await press(3, false);
});

test('comfort: steady camera, wide view and vignette keep replays identical', async ({ page }) => {
  const errors: string[] = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(e.message));
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  await page.evaluate(() => {
    localStorage.setItem('goalie-sim', JSON.stringify({ state: { settings: { a11y: { fovDeg: 95, steadyCamera: true, vignette: true } } }, version: 1 }));
  });
  await page.reload();
  await page.getByRole('button', { name: 'Face a shot' }).click();
  await expect(page.getByText(/Shot 1/)).toBeVisible();
  await page.mouse.move(720, 500);
  // Shuffle side to side until the shot ends; the vignette fades in while moving.
  const outcome = page.getByTestId('outcome');
  const opacity = () => page.getByTestId('vignette').evaluate((el) => Number((el as HTMLElement).style.opacity));
  let shot = false;
  for (let i = 0; i < 40 && !(await outcome.isVisible()); i++) {
    const key = i % 2 ? 'KeyD' : 'KeyA';
    await page.keyboard.down(key);
    await page.waitForTimeout(250);
    if (!shot && (await opacity()) > 0) {
      await page.screenshot({ path: 'test-results/screens/a11y-vignette.png' });
      shot = true;
    }
    await page.keyboard.up(key);
  }
  expect(shot).toBe(true);
  await expect(outcome).toBeVisible({ timeout: 20_000 });
  const live = (await outcome.textContent())!.trim();
  await page.waitForTimeout(1300);
  await page.keyboard.press('r');
  await expect(page.getByTestId('replay-badge')).toBeVisible();
  await expect(page.getByTestId('replay-outcome')).toHaveText(`Replay: ${live}`, { timeout: 20_000 });
  await page.waitForTimeout(1300);
  await page.keyboard.press('n');
  await expect(page.getByText(/Shot 2/)).toBeVisible();
  expect(errors).toEqual([]);
});
