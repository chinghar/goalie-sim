import { expect, test, vi } from 'vitest';

// Saved shooter level is checked on load: anything but youth, junior or pro loads as Pro.
test('the store checks the saved level on load', async () => {
  vi.resetModules();
  const mem = new Map<string, string>();
  const storage = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => { mem.set(k, v); }, removeItem: (k: string) => { mem.delete(k); } };
  Object.defineProperty(globalThis, 'window', { configurable: true, value: { localStorage: storage } });
  const { useStore } = await import('../../src/ui/store');
  expect(useStore.getState().settings.level).toBe('pro');
  const merge = useStore.persist.getOptions().merge!;
  const load = (settings: object) => merge({ settings }, useStore.getState()).settings.level;
  expect(load({ level: 'junior' })).toBe('junior');
  expect(load({ level: 'youth' })).toBe('youth');
  expect(load({ level: 'mite' })).toBe('pro');
  expect(load({ level: 3 })).toBe('pro');
  expect(load({})).toBe('pro');
});
