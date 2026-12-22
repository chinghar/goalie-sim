import { expect, test } from '@playwright/test';

test('vr: Enter VR is hidden when WebXR is not supported', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'Face a shot' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Enter VR' })).toHaveCount(0);
});

test('vr: Enter VR shows when immersive-vr is supported and reports error if session fails', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'xr', {
      configurable: true,
      value: {
        isSessionSupported: async (mode: string) => mode === 'immersive-vr',
        requestSession: async () => { throw new Error('no headset'); },
      },
    });
  });

  await page.goto('/');
  const btn = page.getByRole('button', { name: 'Enter VR' });
  await expect(btn).toBeVisible();
  await btn.click();
  await expect(page.getByText('Could not start the VR session.')).toBeVisible();
});
