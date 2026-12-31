import { expect, test } from 'vitest';
import { MODE_INFO } from '../../src/ui/drills';

// zustand persist needs window.localStorage, so load the store after adding one.
Object.defineProperty(globalThis, 'window', { configurable: true, value: { localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} } } });
const { useStore } = await import('../../src/ui/store');
type UIState = ReturnType<typeof useStore.getState>;

const start = useStore.getInitialState();
const load = (saved: unknown): UIState => useStore.persist.getOptions().merge!(saved, start) as UIState;
const JUNK = [undefined, null, 7, -1e9, 'ultra', '', true, {}, [], NaN];

test('any one damaged setting falls back to a value the game can open with', () => {
  for (const key of Object.keys(start.settings)) {
    for (const junk of JUNK) {
      const { settings: s } = load({ settings: { ...start.settings, [key]: junk } });
      const what = `${key} = ${String(junk)}`;
      expect(MODE_INFO[s.mode], what).toBeDefined();
      expect(['low', 'medium', 'high'], what).toContain(s.quality);
      expect([1, 0.5, 0.25], what).toContain(s.timeScale);
      expect(['point', 'slot', 'breakaway', 'oneTimer'], what).toContain(s.preset);
      expect(s.heightFt >= 5 && s.heightFt <= 6.67, what).toBe(true);
      expect(Number.isFinite(s.lagMs), what).toBe(true);
    }
  }
});

test('any one damaged shot setup choice falls back to automatic', () => {
  for (const key of Object.keys(start.setup)) {
    for (const junk of ['ultra', true, {}, [], NaN, -1e9]) expect(load({ setup: { ...start.setup, [key]: junk } }).setup, `${key} = ${String(junk)}`).toEqual(start.setup);
  }
});

test('good saved settings and shot setup are kept', () => {
  const settings = { ...start.settings, mode: 'imported', quality: 'high', timeScale: 0.25, preset: 'oneTimer', readingStyle: 'blackout', touchControls: 'off', heightFt: 62 / 12, lagMs: 42 };
  const setup = { shotType: 'slap', speedMph: 90, release: { x: 60, y: -10 }, target: { y: 1, z: 3 }, handedness: 'L', traffic: 'tip', puckMotion: 'knuckle' };
  const s = load({ settings, setup });
  expect(s.settings).toEqual(settings);
  expect(s.setup).toEqual(setup);
  expect(load({ settings: { ...settings, heightFt: 80 / 12 } }).settings.heightFt).toBe(80 / 12);
});
