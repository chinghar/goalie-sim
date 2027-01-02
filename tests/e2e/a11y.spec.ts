import { expect, test, type Page } from '@playwright/test';
import { openMode, openQuickSetup } from './menu';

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
  await expect(page.getByTestId('key-hints')).toHaveCount(0);

  // Tutorial: the shuffle step names J, and holding J completes it.
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Main menu' }).click();
  await openMode(page, 'Controls tutorial');
  const tut = page.getByTestId('tutorial');
  await expect(tut).toContainText('Hold J to slide left. Then hold D');
  await expect(tut.locator('kbd').first()).toHaveText('J');
  await page.keyboard.press('KeyA', { delay: 250 }); // no longer a control
  await page.keyboard.press('KeyD', { delay: 250 });
  await page.waitForTimeout(400);
  await expect(tut).not.toContainText('Got it');
  await page.keyboard.press('KeyJ', { delay: 250 });
  await expect(tut).toContainText('Got it');
  await expect(tut).toContainText('Step 2 of 14', { timeout: 5000 });
});

test('remap: freed action warns, Escape is refused, reset restores', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Face a shot' }).click();
  await expect(page.getByText(/Shot 1/)).toBeVisible();
  await openControls(page);
  await padRow(page, 'Butterfly'); // pad list exists
  await keyRow(page, 'Butterfly').click();
  await page.keyboard.press('KeyQ');
  await expect(keyRow(page, 'Left post seal')).toHaveText('Left post seal: No key');
  await keyRow(page, 'Butterfly').click();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('controls-msg')).toHaveText('Esc, Tab and Start are fixed. Pick another key.');
  await expect(keyRow(page, 'Butterfly')).toHaveText('Butterfly: Press a key…');
  await page.keyboard.press('KeyB');
  await expect(keyRow(page, 'Butterfly')).toHaveText('Butterfly: B');
  await keyRow(page, 'Butterfly').click();
  await page.keyboard.press('KeyQ');
  await backToPlay(page);
  await expect(page.getByTestId('unbound-notice')).toContainText('No key for: Left post seal');
  await page.screenshot({ path: 'test-results/screens/a11y-unbound-notice.png' });
  await expect(page.getByTestId('outcome')).toBeVisible({ timeout: 20_000 });
  await page.waitForTimeout(1300);
  await openControls(page);
  await page.getByRole('button', { name: 'Reset to defaults' }).click();
  await expect(keyRow(page, 'Shuffle left')).toHaveText('Shuffle left: A / ←');
  await expect(keyRow(page, 'Left post seal')).toHaveText('Left post seal: Q');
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

test('captions: shown only when on', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  await page.getByRole('button', { name: 'Face a shot' }).click();
  await page.mouse.move(720, 450);
  const caps = page.getByTestId('captions');
  let seen = false;
  const outcome = page.getByTestId('outcome');
  for (let i = 0; i < 400 && !(await outcome.isVisible()); i++) {
    seen ||= (await caps.count()) > 0;
    await page.waitForTimeout(50);
  }
  expect(seen).toBe(false);
  await page.waitForTimeout(1300);
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Settings' }).click();
  await page.getByText('Captions', { exact: true }).locator('..').getByRole('button', { name: 'On' }).click();
  await page.getByRole('button', { name: 'Back', exact: true }).click();
  await page.getByRole('button', { name: 'Resume' }).click();
  await page.keyboard.press('n');
  await expect(page.getByText(/Shot 2/)).toBeVisible();
  await page.mouse.move(720, 450);
  await expect(caps).toContainText(/\[(stick|pads|post|skates|boards|net)\]/, { timeout: 20_000 }); // any sound event: a shot may skip the stick
  await page.screenshot({ path: 'test-results/screens/a11y-captions.png' });
});

