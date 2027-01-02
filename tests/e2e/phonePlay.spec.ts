import { expect, test, type Page } from '@playwright/test';
import { PLAN_VERSION, planGame } from '../../src/fullgame/plan';
import { createSim } from '../../src/sim/sim';
import { openMode } from './menu';

// Every mode can be played on a phone: the stick and the buttons are all in reach, and the help names what is there.
const SIZES = [[320, 568], [390, 664], [430, 932], [568, 320], [750, 342], [932, 430], [820, 1180]] as const;

test.use({ isMobile: true, hasTouch: true, viewport: { width: 390, height: 664 } });

/** Whether two shown elements overlap. */
const overlap = async (page: Page, a: string, b: string) => page.evaluate(([a, b]) => {
  const [p, q] = [a, b].map((s) => document.querySelector(s!)!.getBoundingClientRect());
  return p!.left < q!.right && q!.left < p!.right && p!.top < q!.bottom && q!.top < p!.bottom;
}, [a, b]);
const HINT = '[class*="touchHint"]';

for (const [w, h] of SIZES) {
  test(`${w}x${h}: the whole stick and every button can be touched, and the hint is clear`, async ({ page }) => {
    await page.setViewportSize({ width: w, height: h });
    await page.goto('/');
    await page.getByRole('button', { name: 'Face a shot' }).tap();
    await expect(page.getByTestId('touch-stick')).toBeVisible();
    await expect(page.getByTestId('crease-radar')).toBeVisible();
    await expect(page.locator(HINT)).toBeVisible();
    const bad = await page.evaluate(() => {
      const out: string[] = [];
      const reach = (el: Element, name: string, round: boolean) => {
        const r = el.getBoundingClientRect();
        for (let i = 1; i < 10; i++) for (let j = 1; j < 10; j++) {
          if (round && Math.hypot(i / 10 - 0.5, j / 10 - 0.5) > 0.48) continue;
          const hit = document.elementFromPoint(r.left + (r.width * i) / 10, r.top + (r.height * j) / 10);
          if (!hit || !el.contains(hit)) { out.push(`${name} is covered or off the screen`); return; }
        }
      };
      reach(document.querySelector('[data-testid="touch-stick"]')!, 'stick', true);
      for (const b of document.querySelectorAll('[data-testid="touch-controls"] button')) {
        reach(b, b.textContent!, false);
        if (b.getBoundingClientRect().height < 44) out.push(`${b.textContent} is too short`);
        if (b.scrollWidth > b.clientWidth) out.push(`${b.textContent} does not fit its button`);
      }
      return out;
    });
    expect(bad).toEqual([]);
    for (const other of ['[class*="hudTop"]', '[data-testid="crease-radar"]', '[data-testid="touch-controls"] button']) expect(await overlap(page, HINT, other)).toBe(false);
    if (await page.getByTestId('start-count').count()) expect(await overlap(page, HINT, '[data-testid="start-count"]')).toBe(false);
  });

  test(`${w}x${h}: the scenario creator shows its rink and stays on the screen`, async ({ page }) => {
    await page.setViewportSize({ width: w, height: h });
    await page.goto('/');
    await openMode(page, 'Scenario creator');
    const map = (await page.locator('[class*="editMap"]').boundingBox())!;
    expect(map.width).toBeGreaterThan(200);
    expect(map.height).toBeGreaterThan(130);
    const right = await page.locator('[class*="editSide"]').evaluate((el) => Math.max(...[...el.querySelectorAll('*')].map((c) => c.getBoundingClientRect().right)));
    expect(right).toBeLessThanOrEqual(w);
    await expect(page.getByRole('button', { name: 'Play it', exact: true })).toHaveCount(1);
  });
}

