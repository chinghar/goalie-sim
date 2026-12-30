import { expect, test, type Page } from '@playwright/test';
import { PLAN_VERSION } from '../../src/fullgame/plan';
import { openMode, openQuickSetup } from './menu';

// Main menu: fits without scrolling, works with keyboard, gamepad and touch, and keeps the focus where it belongs.
const face = (page: Page) => page.getByRole('button', { name: 'Face a shot' });
const seedGame = (page: Page) => page.addInitScript((v) => {
  localStorage.setItem('goalie-sim-game', JSON.stringify({
    current: { planVersion: v, seed: 5, level: 'pro', difficulty: 'college', outcomes: ['save'], shootout: null, summary: { home: 3, away: 10, period: 3 }, homeTeam: 'SJS', awayTeam: 'VGK' },
    record: { wins: 1, losses: 24 },
  }));
}, PLAN_VERSION);
const focused = (page: Page) => page.evaluate(() => { const e = document.activeElement as HTMLElement; return e.getAttribute('aria-label') ?? e.innerText; });

for (const [game, webFonts] of [[false, true], [true, true], [true, false]] as const) {
  test(`menu: first view fits without scrolling${game ? ', with a saved game' : ''}${webFonts ? '' : ', without web fonts'}`, async ({ page }) => {
    if (game) await seedGame(page);
    if (!webFonts) await page.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.abort());
    for (const [width, height] of [[1440, 900], [1280, 720], [1024, 768], [390, 844], [844, 390], [640, 360]] as const) {
      await page.setViewportSize({ width, height });
      await page.goto('/');
      await expect(face(page)).toBeVisible();
      const size = await page.getByTestId('menu').evaluate((e) => [e.scrollWidth - e.clientWidth, e.scrollHeight - e.clientHeight]);
      expect(size, `${width}x${height}`).toEqual([0, 0]);
      // Everything to press is on screen, big enough, and no text is cut off.
      const bad = await page.getByTestId('menu').getByRole('button').evaluateAll((all) => all.filter((e) => {
        const r = e.getBoundingClientRect();
        return r.height < 44 || r.left < 0 || r.right > innerWidth + 0.5 || r.bottom > innerHeight + 0.5
          || [e, ...e.querySelectorAll('*')].some((x) => x instanceof HTMLElement && x.scrollWidth > x.clientWidth + 1 && x.clientWidth > 0);
      }).map((e) => (e as HTMLElement).innerText));
      expect(bad, `${width}x${height}`).toEqual([]);
    }
  });
}

test('menu: keyboard only', async ({ page }) => {
  await seedGame(page);
  await page.goto('/');
  await expect(face(page)).toBeVisible();
  await page.keyboard.press('Tab');
  expect(await focused(page)).toContain('Continue SJS–VGK (3–10, 3rd)');
  await page.keyboard.press('ArrowRight');
  expect(await focused(page)).toMatch(/face a shot|Change setup/i);
  // Open Play, start a new game, back out: the focus returns to where it came from each time.
  await page.getByRole('button', { name: /^Play/ }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('region', { name: 'Play' })).toBeFocused();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  expect(await focused(page)).toBe('New game');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('button', { name: 'Keep my game' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(await focused(page)).toBe('New game');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('region', { name: 'Play' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^Play/ })).toBeFocused();
  // Settings: Escape goes back, focus on Settings again.
  await page.getByRole('button', { name: 'Settings' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('settings')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: 'Settings' })).toBeFocused();
});

test('menu: gamepad only', async ({ page }) => {
  await page.addInitScript(() => {
    const pad = { connected: true, axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })) };
    navigator.getGamepads = () => [pad] as unknown as (Gamepad | null)[];
    (window as unknown as { pad: typeof pad }).pad = pad;
  });
  const press = async (i: number) => {
    for (const on of [true, false]) {
      await page.evaluate(([b, v]) => { (window as unknown as { pad: { buttons: { pressed: boolean }[] } }).pad.buttons[b as number]!.pressed = v as boolean; }, [i, on]);
      await page.waitForTimeout(80);
    }
  };
  const [A, B, DOWN, RIGHT] = [0, 1, 13, 15];
  await page.goto('/');
  await expect(face(page)).toBeVisible();
  await press(DOWN);
  await expect(face(page)).toBeFocused();
  await press(RIGHT);
  await expect(page.getByRole('button', { name: /^Play/ })).toBeFocused();
  await press(A);
  await expect(page.getByRole('region', { name: 'Play' })).toBeVisible();
  await press(B);
  await expect(page.getByRole('region', { name: 'Play' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^Play/ })).toBeFocused();
  await face(page).focus();
  await press(A);
  await expect(page.getByText(/^Free play\//)).toBeVisible();
});

test('menu: quick setup changes the setup line and stays for the shot', async ({ page }) => {
  await page.goto('/');
  await openQuickSetup(page);
  await page.getByRole('button', { name: 'Breakaway' }).click();
  await page.getByRole('button', { name: 'Youth' }).click();
  await expect(page.getByRole('button', { name: /^Change setup/ })).toHaveAccessibleName('Change setup: Free play, Breakaway, Youth');
  await face(page).click();
  await expect(page.getByText(/^Free play\/Breakaway\/Youth/)).toBeVisible();
});

