import { expect, test, type Locator, type Page } from '@playwright/test';
import { openMode } from './menu';

// The controls tutorial from start to end on every kind of control. Nothing but the player moves it on.

type Pad = { buttons: { pressed: boolean; value: number }[]; axes: number[] };
const tutorial = (page: Page) => page.getByTestId('tutorial');
const records = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem('goalie-sim-history') ?? '[]').length as number);

/** Does the step, sees "Got it", and waits for the next one. */
async function learn(page: Page, n: number, words: string | RegExp, act: () => Promise<void>) {
  const t = tutorial(page);
  await expect(t).toContainText(`Step ${n} of 14`, { timeout: 5000 });
  await expect(t).toContainText(words);
  await expect(t).not.toContainText('Got it');
  await act();
  await expect(t).toContainText('Got it', { timeout: 2000 });
}

/** The three practice shots: the first is tried twice. `press` acts on the focused or named button. */
async function practise(page: Page, press: (b: Locator) => Promise<void>, move: (i: number) => Promise<void>) {
  const t = tutorial(page), said = page.getByTestId('practice-text');
  for (let i = 0; i < 3; i++) {
    await expect(t).toContainText(`Step ${12 + i} of 14`, { timeout: 5000 });
    await page.waitForTimeout(600); // it waits to be started
    for (const b of i === 0 ? [/^Start/, 'Try again'] : [/^Start/]) {
      await press(t.getByRole('button', { name: b }));
      await expect(t.getByRole('button', { name: /^Start|^Carry on/ })).toHaveCount(0);
      await move(i);
      await expect(said).toContainText(/You stopped it|It went in|It missed|It hit the frame/, { timeout: 25_000 });
    }
    await press(t.getByRole('button', { name: /^Carry on/ }));
  }
}

