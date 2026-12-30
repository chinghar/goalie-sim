import { expect, test } from '@playwright/test';

test.use({ serviceWorkers: 'block' });

test('visitor counts: on Vercel only, and a share link\'s contents are never sent', async ({ page, baseURL }) => {
  const asked: string[] = [];
  page.on('request', (r) => { if (r.url().includes('/_vercel/')) asked.push(r.url()); });
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'Face a shot' })).toBeVisible();
  expect(asked).toEqual([]);

  // The same build, served as if from Vercel, with a stand-in for Vercel's script.
  await page.route('https://goaliesim.vercel.app/**', async (route) => {
    const { pathname } = new URL(route.request().url());
    if (pathname.startsWith('/_vercel/')) return route.fulfill({ contentType: 'text/javascript', body: '' });
    return route.fulfill({ response: await route.fetch({ url: baseURL + pathname }) });
  });
  await page.goto('https://goaliesim.vercel.app/?embed=0#c=secret');
  await expect(page.getByRole('button', { name: 'Face a shot' })).toBeVisible();
  expect(asked).toEqual(['https://goaliesim.vercel.app/_vercel/insights/script.js']);
  const sent = await page.evaluate(() => {
    const queue = (window as unknown as { vaq: [string, (e: object) => object][] }).vaq;
    return queue.find(([name]) => name === 'beforeSend')![1]({ type: 'pageview', url: 'https://goaliesim.vercel.app/?a=1#c=secret' });
  });
  expect(sent).toEqual({ type: 'pageview', url: 'https://goaliesim.vercel.app/' });
});
