import { expect, test } from '@playwright/test';

// A screened shot with captions on: the "Screen!" caption appears (without TTS voice), and volume persists.
test('sound: captions work and volume persists', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.addInitScript(() => {
    // A fixed shot seed whose play really has a screen: players in motion do not always line up for one.
    crypto.getRandomValues = ((a: Uint32Array) => a.fill(11)) as typeof crypto.getRandomValues;
    const said: string[] = [];
    (window as unknown as { said: string[] }).said = said;
    // Keep every caption line shown: newer sounds can push one off the screen between two looks.
    const shown: string[] = [];
    (window as unknown as { shown: string[] }).shown = shown;
    new MutationObserver(() => {
      const text = document.querySelector('[data-testid="captions"]')?.textContent;
      if (text) shown.push(text);
    }).observe(document, { childList: true, characterData: true, subtree: true });
    if ('speechSynthesis' in window) speechSynthesis.speak = (u: SpeechSynthesisUtterance) => { said.push(u.text); };
    if (!localStorage.getItem('goalie-sim')) {
      localStorage.setItem('goalie-sim', JSON.stringify({ state: { settings: { a11y: { captions: true } }, setup: { traffic: 'screen' } }, version: 3 }));
    }
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Face a shot' }).click();
  await page.mouse.move(720, 450);
  await expect.poll(() => page.evaluate(() => (window as unknown as { shown: string[] }).shown.join('\n')), { timeout: 20_000 }).toContain('Screen!');
  if (await page.evaluate(() => 'speechSynthesis' in window)) {
    expect(await page.evaluate(() => (window as unknown as { said: string[] }).said)).toEqual([]);
  }
  await expect(page.getByTestId('outcome')).toBeVisible({ timeout: 20_000 });

  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Settings' }).click();
  await page.getByLabel('Volume').fill('40');
  await page.screenshot({ path: 'test-results/screens/sound-settings.png' });
  await page.reload();
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('goalie-sim')!).state.settings);
  expect(saved).toMatchObject({ volume: 0.4 });
  expect(errors).toEqual([]);
});
