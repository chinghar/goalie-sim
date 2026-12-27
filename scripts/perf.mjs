// Measures the production build in a real browser on the real GPU. Local only; not part of the game or the tests.
//   node scripts/perf.mjs [--url http://localhost:4173] [--runs 3] [--q low,medium,high] [--size desktop,phone] [--throttle 4] [--shots 20] [--out file.json] [--capped] [--load]
// The frame cap is off, so "frame" is the time a frame really needs (the slower of CPU and GPU), and "cpu" includes waiting
// for the GPU. With --capped the browser runs at the screen's rate and "cpu" is script time alone.
// --load measures loading only.
import { writeFileSync } from 'node:fs';
import { chromium } from '@playwright/test';

const arg = (name, dflt) => { const i = process.argv.indexOf(`--${name}`); return i < 0 ? dflt : process.argv[i + 1]; };
const url = arg('url', 'http://localhost:4173');
const runs = Number(arg('runs', 3)), throttle = Number(arg('throttle', 1)), shots = Number(arg('shots', 0));
const SIZES = { desktop: { width: 1440, height: 900, scale: 2 }, phone: { width: 390, height: 844, scale: 3 } };
const SEED = 11; // ends in a goal with no input

/** Runs in the page before the game: counts what the game sends to WebGL and times each frame. */
function probe(cfg) {
  crypto.getRandomValues = (a) => a.fill(cfg.seed);
  Math.random = () => 0.5;
  localStorage.setItem('goalie-sim', JSON.stringify({ state: { settings: { quality: cfg.quality, difficulty: 'college', preset: 'slot' } }, version: 1 }));
  const P = window.perf = { draws: 0, tris: 0, passes: 0, uploads: 0, buffers: 0, textures: 0, frames: [], cpu: [], gaps: [], on: false };
  const G = WebGL2RenderingContext.prototype;
  const wrap = (name, f) => { const old = G[name]; G[name] = function (...a) { f(a); return old.apply(this, a); }; };
  const tri = (mode, n) => (mode === 4 ? n / 3 : mode === 5 || mode === 6 ? n - 2 : 0);
  wrap('drawElements', (a) => { P.draws++; P.tris += tri(a[0], a[1]); });
  wrap('drawArrays', (a) => { P.draws++; P.tris += tri(a[0], a[2]); });
  wrap('drawElementsInstanced', (a) => { P.draws++; P.tris += tri(a[0], a[1]) * a[4]; });
  wrap('drawArraysInstanced', (a) => { P.draws++; P.tris += tri(a[0], a[2]) * a[3]; });
  wrap('bindFramebuffer', () => { P.passes++; });
  for (const n of ['bufferData', 'bufferSubData', 'texImage2D', 'texSubImage2D']) wrap(n, () => { P.uploads++; });
  wrap('createBuffer', () => { P.buffers++; }); wrap('deleteBuffer', () => { P.buffers--; });
  wrap('createTexture', () => { P.textures++; }); wrap('deleteTexture', () => { P.textures--; });
  const raf = window.requestAnimationFrame.bind(window);
  let cpu = 0, last = 0, d = 0, t = 0;
  window.requestAnimationFrame = (f) => raf((now) => { const s = performance.now(); try { f(now); } finally { cpu += performance.now() - s; } });
  const tick = (now) => {
    if (last) { P.gaps.push(now - last); if (P.on) { P.frames.push(now - last); P.cpu.push(cpu); P.d.push(P.draws - d); P.t.push(P.tris - t); } }
    last = now; cpu = 0; d = P.draws; t = P.tris;
    raf(tick);
  };
  raf(tick);
  // When the menu can be used and when the scene appears, by the page's own clock.
  new MutationObserver(() => {
    if (!P.usable && [...document.querySelectorAll('button')].some((b) => b.textContent.startsWith('Face a shot'))) P.usable = performance.now();
    if (!P.scene && document.querySelector('[class*="coverGone"]')) P.scene = performance.now();
  }).observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ['class'] });
  P.start = () => { P.frames = []; P.cpu = []; P.d = []; P.t = []; P.gaps = []; P.on = true; };
  P.stop = () => { P.on = false;
    const avg = (a) => a.reduce((x, y) => x + y, 0) / (a.length || 1), p95 = (a) => [...a].sort((x, y) => x - y)[Math.floor(a.length * 0.95)] ?? 0;
    return { frame: avg(P.frames), frame95: p95(P.frames), cpu: avg(P.cpu), draws: avg(P.d), ktris: avg(P.t) / 1000, freeze: Math.max(0, ...P.gaps) }; };
}