for (const [w, h] of [[390, 664], [750, 342]] as const) {
  test(`${w}x${h}: the result shows the net and every number without scrolling`, async ({ page }) => {
    await page.setViewportSize({ width: w, height: h });
    await page.goto('/');
    await page.getByRole('button', { name: 'Face a shot' }).tap();
    await expect(page.getByTestId('outcome')).toBeVisible({ timeout: 25_000 });
    await page.waitForTimeout(400); // the panel slides in
    const hidden = await page.getByTestId('result').evaluate((el) => {
      // The longest words a shot can have, whatever this one was.
      el.children[1]!.childNodes[0]!.textContent = 'One-timer from a sharp angle, off a cross-ice pass';
      el.children[1]!.querySelector('span')!.textContent = 'Right-handed, deflected, blocked by D, wobbling';
      const list = el.querySelector('[class*="statList"]')!;
      if (list.children.length < 8) for (let i = 0; i < 2; i++) list.append(list.children[i]!.cloneNode(true));
      list.children[5]!.textContent = 'Lateral pad save, Rebound off right pad (38 mph), 2 rebound shots';
      const box = el.getBoundingClientRect();
      const btns = el.querySelector('[class*="btns"]')!;
      const end = getComputedStyle(btns).position === 'sticky' ? btns.getBoundingClientRect().top : box.bottom;
      return [...el.querySelectorAll('svg, [class*="statList"] > *')].filter((c) => c.getBoundingClientRect().bottom > end).map((c) => c.textContent);
    });
    expect(hidden).toEqual([]);
  });
}

test('calibration, the shootout and empty stats work on a phone', async ({ page }) => {
  for (const [w, h] of [[390, 664], [750, 342]] as const) {
    await page.setViewportSize({ width: w, height: h });
    await page.goto('/');
    await page.getByRole('button', { name: 'Calibrate input lag' }).tap();
    await expect(page.getByTestId('calibration')).toContainText('Tap the screen in rhythm');
    const dot = (await page.locator('[class*="pulse"]').boundingBox())!;
    expect(dot.width).toBeCloseTo(dot.height, 0);
    await page.getByRole('button', { name: 'Back' }).tap();
    await openMode(page, 'Daily Shootout');
    await expect(page.getByRole('button', { name: 'Face the shot' })).toBeInViewport({ ratio: 1 });
    await page.getByRole('button', { name: 'Menu', exact: true }).tap();
    await page.getByRole('button', { name: 'Stats and history' }).tap();
    await expect(page.getByRole('button', { name: 'Export CSV' })).toHaveCount(0);
    await page.getByTestId('stats').getByRole('button', { name: 'Face a shot' }).tap();
    await expect(page.getByTestId('touch-stick')).toBeVisible();
  }
});

for (const [w, h] of [[320, 568], [390, 664], [568, 320], [667, 375], [844, 390]] as const) {
  test(`${w}x${h}: every button of the result and the replay can be tapped`, async ({ page }) => {
    await page.setViewportSize({ width: w, height: h });
    await page.goto('/');
    await openMode(page, 'Challenge a friend'); // the longest result: it adds the challenge strip
    /** Buttons whose middle is off the screen or under something else. */
    const blocked = (sel: string) => page.locator(sel).evaluateAll((els) => els.filter((b) => {
      const r = b.getBoundingClientRect();
      const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      return !hit || !b.contains(hit) || r.left < 0 || r.right > innerWidth || r.bottom > innerHeight;
    }).map((b) => b.textContent));
    await expect(page.getByTestId('outcome')).toBeVisible({ timeout: 40_000 });
    await page.waitForTimeout(400); // the panel slides in
    expect(await blocked('[data-testid="result"] button, [data-testid="touch-controls"] button')).toEqual([]);
    await page.getByTestId('result').getByRole('button', { name: 'Replay' }).tap();
    await expect(page.getByRole('button', { name: 'Angle lines' })).toBeVisible();
    expect(await blocked('[class*="replayBar"] button, [data-testid="result"] button, [data-testid="touch-controls"] button')).toEqual([]);
    await page.getByRole('button', { name: '0.25x', exact: true }).tap();
    await expect(page.getByRole('button', { name: '0.25x', exact: true })).toHaveAttribute('aria-pressed', 'true');
  });
}

