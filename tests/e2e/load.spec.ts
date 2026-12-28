import { expect, test } from '@playwright/test';

test('without background threads the players are sculpted on the page, and a shot plays to its end', async ({ page }) => {
  await page.addInitScript(() => { Reflect.deleteProperty(window, 'Worker'); });
  await page.goto('/');
  await page.getByRole('button', { name: 'Face a shot' }).click();
  await expect(page.getByTestId('outcome')).toBeVisible({ timeout: 40_000 });
});

test('the page has an icon, a link preview and a home-screen manifest, and every file they name exists', async ({ page }) => {
  const missing: string[] = [];
  page.on('response', (r) => { if (r.status() >= 400) missing.push(r.url()); });
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'Face a shot' })).toBeVisible();
  const head = await page.evaluate(() => ({
    links: [...document.querySelectorAll<HTMLLinkElement>('link[rel=icon], link[rel=apple-touch-icon], link[rel=manifest]')].map((l) => l.href),
    image: document.querySelector<HTMLMetaElement>('meta[property="og:image"]')!.content,
    texts: ['meta[name=description]', 'meta[property="og:title"]', 'meta[property="og:description"]'].map((q) => document.querySelector<HTMLMetaElement>(q)!.content),
  }));
  expect(head.links).toHaveLength(4);
  for (const t of head.texts) expect(t.length).toBeGreaterThan(10);
  // The preview's address is the live site's: check the same file in this build.
  expect(head.image).toMatch(/^https:\/\/chinghar\.github\.io\/goalie-sim\/[\w.-]+$/);
  const manifestUrl = head.links.find((l) => l.endsWith('.webmanifest'))!;
  const manifest = await (await page.request.get(manifestUrl)).json() as { start_url: string; display: string; icons: { src: string; sizes: string; type: string }[] };
  expect(new URL(manifest.start_url, manifestUrl).pathname).toBe('/');
  expect(manifest.display).toBe('standalone');
  const size = (url: string) => page.evaluate(async (u) => { const i = new Image(); i.src = u; await i.decode(); return `${i.naturalWidth}x${i.naturalHeight}`; }, url);
  for (const i of manifest.icons) {
    const url = new URL(i.src, manifestUrl).href;
    expect((await page.request.get(url)).headers()['content-type']).toContain(i.type);
    if (i.sizes !== 'any') expect(await size(url)).toBe(i.sizes);
  }
  expect(await size(`/${head.image.split('/').pop()}`)).toBe('1200x630');
  expect(await size('/icon-180.png')).toBe('180x180');
  expect(missing).toEqual([]);
});