for (const mode of ['standard', 'redGreen', 'blueYellow'] as const) {
  test(`color modes: screenshots ${mode}`, async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.addInitScript((m) => {
      if (!localStorage.getItem('goalie-sim')) localStorage.setItem('goalie-sim', JSON.stringify({ state: { settings: { a11y: { colorMode: m } } }, version: 1 }));
    }, mode);
    await page.goto('/');
    // A normal shot first, so the history has a record to copy for the zone map.
    await page.getByRole('button', { name: 'Face a shot' }).click();
    await expect(page.getByTestId('outcome')).toBeVisible({ timeout: 20_000 });
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Main menu' }).click();
    await openQuickSetup(page);
    await page.getByLabel('Mode', { exact: true }).selectOption('reading');
    await page.getByRole('button', { name: 'Face a shot' }).click();
    await page.mouse.move(720, 450);
    await expect(page.getByTestId('read-prompt')).toBeVisible({ timeout: 20_000 });
    await page.getByTestId('read-prompt').locator('svg').click({ position: { x: 150, y: 110 } });
    await expect(page.getByTestId('outcome')).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId('guess-marker')).toBeVisible();
    await page.screenshot({ path: `test-results/screens/a11y-color-${mode}-net.png` });
    await page.waitForTimeout(1300);
    await page.keyboard.press('r');
    await expect(page.getByTestId('replay-outcome')).not.toHaveText('Replay: …', { timeout: 20_000 });
    await page.keyboard.press('3'); // overhead camera, so the rings on the ice show
    await page.waitForTimeout(500);
    await page.screenshot({ path: `test-results/screens/a11y-color-${mode}-replay.png` });
    // Seed the history with spread-out copies of this shot so the zone map has several colors.
    await page.evaluate(() => {
      const rs = JSON.parse(localStorage.getItem('goalie-sim-history')!);
      const base = rs[rs.length - 1];
      const out = [];
      for (let i = 0; i < 18; i++) {
        out.push({ ...base, t: base.t + i + 1, outcome: i % 3 === (i >> 2) % 3 ? 'goal' : 'save', netY: ((i % 3) - 1) * 2.4, netZ: 0.5 + (i % 6 >> 1) * 1.7 });
      }
      localStorage.setItem('goalie-sim-history', JSON.stringify(out));
    });
    await page.reload();
    await page.getByRole('button', { name: 'Stats and history' }).click();
    await expect(page.getByTestId('zone-map')).toBeVisible();
    await page.screenshot({ path: `test-results/screens/a11y-color-${mode}-stats.png` });
    expect(errors).toEqual([]);
  });
}

test('remap: result and replay buttons follow bindings; Escape works after a capture', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Face a shot' }).click();
  await expect(page.getByText(/Shot 1/)).toBeVisible();
  await openControls(page);
  await keyRow(page, 'Replay').click();
  await page.keyboard.press('KeyG');
  await keyRow(page, 'Replay camera 3').click();
  await page.keyboard.press('KeyH');
  // Rebinding ended with the capture: Escape leaves the panel's pause screen as before.
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('controls')).toBeHidden();
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Resume' }).click();
  await expect(page.getByTestId('outcome')).toBeVisible({ timeout: 20_000 });
  await expect(page.getByRole('button', { name: 'Replay (G)' })).toBeVisible();
  await page.waitForTimeout(1300);
  await page.keyboard.press('g');
  await expect(page.getByTestId('replay-badge')).toBeVisible();
  await expect(page.getByRole('button', { name: 'H Overhead' })).toBeVisible();
});

test('P pauses and resumes like Escape, until it is given another job', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Face a shot' }).click();
  await expect(page.getByText(/Shot 1/)).toBeVisible();
  await expect(page.getByTestId('hud-settings')).toHaveAttribute('title', 'Settings (Esc or P)');
  const resume = page.getByRole('button', { name: 'Resume' });
  await page.keyboard.press('p');
  await expect(resume).toBeVisible();
  await page.keyboard.press('p');
  await expect(resume).toBeHidden();
  await openControls(page);
  await keyRow(page, 'Stand up').click();
  await page.keyboard.press('KeyP');
  await page.keyboard.press('p'); // the player's own key now: it does not close the panel
  await expect(page.getByTestId('controls')).toBeVisible();
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await resume.click();
  await expect(page.getByTestId('hud-settings')).toHaveAttribute('title', 'Settings (Esc)');
  await page.keyboard.press('p');
  await page.waitForTimeout(300);
  await expect(resume).toBeHidden();
});

for (const [w, h] of [[1440, 900], [800, 600]] as const) {
  test(`notice and captions do not overlap at ${w}`, async ({ page }) => {
    await page.setViewportSize({ width: w, height: h });
    await page.addInitScript(() => {
      if (!localStorage.getItem('goalie-sim')) localStorage.setItem('goalie-sim', JSON.stringify({ state: { settings: { a11y: { captions: true, keys: { left: [] } } } }, version: 1 }));
    });
    await page.goto('/');
    await page.getByRole('button', { name: 'Face a shot' }).click();
    await page.mouse.move(w / 2, h / 2);
    await expect(page.getByTestId('captions')).toContainText(/\[/, { timeout: 20_000 });
    const notice = page.getByTestId('unbound-notice');
    await expect(notice).toBeVisible();
    await page.screenshot({ path: `test-results/screens/a11y-notice-captions-${w}.png` });
    const [a, b, c] = await Promise.all([notice.boundingBox(), page.getByTestId('captions').boundingBox(), page.getByTestId('hud-settings').boundingBox()]);
    const hit = (p: typeof a, q: typeof a) => p!.x < q!.x + q!.width && q!.x < p!.x + p!.width && p!.y < q!.y + q!.height && q!.y < p!.y + p!.height;
    expect(hit(a, b)).toBe(false);
    expect(hit(a, c)).toBe(false);
    expect(hit(b, c)).toBe(false);
  });
}
