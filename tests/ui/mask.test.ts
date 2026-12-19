import { expect, test, vi } from 'vitest';
import { LOOK } from '../../src/render/look';
import { insideClear, maskShown } from '../../src/ui/mask';

test('no cage bar enters the clear oval', () => {
  expect(LOOK.mask.bars.length).toBeGreaterThan(4);
  for (const [x1, y1, x2, y2] of LOOK.mask.bars)
    for (let t = 0; t <= 1; t += 0.02) expect(insideClear(x1 + (x2 - x1) * t, y1 + (y2 - y1) * t)).toBe(false);
  expect(insideClear(0.5, 0.5)).toBe(true);
  expect(insideClear(0.5 + 0.29, 0.5)).toBe(true);
  expect(insideClear(0.5, 0.5 + 0.28)).toBe(false);
});

test('maskShown: goalie camera on the play screen only', () => {
  const base = { screen: 'play', replayActive: false, camera: 'shooter' as const, settings: { maskView: true } };
  expect(maskShown(base)).toBe(true); // live play is always the goalie view
  expect(maskShown({ ...base, replayActive: true })).toBe(false);
  expect(maskShown({ ...base, replayActive: true, camera: 'goalie' })).toBe(true);
  expect(maskShown({ ...base, screen: 'menu' })).toBe(false);
  expect(maskShown({ ...base, settings: { maskView: false } })).toBe(false);
});

// zustand persist needs window.localStorage, so load a fresh store.
test('saved maskView is checked', async () => {
  vi.resetModules();
  const mem = new Map<string, string>();
  const storage = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => { mem.set(k, v); }, removeItem: (k: string) => { mem.delete(k); } };
  Object.defineProperty(globalThis, 'window', { configurable: true, value: { localStorage: storage } });
  const { useStore } = await import('../../src/ui/store');
  const merge = useStore.persist.getOptions().merge!;
  const load = (settings: object) => merge({ settings }, useStore.getState()).settings;
  expect(load({ maskView: 'yes' }).maskView).toBe(false);
  expect(load({}).maskView).toBe(false);
  expect(load({ maskView: true }).maskView).toBe(true);
});

test('the rim is transparent inside the clear oval', () => {
  const { rx, ry } = LOOK.mask.clear;
  // The radial gradient's offset is distance / half-screen; every oval point sits at or below max(rx, ry) / 0.5.
  expect(LOOK.mask.rimStart).toBeGreaterThanOrEqual(Math.max(rx, ry) / 0.5);
  expect(LOOK.mask.chinStart).toBeGreaterThan(0.5 + ry);
});
