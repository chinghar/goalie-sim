import { expect, test } from '@playwright/test';

test('without background threads the players are sculpted on the page, and a shot plays to its end', async ({ page }) => {
  await page.addInitScript(() => { Reflect.deleteProperty(window, 'Worker'); });
  await page.goto('/');
  await page.getByRole('button', { name: 'Face a shot' }).click();
  await expect(page.getByTestId('outcome')).toBeVisible({ timeout: 40_000 });
});
