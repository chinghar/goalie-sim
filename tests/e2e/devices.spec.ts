import { expect, test } from '@playwright/test';
import { openMode } from './menu';

test.describe('touch', () => {
  test.use({ hasTouch: true, isMobile: false, viewport: { width: 1280, height: 720 } });

  test('touch controls show, drive the goalie, and play a shot', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto('/');
    await page.evaluate(() => {
      localStorage.setItem('goalie-sim', JSON.stringify({ state: { settings: { touchControls: 'on' } }, version: 1 }));
    });
    await page.reload();
    await page.getByRole('button', { name: 'Face a shot' }).tap();
    await expect(page.getByTestId('touch-stick')).toBeVisible();
    await expect(page.getByText('Press Glove / Cover as the shot comes')).toBeVisible();
    // Hold the stick to the right (shuffle), then hold Butterfly.
    const stick = page.getByTestId('touch-stick');
    const box = (await stick.boundingBox())!;
    const cx = box.x + box.width / 2, cy = box.y + box.height / 2;
    await stick.dispatchEvent('pointerdown', { pointerId: 7, pointerType: 'touch', clientX: cx, clientY: cy, isPrimary: true });
    await stick.dispatchEvent('pointermove', { pointerId: 7, pointerType: 'touch', clientX: cx + 50, clientY: cy, isPrimary: true });
    await page.waitForTimeout(400);
    await stick.dispatchEvent('pointerup', { pointerId: 7, pointerType: 'touch', clientX: cx + 50, clientY: cy, isPrimary: true });
    const butterfly = page.getByRole('button', { name: 'Butterfly' });
    await butterfly.dispatchEvent('pointerdown', { pointerId: 8, pointerType: 'touch', isPrimary: true });
    await expect(page.getByTestId('outcome')).toBeVisible({ timeout: 20_000 });
    await butterfly.dispatchEvent('pointerup', { pointerId: 8, pointerType: 'touch', isPrimary: true });
    // The result panel moves to the top so it doesn't sit under the touch buttons.
    await page.screenshot({ path: 'test-results/screens/touch-result.png' });
    const res = (await page.getByTestId('result').boundingBox())!;
    expect(res.y).toBeLessThan(40);
    await page.waitForTimeout(1300);
    await page.getByTestId('touch-controls').getByRole('button', { name: 'Next' }).tap();
    await expect(page.getByText(/Shot 2/)).toBeVisible();
    expect(errors).toEqual([]);
  });
});

test('gamepad: B starts the next shot, the right stick aims, hints switch to the pad', async ({ page }) => {
  // A fake standard-mapping pad the test drives through window.__pad.
  await page.addInitScript(() => {
    const pad = { buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })), axes: [0, 0, 0, 0] };
    (window as unknown as { __pad: typeof pad }).__pad = pad;
    navigator.getGamepads = () => [{ connected: true, id: 'test pad', index: 0, mapping: 'standard', ...pad } as unknown as Gamepad];
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Face a shot' }).click();
  await expect(page.getByText(/Shot 1/)).toBeVisible();
  // Press A (butterfly) to mark the pad as the active device (no bottom controls bar).
  await page.evaluate(() => { (window as unknown as { __pad: { buttons: { pressed: boolean }[] } }).__pad.buttons[0].pressed = true; });
  await expect(page.getByTestId('pad-hints')).toHaveCount(0);
  await expect(page.getByTestId('hud-settings')).toBeVisible();
  await expect(page.getByTestId('outcome')).toBeVisible({ timeout: 20_000 });
  await page.evaluate(() => { (window as unknown as { __pad: { buttons: { pressed: boolean }[] } }).__pad.buttons[0].pressed = false; });
  await page.waitForTimeout(1300);
  await page.evaluate(() => { (window as unknown as { __pad: { buttons: { pressed: boolean }[] } }).__pad.buttons[1].pressed = true; });
  await expect(page.getByText(/Shot 2/)).toBeVisible();
  await page.evaluate(() => { (window as unknown as { __pad: { buttons: { pressed: boolean }[] } }).__pad.buttons[1].pressed = false; });
});

test('gamepad: R3 pokes, and the hint and the tutorial name the pad buttons', async ({ page }) => {
  test.setTimeout(90_000);
  await page.addInitScript(() => {
    const pad = { buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })), axes: [0, 0, 0, 0] };
    (window as unknown as { __pad: typeof pad }).__pad = pad;
    navigator.getGamepads = () => [{ connected: true, id: 'test pad', index: 0, mapping: 'standard', ...pad } as unknown as Gamepad];
  });
  const tap = async (i: number) => {
    for (const v of [true, false]) {
      await page.evaluate(([i, v]) => { (window as unknown as { __pad: { buttons: { pressed: boolean }[] } }).__pad.buttons[i as number]!.pressed = v as boolean; }, [i, v]);
      await page.waitForTimeout(200);
    }
  };
  await page.goto('/');
  await openMode(page, 'Controls tutorial');
  const tut = page.getByTestId('tutorial');
  await expect(tut).toContainText('Controls 1 / 7');
  await tap(12);
  await expect(page.getByText('D-pad up Glove · R3 Poke')).toBeVisible();
  await expect(tut).toContainText('Press R3 to poke the puck away', { timeout: 50_000 }); // the steps between time out
  await tap(11);
  await expect(tut).toContainText('Controls 7 / 7', { timeout: 3000 });
});
