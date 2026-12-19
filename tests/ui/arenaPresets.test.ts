import { expect, test, vi } from 'vitest';
import { iceDarkening, wearStrokes } from '../../src/render/broadcast/iceWear';
import { ARENA_IDS, LOOK, type ArenaId } from '../../src/render/look';
import { resolveArena } from '../../src/ui/arena';

test('resolveArena: ids pass through, rotate spreads, junk is pro', () => {
  expect(resolveArena('night', 0.9)).toBe('night');
  expect([0, 0.3, 0.6, 0.99].map((r) => resolveArena('rotate', r))).toEqual(['pro', 'barn', 'practice', 'night']);
  expect(resolveArena('moon', 0.5)).toBe('pro');
  expect(resolveArena(undefined, 0.5)).toBe('pro');
});

test("pro preset is today's look", () => {
  expect(LOOK.arenas.pro.colors).toBe(LOOK.arena);
  expect(LOOK.arenas.pro.light).toBe(LOOK.light);
  expect(LOOK.arenas.pro).toMatchObject({ crowdFill: 1, crowdNoise: 1, wearScale: 1 });
  expect(wearStrokes(1)).toEqual(wearStrokes());
});

test('spec shape: practice empty and silent, barn half full and quieter, night full', () => {
  const a = LOOK.arenas;
  expect(a.practice).toMatchObject({ crowdFill: 0, crowdNoise: 0 });
  expect(a.barn.crowdFill).toBeCloseTo(0.5, 1);
  expect(a.barn.crowdNoise).toBeLessThan(1);
  expect(a.barn.wearScale).toBeCloseTo(2, 1);
  expect(a.practice.wearScale).toBeLessThan(0.3);
  expect(a.night.crowdFill).toBe(1);
  expect(a.night.grade.vignette).toBeGreaterThan(LOOK.grade.vignette);
});

test('puck stays visible: every preset ice at least 90% as bright as pro', () => {
  const bright = (id: ArenaId) => {
    const p = LOOK.arenas[id];
    // Light reaching the ice: hemisphere + environment + key (cos of its angle on the ice ~0.7), times exposure and the grade's white balance.
    const lit = (p.light.hemisphere + p.light.environment + 0.7 * p.light.key) * p.light.exposure * ((p.grade.whites[0] + p.grade.whites[1] + p.grade.whites[2]) / 3);
    return lit * (1 - iceDarkening(wearStrokes(p.wearScale), LOOK.ice.wearAlpha, LOOK.ice.wearColor, LOOK.ice.wearPxPerFt));
  };
  expect(iceDarkening(wearStrokes(2), LOOK.ice.wearAlpha, LOOK.ice.wearColor, LOOK.ice.wearPxPerFt)).toBeGreaterThan(0);
  for (const id of ARENA_IDS) expect(bright(id)).toBeGreaterThanOrEqual(0.9 * bright('pro'));
});

// Saved settings: a bad arena loads as pro; rotate is kept. zustand persist needs window.localStorage, so load a fresh store.
test('saved arena is checked on load', async () => {
  vi.resetModules();
  const mem = new Map<string, string>();
  const storage = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => { mem.set(k, v); }, removeItem: (k: string) => { mem.delete(k); } };
  Object.defineProperty(globalThis, 'window', { configurable: true, value: { localStorage: storage } });
  const { useStore } = await import('../../src/ui/store');
  const merge = useStore.persist.getOptions().merge!;
  for (const [saved, want] of [['moon', 'pro'], ['rotate', 'rotate'], ['barn', 'barn'], [undefined, 'pro']] as const) {
    expect(merge({ settings: { arena: saved } }, useStore.getState()).settings.arena).toBe(want);
  }
});
