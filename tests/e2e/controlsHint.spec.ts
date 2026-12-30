import { expect, test } from '@playwright/test';

test('controls stay on screen, H hides them, and that is remembered', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 640 });
  await page.goto('/');
  await page.getByRole('button', { name: 'Face a shot' }).click();
  const list = page.getByTestId('controls-hint');
  await expect(list).toBeVisible();
  await expect(list).toContainText('Butterfly');
  await expect(page.getByTestId('outcome')).toBeVisible({ timeout: 25_000 });
  await expect(list).toBeVisible(); // still there with the result up
  const a = (await list.boundingBox())!, b = (await page.getByTestId('result').boundingBox())!;
  expect(a.x + a.width).toBeLessThan(b.x);
  await page.keyboard.press('h');
  await expect(list).toHaveCount(0);
  await page.reload();
  await page.getByRole('button', { name: 'Face a shot' }).click();
  await expect(page.getByTestId('controls-button')).toHaveText('Show controls (H)');
  await expect(list).toHaveCount(0);
  await page.getByTestId('controls-button').click();
  await expect(list).toBeVisible();
});
