import { expect, test, vi } from 'vitest';

// Shooter level is fixed to Pro, crowd is always enabled when arena has a crowd, and colorMode defaults to redGreen.
test('the store normalizes level to pro, crowd to true, and defaults colorMode to redGreen', async () => {
  vi.resetModules();
  const mem = new Map<string, string>();
  const storage = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => { mem.set(k, v); }, removeItem: (k: string) => { mem.delete(k); } };
  Object.defineProperty(globalThis, 'window', { configurable: true, value: { localStorage: storage } });
  const { useStore } = await import('../../src/ui/store');
  expect(useStore.getState().settings.level).toBe('pro');
  expect(useStore.getState().settings.crowd).toBe(true);
  expect(useStore.getState().settings.a11y.colorMode).toBe('redGreen');
  const merge = useStore.persist.getOptions().merge!;
  const load = (settings: object) => merge({ settings }, useStore.getState()).settings;
  expect(load({ level: 'junior' }).level).toBe('pro');
  expect(load({ level: 'youth' }).level).toBe('pro');
  expect(load({ level: 'mite' }).level).toBe('pro');
  expect(load({ crowd: false }).crowd).toBe(true);
  expect(load({}).a11y.colorMode).toBe('redGreen');
  expect(load({ a11y: { colorMode: 'standard' } }).a11y.colorMode).toBe('standard');
});