test('keyboard: the whole tutorial, with quick taps, and none of it in Stats', async ({ page }) => {
  test.setTimeout(150_000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/');
  await openMode(page, 'Controls tutorial');
  const tap = (...keys: string[]) => async () => { for (const k of keys) await page.keyboard.press(k, { delay: 60 }); };
  await learn(page, 1, 'Hold A or ← to slide left. Then hold D or →', tap('a', 'd'));
  await learn(page, 2, 'the crease, the blue area', tap('w', 's'));
  await learn(page, 3, 'Hold Shift and A or D', async () => { await page.keyboard.down('Shift'); await page.keyboard.press('d', { delay: 200 }); await page.keyboard.up('Shift'); });
  await learn(page, 4, 'on your knees', tap('Space'));
  await learn(page, 5, 'Press G.', tap('g'));
  await learn(page, 6, 'red pipes', tap('q'));
  await learn(page, 7, 'Hold E', tap('e'));
  await learn(page, 8, 'Press C to stand', async () => { await page.keyboard.press('c'); await page.waitForTimeout(300); await expect(tutorial(page)).not.toContainText('Got it'); await page.keyboard.press('c'); });
  await learn(page, 9, 'Press R.', tap('r'));
  await learn(page, 10, 'Press N.', tap('n'));
  await learn(page, 11, 'Press Esc', async () => { await page.keyboard.press('Escape'); await page.waitForTimeout(400); await page.getByRole('button', { name: 'Resume' }).click(); });
  await practise(page, async (b) => {
    if ((await b.textContent()) !== 'Try again') await expect(b).toBeFocused();
    await b.press('Enter');
  }, async () => {});
  const end = page.getByTestId('tutorial-end');
  await expect(end).toContainText('Shift + A or D');
  await expect(end.locator('dt')).toHaveCount(11);
  await expect(end.getByRole('button', { name: 'Main menu' })).toBeInViewport({ ratio: 1 });
  expect(await records(page)).toBe(0);
  await end.getByRole('button', { name: 'Face a shot' }).press('Enter');
  await expect(page.getByTestId('start-count')).toBeVisible();
  await expect(page.getByTestId('outcome')).toBeVisible({ timeout: 25_000 });
  expect(await records(page)).toBe(1);
  expect(errors).toEqual([]);
});

test('a key pressed and let go between two drawn frames still counts', async ({ page }) => {
  await page.goto('/');
  await openMode(page, 'Controls tutorial');
  const flick = (key: string) => () => page.evaluate((code) => {
    for (const type of ['keydown', 'keyup']) window.dispatchEvent(new KeyboardEvent(type, { code, bubbles: true }));
  }, key);
  await learn(page, 1, 'Hold A', async () => { await flick('KeyA')(); await flick('KeyD')(); });
  await learn(page, 2, 'Hold W', async () => { await flick('KeyW')(); await flick('KeyS')(); });
});

test('gamepad: the whole tutorial, and the pause menu goes back and skips', async ({ page }) => {
  test.setTimeout(150_000);
  await page.addInitScript(() => {
    const pad = { buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })), axes: [0, 0, 0, 0] };
    (window as unknown as { __pad: typeof pad }).__pad = pad;
    navigator.getGamepads = () => [{ connected: true, id: 'test pad', index: 0, mapping: 'standard', ...pad } as unknown as Gamepad];
  });
  const set = (f: { b?: [number, boolean]; axis?: [number, number] }) => page.evaluate((f) => {
    const p = (window as unknown as { __pad: Pad }).__pad;
    if (f.b) p.buttons[f.b[0]]!.pressed = f.b[1];
    if (f.axis) p.axes[f.axis[0]] = f.axis[1];
  }, f);
  const tap = (...bs: number[]) => async () => { for (const i of bs) { await set({ b: [i, true] }); await page.waitForTimeout(150); await set({ b: [i, false] }); await page.waitForTimeout(150); } };
  const tilt = (axis: number, ...to: number[]) => async () => { for (const v of [...to, 0]) { await set({ axis: [axis, v] }); await page.waitForTimeout(200); } };
  await page.goto('/');
  await openMode(page, 'Controls tutorial');
  await tap(8)(); // Back does nothing here: it only shows that a gamepad is in use
  await learn(page, 1, 'Push the left stick left', tilt(0, -1, 1));
  await learn(page, 2, 'Push the left stick up', tilt(1, -1, 1));
  // Start opens the pause menu: Back one step, then Skip this step, all from the pad.
  const menu = async (name: string) => {
    await tap(9)();
    const b = page.getByTestId('pause').getByRole('button', { name });
    for (let i = 0; i < 6 && !(await b.evaluate((e) => e === document.activeElement)); i++) await tap(13)();
    await expect(b).toBeFocused();
    await tap(0)();
  };
  await expect(tutorial(page)).toContainText('Step 3 of 14', { timeout: 5000 });
  await menu('Back one step');
  await expect(tutorial(page)).toContainText('Step 2 of 14');
  await menu('Skip this step');
  await learn(page, 3, 'Hold LT', async () => { await set({ b: [6, true] }); await tilt(0, 1)(); await set({ b: [6, false] }); });
  await learn(page, 4, 'Hold RT or A', tap(7));
  await learn(page, 5, 'Press D-pad up', tap(12));
  await learn(page, 6, 'Hold LB', tap(4));
  await learn(page, 7, 'Hold RB', tap(5));
  await learn(page, 8, 'Press Y', tap(3, 3));
  await learn(page, 9, 'Press X', tap(2));
  await learn(page, 10, 'Press B', tap(1));
  await learn(page, 11, 'Press Start', async () => { await tap(9)(); await page.waitForTimeout(300); await tap(9)(); });
  await practise(page, async (b) => {
    if ((await b.textContent()) === 'Try again') await tap(15)(); // to the right of Carry on
    await expect(b).toBeFocused();
    await tap(0)();
  }, async () => {});
  await expect(page.getByTestId('tutorial-end')).toContainText('LT + Left stick to a side');
  await tap(15)(); // Main menu is to the right of Face a shot
  await tap(0)();
  await expect(page.getByRole('navigation', { name: 'Game modes' })).toBeVisible();
});

