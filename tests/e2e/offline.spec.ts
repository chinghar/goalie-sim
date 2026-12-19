import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';

// Offline play: after one visit the service worker serves the game with no connection.
test.use({ serviceWorkers: 'allow' });

test('offline: plays a shot with no connection after one visit', async ({ page, context }) => {
  expect(readFileSync('dist/sw.js', 'utf8')).not.toContain('__BUILD_ID__');
  await page.goto('/');
  await page.evaluate(async () => { await navigator.serviceWorker.ready; });
  await page.reload(); // now the worker controls the page
  await page.getByRole('button', { name: 'Face a shot' }).click();
  await expect(page.getByTestId('outcome')).toBeVisible({ timeout: 25_000 }); // warms the cache
  await context.setOffline(true);
  await page.reload();
  await page.getByRole('button', { name: 'Face a shot' }).click();
  await expect(page.getByTestId('outcome')).toBeVisible({ timeout: 25_000 });
});