const uncapped = process.argv.includes('--capped') ? [] : ['--disable-frame-rate-limit', '--disable-gpu-vsync'];
const browser = await chromium.launch({ args: [...uncapped, '--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--js-flags=--expose-gc'] });

async function open(quality, size) {
  const s = SIZES[size];
  const page = await browser.newPage({ viewport: { width: s.width, height: s.height }, deviceScaleFactor: s.scale });
  page.on('pageerror', (e) => console.error('PAGE ERROR', e.message));
  await page.addInitScript(probe, { quality, seed: SEED });
  if (throttle > 1) await (await page.context().newCDPSession(page)).send('Emulation.setCPUThrottlingRate', { rate: throttle });
  await page.goto(url, { waitUntil: 'commit' });
  await page.getByRole('button', { name: 'Face a shot' }).waitFor();
  await page.waitForFunction(() => document.querySelector('[class*="coverGone"]'));
  return { page, load: await page.evaluate(() => ({ usable: window.perf.usable, scene: window.perf.scene, freeze: Math.max(0, ...window.perf.gaps) })) };
}

async function measure(page, ms) {
  await page.evaluate(() => window.perf.start());
  await page.waitForTimeout(ms);
  return page.evaluate(() => window.perf.stop());
}

async function scenes(quality, size) {
  const { page, load } = await open(quality, size);
  const out = { load };
  if (process.argv.includes('--load')) { await page.close(); return out; }
  await page.waitForTimeout(1200);
  out.menu = await measure(page, 2000);
  await page.getByRole('button', { name: 'Face a shot' }).click();
  await page.waitForTimeout(1200);
  await page.keyboard.press('Space'); // skip the count
  out.live = await measure(page, 1700);
  await page.getByTestId('outcome').waitFor({ timeout: 30_000 });
  out.goal = await measure(page, 2000);
  await page.getByRole('button', { name: /^Replay/ }).first().click();
  out.replay = await measure(page, 1800);
  out.counts = await page.evaluate(() => ({ buffers: window.perf.buffers, textures: window.perf.textures }));
  await page.close();
  const ot = await open(quality, size);
  await ot.page.getByRole('navigation', { name: 'Game modes' }).getByRole('button', { name: /^Play/ }).click();
  await ot.page.getByRole('button', { name: /3-on-3 Overtime/ }).click();
  await ot.page.locator('dialog [data-primary]').click();
  await ot.page.waitForTimeout(1200);
  await ot.page.keyboard.press('Space');
  await ot.page.waitForTimeout(1500);
  out.overtime = await measure(ot.page, 2500);
  await ot.page.close();
  return out;
}

if (shots) {
  // Memory: play many shots and compare the heap and the GPU objects after the 2nd and the last.
  const { page } = await open(arg('q', 'medium'), 'desktop');
  const read = () => page.evaluate(() => { window.gc?.(); return { heapMB: performance.memory.usedJSHeapSize / 1048576, buffers: window.perf.buffers, textures: window.perf.textures }; });
  await page.getByRole('button', { name: 'Face a shot' }).click();
  let first;
  for (let i = 1; i <= shots; i++) {
    await page.getByTestId('outcome').waitFor({ timeout: 30_000 });
    if (i === 2) first = await read();
    if (i < shots) { await page.keyboard.press('KeyN'); await page.getByTestId('outcome').waitFor({ state: 'detached' }); }
  }
  console.log('after 2 shots', first, `after ${shots}`, await read());
} else {
  const all = {};
  for (const size of arg('size', 'desktop,phone').split(',')) for (const q of arg('q', 'low,medium,high').split(',')) {
    const list = [];
    for (let i = 0; i < runs; i++) list.push(await scenes(q, size));
    all[`${size} ${q}`] = list;
    for (const sc of ['load', 'menu', 'live', 'goal', 'replay', 'overtime', 'counts'].filter((k) => list[0][k])) {
      const cols = Object.keys(list[0][sc]).map((k) => { const v = list.map((r) => r[sc][k]); return `${k} ${(v.reduce((a, b) => a + b, 0) / v.length).toFixed(1)} (${Math.min(...v).toFixed(1)}-${Math.max(...v).toFixed(1)})`; });
      console.log(`${size} ${q} ${sc}:`.padEnd(26), cols.join('  '));
    }
  }
  if (arg('out')) writeFileSync(arg('out'), JSON.stringify(all));
}
await browser.close();