test('doing nothing never moves a step on, a clearer hint comes, and Back and both skips work', async ({ page }) => {
  test.setTimeout(90_000);
  await page.goto('/');
  await openMode(page, 'Controls tutorial');
  const t = tutorial(page), skip = t.getByRole('button', { name: 'Skip this step' });
  await expect(t.getByRole('button', { name: 'Back' })).toBeDisabled();
  await page.waitForTimeout(6000);
  await expect(t).not.toContainText('for a second and let go');
  await page.keyboard.press('Escape'); // the pause menu stops the wait too
  await page.waitForTimeout(4000);
  await expect(t).not.toContainText('for a second and let go');
  await page.getByRole('button', { name: 'Resume' }).click();
  await expect(t).toContainText('Hold A or ← for a second and let go. Then do the same with D or →.', { timeout: 5000 });
  await expect(page.locator('[role="status"]').filter({ hasText: 'Hold A or ← for a second' })).toHaveCount(1); // read out too
  await page.waitForTimeout(12_000);
  await expect(t).toContainText('Step 1 of 14');
  await skip.focus();
  await page.keyboard.press('Enter');
  await expect(t).toContainText('Step 2 of 14');
  await expect(skip).toBeFocused();
  await t.getByRole('button', { name: 'Back' }).press('Enter');
  await expect(t).toContainText('Step 1 of 14');
  for (let i = 0; i < 11; i++) await skip.click();
  await page.waitForTimeout(3000);
  await expect(t).toContainText('Step 12 of 14'); // a practice shot waits too
  await expect(t.getByRole('button', { name: /^Start/ })).toBeVisible();
  await t.getByRole('button', { name: 'Skip tutorial' }).click();
  await expect(t).toHaveCount(0);
  await expect(page.getByTestId('outcome')).toBeVisible({ timeout: 25_000 });
});