test('320x568: the start button of a full game fits its box', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto('/');
  await openMode(page, 'Full game');
  const over = await page.getByRole('button', { name: /^Play [A-Z]{3} vs/i }).evaluate((b) => b.getBoundingClientRect().right - b.closest('dialog')!.getBoundingClientRect().right);
  expect(over).toBeLessThan(0);
});

for (const [width, height] of [[667, 375], [390, 664]] as const) {
  test(`${width}x${height}: after a fast forward the goalie's controls are back before the next shot`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    let seed = 1; // a next shot that comes soon after it starts
    for (;; seed++) {
      const [, b] = planGame(seed, 'pro', 'college').shots;
      if (b!.period === 1 && createSim({ ...b!.scenario, goalieHeightFt: 6 }, b!.seed).shot.releaseTick < 1.5 * 240) break;
    }
    await page.addInitScript(() => localStorage.setItem('goalie-sim', JSON.stringify({ state: { settings: { continuousPlay: true } }, version: 5 })));
    await page.addInitScript((v) => localStorage.setItem('goalie-sim-game', v), JSON.stringify({
      current: { planVersion: PLAN_VERSION, seed, level: 'pro', difficulty: 'college', outcomes: [], shootout: null, summary: { home: 0, away: 0, period: 1 } },
      record: { wins: 0, losses: 0 },
    }));
    await page.goto('/');
    await page.getByRole('button', { name: /^Continue game/ }).tap();
    await expect(page.getByTestId('outcome')).toBeVisible({ timeout: 25_000 });
    await expect(page.getByRole('button', { name: 'Butterfly' })).toHaveCount(0);
    await page.getByTestId('result').getByRole('button', { name: /^Fast forward/ }).tap();
    // Timed in the page, on every frame: looking from outside can be half a second late.
    const seen = async (outcome: boolean) => (await page.waitForFunction((o) => (!!document.querySelector('[data-testid=outcome]') === o ? performance.now() : 0), outcome, { polling: 'raf', timeout: 25_000 })).jsonValue();
    const back = await seen(false);
    await expect(page.getByRole('button', { name: 'Butterfly' })).toBeVisible();
    await expect(page.getByTestId('result')).toHaveCount(0);
    expect(await seen(true) - back).toBeGreaterThan(3000);
  });
}

for (const [width, height] of [[568, 320], [667, 375], [390, 664], [820, 1180]] as const) {
  test(`${width}x${height}: nothing covers the buttons of a full game's card`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    const plan = planGame(2, 'pro', 'college'); // its 1st period ends with its last regular shot
    const outcomes = Array(plan.shots.filter((s) => s.period === 1 && !s.spare).length - 1).fill('save');
    await page.addInitScript((v) => localStorage.setItem('goalie-sim-game', v), JSON.stringify({
      current: { planVersion: PLAN_VERSION, seed: 2, level: 'pro', difficulty: 'college', outcomes, shootout: null, summary: { home: 0, away: 0, period: 1 } },
      record: { wins: 0, losses: 0 },
    }));
    await page.goto('/');
    await page.getByRole('button', { name: /^Continue game/ }).tap();
    await expect(page.getByTestId('outcome')).toBeVisible({ timeout: 25_000 });
    await page.getByTestId('result').getByRole('button', { name: /^Next shot/ }).tap();
    await expect(page.getByTestId('game-card')).toBeVisible();
    const covered = await page.getByTestId('game-card').getByRole('button').evaluateAll((els) => els.filter((b) => {
      const r = b.getBoundingClientRect();
      return [[0.5, 0.5], [0.05, 0.1], [0.95, 0.1], [0.05, 0.9], [0.95, 0.9]].some(([x, y]) =>
        !b.contains(document.elementFromPoint(r.left + r.width * x!, r.top + r.height * y!)));
    }).map((b) => b.textContent));
    expect(covered).toEqual([]);
  });
}
