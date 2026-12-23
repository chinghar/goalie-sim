import { expect, test } from '@playwright/test';

// A screened shot with captions on: the "Screen!" caption appears (without TTS voice), and volume persists.
test('sound: captions work and volume persists', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.addInitScript(() => {
    const said: string[] = [];
    (window as unknown as { said: string[] }).said = said;
    if ('speechSynthesis' in window) speechSynthesis.speak = (u: SpeechSynthesisUtterance) => { said.push(u.text); };
    if (!localStorage.getItem('goalie-sim')) {
      localStorage.setItem('goalie-sim', JSON.stringify({ state: { settings: { a11y: { captions: true } }, setup: { traffic: 'screen' } }, version: 3 }));
    }
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Face a shot' }).click();
  await page.mouse.move(720, 450);
  await expect(page.getByTestId('captions')).toContainText('Screen!', { timeout: 20_000 });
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
