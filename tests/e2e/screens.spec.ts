import { expect, test } from '@playwright/test';
import { openMode, openQuickSetup } from './menu';

// Captures every stance and replay camera at 1440x900 for visual review (test-results/screens).
const dir = 'test-results/screens/';

test('stance and replay camera screenshots', async ({ page }) => {
  await page.goto('/');
  await openMode(page, 'Controls tutorial'); // shooter waits during the tutorial
  await page.getByTestId('tutorial').evaluate((el) => { (el as HTMLElement).style.display = 'none'; });
  await page.mouse.move(720, 450);
  await page.waitForTimeout(800);
  await page.screenshot({ path: dir + 'stance-crouch.png' });
  await page.keyboard.press('c');
  await page.waitForTimeout(800);
  await page.screenshot({ path: dir + 'stance-standing.png' });
  await page.keyboard.press('c');
  await page.keyboard.down('f');
  await page.waitForTimeout(700);
  await page.screenshot({ path: dir + 'look-down-crouch.png' });
  await page.keyboard.down('Space');
  await page.waitForTimeout(1000);
  await page.screenshot({ path: dir + 'look-down-butterfly.png' });
  await page.keyboard.up('Space');
  await page.keyboard.up('f');
  await page.waitForTimeout(800);
  for (const [key, name] of [['Space', 'butterfly'], ['q', 'post-left'], ['e', 'post-right']] as const) {
    await page.keyboard.down(key);
    await page.waitForTimeout(1200);
    await page.screenshot({ path: dir + `stance-${name}.png` });
    await page.keyboard.up(key);
    await page.waitForTimeout(800);
  }

  await page.locator('[data-testid=tutorial] button', { hasText: 'Skip tutorial' }).evaluate((el) => (el as HTMLElement).click());
  await expect(page.getByTestId('outcome')).toBeVisible({ timeout: 20_000 });
  await page.waitForTimeout(1300);
  for (const [key, name] of [['1', 'goalie'], ['2', 'shooter'], ['3', 'overhead']] as const) {
    await page.keyboard.press('r');
    await page.keyboard.press(key);
    await page.waitForTimeout(1200);
    await page.screenshot({ path: dir + `replay-${name}-windup.png` });
    await expect(page.getByTestId('replay-outcome')).not.toHaveText('Replay: …', { timeout: 20_000 });
    await page.screenshot({ path: dir + `replay-${name}-result.png` });
    await page.waitForTimeout(1300);
  }
});

test('traffic and one-timer screenshots', async ({ page }) => {
  for (const [preset, traffic] of [['oneTimer', 'screen'], ['slot', 'tip'], ['point', 'deflection']] as const) {
    await page.goto('/');
    await page.evaluate(([p, t]) => {
      const saved = { state: { settings: { preset: p, difficulty: 'college', timeScale: 0.5 }, setup: { traffic: t, puckMotion: 'auto' } }, version: 1 };
      localStorage.setItem('goalie-sim', JSON.stringify(saved));
    }, [preset, traffic]);
    await page.reload();
    await page.getByRole('button', { name: 'Face a shot' }).click();
    await page.mouse.move(720, 450);
    await page.waitForTimeout(2600);
    await page.screenshot({ path: dir + `traffic-${traffic}-live.png` });
    await expect(page.getByTestId('outcome')).toBeVisible({ timeout: 20_000 });
    // Replay is available once the shot finishes (longer at 0.5x).
    await expect(async () => {
      await page.keyboard.press('r');
      await expect(page.getByTestId('replay-badge')).toBeVisible({ timeout: 300 });
    }).toPass({ timeout: 10_000 });
    await page.keyboard.press('3');
    await page.waitForTimeout(1200);
    await page.screenshot({ path: dir + `traffic-${traffic}-overhead.png` });
    await page.keyboard.press('2');
    await page.waitForTimeout(400);
    await page.screenshot({ path: dir + `traffic-${traffic}-shooter.png` });
    await page.keyboard.press('4');
    await page.waitForTimeout(300);
    await page.screenshot({ path: dir + `traffic-${traffic}-puckeye.png` });
  }
});

test('drill prompt screenshots', async ({ page }) => {
  for (const mode of ['reading', 'pick'] as const) {
    await page.goto('/');
    await openQuickSetup(page);
    await page.getByLabel('Mode', { exact: true }).selectOption(mode);
    if (mode === 'reading') await page.screenshot({ path: dir + 'menu-modes.png' });
    await page.getByRole('button', { name: 'Face a shot' }).click();
    await page.mouse.move(720, 450);
    await expect(page.getByTestId(mode === 'reading' ? 'read-prompt' : 'pick-prompt')).toBeVisible({ timeout: 20_000 });
    await page.screenshot({ path: dir + `drill-${mode}-prompt.png` });
  }
});