for (const [width, height] of [[390, 664], [320, 568], [750, 342], [568, 320]] as const) {
  test(`menu: ${width}x${height}: pick a drill and start it from quick setup`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.goto('/');
    await openQuickSetup(page);
    const tray = page.getByRole('region', { name: 'Quick setup' });
    await tray.getByLabel('Mode').selectOption('angle');
    await expect(tray.getByRole('button', { name: 'Slot' })).toHaveCount(0); // this drill picks its own shots
    await expect(tray.getByRole('button', { name: 'Junior' })).toBeVisible();
    await tray.getByLabel('Mode').selectOption('warmup');
    await expect(tray.getByRole('button', { name: 'Junior' })).toHaveCount(0); // and this one its own levels
    await tray.getByRole('button', { name: 'Close' }).click();
    await expect(page.getByRole('button', { name: /^Change setup/ })).toHaveAccessibleName('Change setup: Warm-up routine');
    await openQuickSetup(page);
    await tray.getByLabel('Mode').selectOption('free');
    await expect(tray.getByRole('button', { name: 'Slot' })).toBeVisible();
    await expect(face(page)).toBeInViewport({ ratio: 1 }); // with every choice showing
    await tray.getByLabel('Mode').selectOption('warmup');
    await face(page).click();
    await expect(page.getByText(/^Warm-up routine 1\/10/)).toBeVisible();
  });
}

test('menu: starting imported shots with none says why, on a phone too', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 664 });
  await page.goto('/');
  await openQuickSetup(page);
  await page.getByLabel('Mode', { exact: true }).selectOption('imported');
  await face(page).click();
  await expect(page.getByRole('alert')).toContainText('No imported shots yet');
  await expect(page.getByRole('alert')).toBeInViewport({ ratio: 1 });
  await expect(page.getByRole('region', { name: 'Quick setup' })).toHaveCount(0);
});

test('menu: matchup picker fits every size and cancels', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' }); // measure it in place, not sliding in
  for (const [width, height] of [[1440, 900], [390, 844], [844, 390]] as const) {
    await page.setViewportSize({ width, height });
    await page.goto('/');
    await openMode(page, 'Full game');
    const box = (await page.getByRole('dialog').boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.y + box.height).toBeLessThanOrEqual(height);
    await expect(page.getByRole('button', { name: 'Play EDM vs FLA' })).toBeInViewport({ ratio: 1 });
    await expect(page.getByText('Not affiliated with or endorsed by the NHL')).toBeInViewport({ ratio: 1 });
    await page.getByRole('dialog').getByRole('button', { name: 'Pro', exact: true }).click(); // Cancel leaves the level alone
    await page.getByRole('button', { name: 'Cancel' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await page.getByRole('region', { name: 'Play' }).getByRole('button', { name: 'Full game' }).click();
    await expect(page.getByRole('dialog').getByRole('button', { name: 'Junior' })).toHaveAttribute('aria-pressed', 'true');
  }
});

test('menu: still and usable with reduced motion', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  await expect(page.locator('[class*="coverGone"]')).toBeAttached({ timeout: 15_000 });
  await page.waitForTimeout(500);
  const strip = { x: 0, y: 440, width: 1440, height: 300 }; // boards, pads and ice: no moving crowd
  const a = await page.screenshot({ clip: strip });
  await page.waitForTimeout(1500);
  const b = await page.screenshot({ clip: strip });
  const moved = await page.evaluate(async ([x, y]) => {
    const px = async (d: string) => {
      const img = new Image();
      img.src = 'data:image/png;base64,' + d;
      await img.decode();
      const c = document.createElement('canvas');
      c.width = img.width; c.height = img.height;
      const g = c.getContext('2d')!;
      g.drawImage(img, 0, 0);
      return g.getImageData(0, 0, c.width, c.height).data;
    };
    const p = await px(x!), q = await px(y!);
    let n = 0;
    for (let i = 0; i < p.length; i += 4) if (Math.abs(p[i]! - q[i]!) > 40) n++;
    return n / (p.length / 4);
  }, [a.toString('base64'), b.toString('base64')]);
  expect(moved).toBeLessThan(0.01);
  await face(page).click();
  await expect(page.getByText(/^Free play\//)).toBeVisible();
});

test.describe('touch', () => {
  test.use({ isMobile: true, hasTouch: true, viewport: { width: 390, height: 844 } });
  test('menu: touch', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('button', { name: 'Situations' }).tap();
    await page.getByRole('button', { name: 'Close' }).tap();
    await page.getByRole('button', { name: 'Situations' }).tap();
    await page.getByRole('button', { name: '6v5 Empty net' }).tap();
    await expect(page.getByTestId('touch-controls').getByText('Pause', { exact: true })).toBeVisible(); // the layer itself is 0 px tall
  });
});

test('the Daily Shootout tile opens it directly and gets the focus back', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto('/');
  await openMode(page, 'Daily Shootout');
  await expect(page.getByText(/Daily Shootout #/)).toBeVisible();
  await page.getByRole('button', { name: /menu/i }).first().click();
  await expect(page.getByRole('navigation', { name: 'Game modes' }).getByRole('button', { name: /^Daily Shootout/ })).toBeFocused();
  expect(errors).toEqual([]);
});
