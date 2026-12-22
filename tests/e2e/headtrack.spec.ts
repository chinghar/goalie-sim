import { expect, test } from '@playwright/test';

test('head tracking: turn on with mock webcam, adjust strength, recenter, turn off stops tracks, stays off on reload', async ({ page }) => {
  await page.addInitScript(() => {
    const w = window as unknown as { __tracks?: MediaStreamTrack[] };
    w.__tracks = [];
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: {
        getUserMedia: async () => {
          const c = document.createElement('canvas');
          c.width = 64; c.height = 48;
          const ctx = c.getContext('2d')!;
          ctx.fillStyle = 'rgb(210, 165, 135)';
          ctx.fillRect(24, 16, 16, 16);
          const stream = c.captureStream(15);
          w.__tracks!.push(...stream.getTracks());
          return stream;
        },
      },
    });
  });

  await page.goto('/');
  await page.getByRole('button', { name: 'Settings' }).click();
  const row = page.locator('div', { hasText: /^Head tracking \(experimental\)/ });
  await row.getByRole('button', { name: 'On' }).click();
  await expect(page.getByRole('button', { name: 'Recenter head' })).toBeVisible();
  await page.getByLabel('Head tracking strength').fill('50');
  await page.getByRole('button', { name: 'Recenter head' }).click();

  // Clicking On again while already active is a no-op (does not open a second track).
  await row.getByRole('button', { name: 'On' }).click();
  const count = await page.evaluate(() => (window as unknown as { __tracks: MediaStreamTrack[] }).__tracks.length);
  expect(count).toBe(1);

  // Turning off stops the webcam track immediately.
  await row.getByRole('button', { name: 'Off' }).click();
  await expect(page.getByRole('button', { name: 'Recenter head' })).toHaveCount(0);
  const states = await page.evaluate(() => (window as unknown as { __tracks: MediaStreamTrack[] }).__tracks.map((t) => t.readyState));
  expect(states).toEqual(['ended']);

  // Reloading keeps head tracking Off (never auto-starts webcam).
  await page.reload();
  await page.getByRole('button', { name: 'Settings' }).click();
  await expect(page.getByRole('button', { name: 'Recenter head' })).toHaveCount(0);
});

test('head tracking: external webcam disconnect resets toggle and shows notice', async ({ page }) => {
  await page.addInitScript(() => {
    const w = window as unknown as { __tracks?: MediaStreamTrack[] };
    w.__tracks = [];
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: {
        getUserMedia: async () => {
          const c = document.createElement('canvas');
          c.width = 64; c.height = 48;
          c.getContext('2d')!.fillRect(0, 0, 64, 48);
          const stream = c.captureStream(15);
          w.__tracks!.push(...stream.getTracks());
          return stream;
        },
      },
    });
  });

  await page.goto('/');
  await page.getByRole('button', { name: 'Settings' }).click();
  const row = page.locator('div', { hasText: /^Head tracking \(experimental\)/ });
  await row.getByRole('button', { name: 'On' }).click();
  await expect(page.getByRole('button', { name: 'Recenter head' })).toBeVisible();
  await page.evaluate(() => {
    const t = (window as unknown as { __tracks: MediaStreamTrack[] }).__tracks[0]!;
    t.dispatchEvent(new Event('ended'));
  });
  await expect(page.getByText('Webcam disconnected.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Recenter head' })).toHaveCount(0);
});

test('head tracking: denied webcam shows a clear message and stays off', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: {
        getUserMedia: async () => {
          const err = new Error('denied');
          err.name = 'NotAllowedError';
          throw err;
        },
      },
    });
  });

  await page.goto('/');
  await page.getByRole('button', { name: 'Settings' }).click();
  const row = page.locator('div', { hasText: /^Head tracking \(experimental\)/ });
  await row.getByRole('button', { name: 'On' }).click();
  await expect(page.getByText('Camera access was denied.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Recenter head' })).toHaveCount(0);
});
