import * as THREE from 'three';
import { expect, test, vi } from 'vitest';
import { gearShapes } from '../../src/render/gear';
import { gearColors, sanitizeGear } from '../../src/render/look';
import { GEAR_PRESETS } from '../../src/ui/gearPresets';

const hasColor = (g: THREE.BufferGeometry, hex: string) => {
  const c = new THREE.Color(hex), a = g.attributes.color;
  for (let i = 0; i < a.count; i++) if (Math.abs(a.getX(i) - c.r) < 1e-4 && Math.abs(a.getY(i) - c.g) < 1e-4 && Math.abs(a.getZ(i) - c.b) < 1e-4) return true;
  return false;
};

test('Classic is today\'s look', () => {
  const c = gearColors(GEAR_PRESETS.classic);
  expect([c.main, c.trim, c.accent]).toEqual(['#f3f5f8', '#2f4d78', '#2f4d78']);
  expect(c.stripes).toBe(false);
  // Chest protector and mask shell were white before the designer (Medium/High).
  const shapes = gearShapes(c);
  expect(hasColor(shapes.parts.torso, '#f3f5f8')).toBe(true);
  expect(hasColor(shapes.parts.head, '#f3f5f8')).toBe(true);
  expect(hasColor(shapes.parts.torso, '#2f4d78')).toBe(true); // the accent band stays
});

test('saved gear is checked per slot', () => {
  expect(sanitizeGear({ main: '#ff0000', padStyle: 'zigzag' })).toEqual(GEAR_PRESETS.classic);
  expect(sanitizeGear(undefined)).toEqual(GEAR_PRESETS.classic);
  expect(sanitizeGear({ main: 'constructor', trim: 'toString', mask: '__proto__' })).toEqual(GEAR_PRESETS.classic);
  expect(sanitizeGear({ main: 'teal', padStyle: 'stripes' })).toEqual({ ...GEAR_PRESETS.classic, main: 'teal', padStyle: 'stripes' });
});

test('gear shapes carry the chosen colours, butterfly pad included', () => {
  const black = gearColors(GEAR_PRESETS.midnight).main;
  const mid = gearShapes(gearColors(GEAR_PRESETS.midnight));
  expect(hasColor(mid.parts.glove, black)).toBe(true);
  expect(hasColor(mid.lyingPad, black)).toBe(true);
  expect(hasColor(mid.parts.head, gearColors(GEAR_PRESETS.midnight).mask)).toBe(true);
  const classic = gearShapes(gearColors(GEAR_PRESETS.classic));
  expect(hasColor(classic.parts.glove, black)).toBe(false);
  expect(hasColor(classic.lyingPad, black)).toBe(false);
});

test('gear shapes are cached per colour set; a new set disposes the old shapes', () => {
  const a = gearShapes(gearColors(GEAR_PRESETS.sunrise));
  expect(gearShapes(gearColors(GEAR_PRESETS.sunrise))).toBe(a);
  const spy = vi.spyOn(a.parts.glove, 'dispose');
  const b = gearShapes(gearColors(GEAR_PRESETS.forest));
  expect(b).not.toBe(a);
  expect(spy).toHaveBeenCalled();
});

test('the store checks saved gear on load', async () => {
  vi.resetModules();
  const mem = new Map<string, string>();
  const storage = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => { mem.set(k, v); }, removeItem: (k: string) => { mem.delete(k); } };
  Object.defineProperty(globalThis, 'window', { configurable: true, value: { localStorage: storage } });
  const { useStore } = await import('../../src/ui/store');
  const merge = useStore.persist.getOptions().merge!;
  const load = (settings: object) => merge({ settings }, useStore.getState()).settings;
  expect(load({ gear: { main: 'bogus' } }).gear).toEqual(GEAR_PRESETS.classic);
  expect(load({}).gear).toEqual(GEAR_PRESETS.classic);
  expect(load({ gear: GEAR_PRESETS.forest }).gear).toEqual(GEAR_PRESETS.forest);
  // The old Classic had silver trim. It becomes today's Classic; a design of the player's own stays.
  const migrate = useStore.persist.getOptions().migrate!;
  const from = (gear: object, ver: number) => (migrate({ settings: { gear } }, ver) as { settings: { gear: object } }).settings.gear;
  const old = { ...GEAR_PRESETS.classic, trim: 'silver' };
  expect(from({ ...old }, 5)).toEqual(GEAR_PRESETS.classic);
  expect(from({ ...old, mask: 'red' }, 5)).toEqual({ ...old, mask: 'red' });
  expect(from({ ...old }, 6)).toEqual(old);
});
