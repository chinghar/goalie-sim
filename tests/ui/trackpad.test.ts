import { expect, test, vi } from 'vitest';

test('scalePointer: reach 0.5 doubles and clamps; reach 1 is identity', async () => {
  const { scalePointer } = await import('../../src/ui/input');
  expect(scalePointer(0.25, 0.5)).toBe(0.5);
  expect(scalePointer(-0.75, 0.5)).toBe(-1);
  expect(scalePointer(0.4, 1)).toBe(0.4);
  expect(scalePointer(0.2, 0.1)).toBeCloseTo(0.2 / 0.3, 9); // reach floor 0.3
});

// zustand persist needs window.localStorage, so load a fresh store.
test('saved trackpad settings are checked', async () => {
  vi.resetModules();
  const mem = new Map<string, string>();
  const storage = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => { mem.set(k, v); }, removeItem: (k: string) => { mem.delete(k); } };
  Object.defineProperty(globalThis, 'window', { configurable: true, value: { localStorage: storage } });
  const { useStore } = await import('../../src/ui/store');
  const merge = useStore.persist.getOptions().merge!;
  const load = (settings: object) => merge({ settings }, useStore.getState()).settings;
  expect(load({ trackpadAim: 'yes', trackpadReach: 5 })).toMatchObject({ trackpadAim: false, trackpadReach: 0.5 });
  expect(load({ trackpadAim: true, trackpadReach: 0.35 })).toMatchObject({ trackpadAim: true, trackpadReach: 0.35 });
  expect(load({ trackpadReach: 'x' })).toMatchObject({ trackpadAim: false, trackpadReach: 0.5 });
});

test('aimReach: only mouse pointers with Trackpad aim on are scaled', async () => {
  const { aimReach } = await import('../../src/ui/input');
  const on = { trackpadAim: true, trackpadReach: 0.5 };
  expect(aimReach('mouse', on)).toBe(0.5);
  expect(aimReach('pen', on)).toBe(1);
  expect(aimReach('touch', on)).toBe(1);
  expect(aimReach('mouse', { trackpadAim: false, trackpadReach: 0.5 })).toBe(1);
});