test.describe('touch', () => {
  test.use({ isMobile: true, hasTouch: true, viewport: { width: 390, height: 664 } });
  const lit = (page: Page) => page.locator('[class*="Taught"]').evaluateAll((els) => els.map((e) => e.textContent || 'stick'));

  test('the whole tutorial, with the real control lit up each time', async ({ page }) => {
    test.setTimeout(150_000);
    await page.goto('/');
    await openMode(page, 'Controls tutorial');
    const controls = page.getByTestId('touch-controls');
    const stick = (...to: [number, number][]) => async () => {
      const el = page.getByTestId('touch-stick'), b = (await el.boundingBox())!;
      const at = ([x, y]: [number, number]) => ({ pointerId: 7, pointerType: 'touch', isPrimary: true, clientX: b.x + b.width / 2 + x * 45, clientY: b.y + b.height / 2 + y * 45 });
      await el.dispatchEvent('pointerdown', at([0, 0]));
      for (const p of to) { await el.dispatchEvent('pointermove', at(p)); await page.waitForTimeout(200); }
      await el.dispatchEvent('pointerup', at([0, 0]));
    };
    const btn = (name: string) => controls.getByRole('button', { name, exact: true });
    const tap = (name: string) => async () => { expect(await lit(page)).toEqual([name]); await btn(name).tap(); };
    /** A finger's quick press. */
    const press = (name: string) => async () => {
      expect(await lit(page)).toEqual([name]);
      await btn(name).dispatchEvent('pointerdown', { pointerId: 9, pointerType: 'touch' });
      await page.waitForTimeout(60);
      await btn(name).dispatchEvent('pointerup', { pointerId: 9, pointerType: 'touch' });
    };
    await learn(page, 1, 'round stick left', stick([-1, 0], [1, 0]));
    await learn(page, 2, 'round stick up', stick([0, -1], [0, 1]));
    await learn(page, 3, 'Hold T-push', async () => {
      expect((await lit(page)).sort()).toEqual(['T-push', 'stick']);
      await btn('T-push').dispatchEvent('pointerdown', { pointerId: 8, pointerType: 'touch' });
      await stick([1, 0])();
      await btn('T-push').dispatchEvent('pointerup', { pointerId: 8, pointerType: 'touch' });
    });
    await learn(page, 4, 'Hold Butterfly', tap('Butterfly')); // over in the same instant, between two drawn frames
    await learn(page, 5, 'Press Glove / Cover', press('Glove / Cover'));
    await learn(page, 6, 'Hold Post L', press('Post L'));
    await learn(page, 7, 'Hold Post R', press('Post R'));
    await learn(page, 8, 'Press Stand', async () => { await tap('Stand')(); await page.waitForTimeout(300); await tap('Stand')(); });
    await learn(page, 9, 'Press Replay', tap('Replay'));
    await learn(page, 10, 'Press Next', tap('Next'));
    await learn(page, 11, 'Press Pause', async () => { await tap('Pause')(); await page.getByRole('button', { name: 'Resume' }).tap(); });
    await practise(page, (b) => b.tap(), async () => {});
    await expect(page.getByTestId('tutorial-end')).toBeVisible();
    await page.getByTestId('tutorial-end').getByRole('button', { name: 'Main menu' }).tap();
    await expect(page.getByRole('navigation', { name: 'Game modes' })).toBeVisible();
    expect(await records(page)).toBe(0);
  });

  test('every step and the last card fit every phone, clear of the controls', async ({ page }) => {
    test.setTimeout(150_000);
    const bad: string[] = [];
    await page.goto('/');
    await openMode(page, 'Controls tutorial');
    /** Whatever is off the screen, cut off, or over a control. */
    const check = (sel: string) => page.evaluate((sel) => {
      const card = document.querySelector(sel)!, a = card.getBoundingClientRect(), out: string[] = [];
      if (a.left < 0 || a.top < 0 || a.right > innerWidth || a.bottom > innerHeight) out.push('off the screen');
      if (card.scrollHeight > card.clientHeight + 1 || card.scrollWidth > card.clientWidth + 1) out.push('cut off');
      for (const b of card.querySelectorAll('button')) if (b.scrollWidth > b.clientWidth + 1) out.push(`${b.textContent} cut off`);
      const [title, nav] = ['h2', '[class*="tutNav"]'].map((s) => card.querySelector(s)?.getBoundingClientRect());
      if (title && nav && title.right > nav.left && title.bottom > nav.top && title.top < nav.bottom && card.querySelector('h2')!.scrollWidth + title.left > nav.left) out.push('title under the buttons');
      for (const e of document.querySelectorAll('[data-testid="touch-stick"], [data-testid="touch-controls"] button')) {
        const b = e.getBoundingClientRect();
        if (b.left < a.right && a.left < b.right && b.top < a.bottom && a.top < b.bottom) out.push(`over ${e.textContent || 'the stick'}`);
      }
      return out;
    }, sel);
    const SIZES = [[320, 568], [390, 664], [430, 932], [568, 320], [750, 342], [932, 430], [820, 1180]] as const;
    const sizes = async (what: string, sel: string) => {
      for (const [width, height] of SIZES) {
        await page.setViewportSize({ width, height });
        await page.waitForTimeout(60);
        for (const b of await check(sel)) bad.push(`${what}, ${width}x${height}: ${b}`);
      }
    };
    for (let i = 1; i <= 14; i++) {
      await expect(tutorial(page)).toContainText(`Step ${i} of 14`);
      await sizes(`step ${i}`, '[data-testid="tutorial"]');
      if (i === 5) { await page.waitForTimeout(8500); await sizes('hint', '[data-testid="tutorial"]'); }
      if (i > 11) {
        await tutorial(page).getByRole('button', { name: /^Start/ }).tap();
        await expect(tutorial(page).getByRole('button', { name: /^Carry on/ })).toBeVisible({ timeout: 25_000 });
        await sizes(`result ${i}`, '[data-testid="tutorial"]');
      }
      await tutorial(page).getByRole('button', { name: 'Skip this step' }).tap();
    }
    await expect(page.getByTestId('tutorial-end')).toBeVisible();
    await sizes('the last card', '[data-testid="tutorial-end"]');
    expect(bad).toEqual([]);
  });
});
