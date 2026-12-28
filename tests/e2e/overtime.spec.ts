import { expect, test, type Page } from '@playwright/test';
import { openMode } from './menu';

async function startOvertime(page: Page) {
  await openMode(page, '3-on-3 Overtime');
  await page.locator('dialog [data-primary]').click();
  await expect(page.getByTestId('ot-scorebug')).toBeVisible();
}
const settings = (s: object) => (page: Page) => page.addInitScript((v) => {
  localStorage.setItem('goalie-sim', JSON.stringify({ state: { settings: v }, version: 99 }));
}, s);

test('overtime opens with you in goal, and Next and Replay leave it alone', async ({ page }) => {
  await page.goto('/');
  await startOvertime(page);
  await expect(page.getByRole('button', { name: 'Broadcast Cam' })).toBeVisible();
  await expect(page.getByTestId('start-count')).toContainText('A / D move · Space drops · G gloves', { timeout: 20_000 });
  await expect(page.getByTestId('start-count')).toBeHidden({ timeout: 20_000 });
  // A moves your goalie.
  const x = () => page.locator('[data-testid="crease-radar"] circle').last().getAttribute('cx').then(Number);
  const x0 = await x();
  await page.keyboard.down('a');
  await expect.poll(x, { timeout: 8000 }).toBeLessThan(x0 - 3);
  await page.keyboard.up('a');
  await page.keyboard.press('n');
  await page.keyboard.press('r');
  await page.waitForTimeout(600);
  await expect(page.getByTestId('ot-scorebug')).toBeVisible();
  await expect(page.getByTestId('replay-badge')).toHaveCount(0);
  await expect(page.getByTestId('result')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('pause')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Shot setup' })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Broadcast Cam' }).click();
  await expect(page.getByRole('button', { name: 'Play as Goalie' })).toBeVisible();
  await expect(page.getByTestId('crease-radar')).toHaveCount(0);
});

test('the overtime end card says how you did, and N starts a rematch', async ({ page }) => {
  test.setTimeout(240_000);
  await page.goto('/');
  await startOvertime(page);
  const card = page.getByTestId('ot-victory');
  await expect(card).toBeVisible({ timeout: 200_000 });
  await expect(page.getByTestId('ot-stopped')).toHaveText(/^You stopped \d+ of \d+ shots?\.$/);
  await expect(card).toContainText(/The \w+ (center|winger|defender) scored at \d+:\d\d\./);
  await expect(card).not.toContainText(/[AH]_[CWD]/);
  await page.keyboard.press('n');
  await expect(card).toHaveCount(0);
  await expect(page.getByTestId('ot-scorebug')).toContainText('0:00');
});

test.describe('phone', () => {
  test.use({ isMobile: true, hasTouch: true, viewport: { width: 390, height: 664 } });
  test('the overtime bar, radar and buttons fit every phone size', async ({ page }) => {
    await page.goto('/');
    await startOvertime(page);
    for (const [w, h] of [[320, 568], [360, 740], [390, 664], [430, 932], [568, 320], [667, 375], [750, 342], [844, 390]] as const) {
      await page.setViewportSize({ width: w, height: h });
      const bad = await page.evaluate(() => {
        const r = (e: Element) => e.getBoundingClientRect();
        const radar = r(document.querySelector('[data-testid="crease-radar"]')!);
        const out: string[] = [];
        for (const e of [document.querySelector('[data-testid="ot-scorebug"]')!, ...document.querySelectorAll('[class*="otBar"] button, [data-testid="touch-controls"] button')]) {
          const b = r(e), name = e.textContent;
          if (b.left < 0 || b.top < 0 || b.right > innerWidth || b.bottom > innerHeight) out.push(`${name} off screen`);
          if (b.left < radar.right && radar.left < b.right && b.top < radar.bottom && radar.top < b.bottom) out.push(`${name} under radar`);
          if (e.tagName === 'BUTTON' && b.height < 43.5) out.push(`${name} too small`);
          if (e.tagName === 'BUTTON' && !e.contains(document.elementFromPoint((b.left + b.right) / 2, (b.top + b.bottom) / 2))) out.push(`${name} covered`);
        }
        if (document.documentElement.scrollWidth > innerWidth) out.push('page too wide');
        return out;
      });
      expect(bad, `${w}x${h}`).toEqual([]);
    }
    await expect(page.getByTestId('touch-controls').getByRole('button', { name: /^(Next|Replay)$/ })).toHaveCount(0);
  });
});

test('with the hands on the mouse, the help says so', async ({ page }) => {
  await settings({ handControl: 'manual' })(page);
  await page.goto('/');
  await openMode(page, 'Controls tutorial');
  await expect(page.getByTestId('tutorial')).toContainText('Move the mouse');
});

test('with the hands on the glove button, the tutorial teaches and waits for it', async ({ page }) => {
  await page.goto('/');
  await openMode(page, 'Controls tutorial');
  const tut = page.getByTestId('tutorial');
  await expect(tut).toContainText('Press G as a shot comes');
  await page.mouse.move(100, 200);
  await page.waitForTimeout(1500);
  await expect(tut).toContainText('Controls 1 / 7');
  await page.keyboard.press('g', { delay: 250 });
  await expect(tut).toContainText('Controls 2 / 7', { timeout: 3000 });
});

test('the tutorial catches quick taps, says "Got it", waits while paused and teaches the poke check', async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto('/');
  await openMode(page, 'Controls tutorial');
  const tut = page.getByTestId('tutorial');
  await expect(tut).toContainText('Controls 1 / 7');
  await expect(tut).not.toContainText('Got it');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(10_000); // longer than a whole step
  await expect(tut).toContainText('Controls 1 / 7');
  await page.getByRole('button', { name: 'Resume' }).click();
  // A tap that is over well before the next check of the held keys.
  for (const [i, key] of ['g', 'a', 'w', 'Space', 'q', 'x'].entries()) {
    await expect(tut).toContainText(`Controls ${i + 1} / 7`);
    await expect(tut).not.toContainText('Got it');
    if (key === 'x') await expect(tut).toContainText('Press X to poke the puck away');
    await page.keyboard.press(key, { delay: 50 });
    await expect(tut).toContainText('Got it', { timeout: 1500 });
  }
  await expect(tut).toContainText('Controls 7 / 7');
  await expect(tut).toBeHidden({ timeout: 8000 });
  await expect(page.getByTestId('outcome')).toBeVisible({ timeout: 20_000 });
});
