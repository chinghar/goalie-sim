import { describe, expect, it } from 'vitest';
import { addArrowKeys, DEFAULT_KEYS, DEFAULT_PAD, defaultA11y, keyAction, keyLabel, padLabel, rebindKey, rebindPad, sanitizeA11y } from '../../src/ui/bindings';

describe('rebinding', () => {
  it('moves a key and frees the old owner', () => {
    const before = JSON.stringify(DEFAULT_KEYS);
    const r = rebindKey(DEFAULT_KEYS, 'butterfly', 'KeyQ');
    if (r === 'reserved') throw new Error('reserved');
    expect(r.keys.butterfly).toEqual(['KeyQ']);
    expect(r.keys.postL).toEqual([]);
    expect(r.freed).toBe('postL');
    expect(JSON.stringify(DEFAULT_KEYS)).toBe(before);
  });
  it('keeps one of two keys when rebinding to a sibling', () => {
    const r = rebindKey(DEFAULT_KEYS, 'tpush', 'ShiftLeft');
    if (r === 'reserved') throw new Error('reserved');
    expect(r.keys.tpush).toEqual(['ShiftLeft']);
    expect(r.freed).toBeNull();
  });
  it('refuses reserved keys and buttons', () => {
    expect(rebindKey(DEFAULT_KEYS, 'left', 'Escape')).toBe('reserved');
    expect(rebindKey(DEFAULT_KEYS, 'left', 'Tab')).toBe('reserved');
    expect(rebindPad(DEFAULT_PAD, 'next', 9)).toBe('reserved');
  });
  it('rebinds pad buttons', () => {
    const r = rebindPad(DEFAULT_PAD, 'replay', 0);
    if (r === 'reserved') throw new Error('reserved');
    expect(r.pad.replay).toEqual([0]);
    expect(r.pad.butterfly).toEqual([7]);
    expect(r.freed).toBeNull();
  });
});

describe('lookup and labels', () => {
  it('finds actions', () => {
    expect(keyAction(DEFAULT_KEYS, 'ShiftRight')).toBe('tpush');
    expect(keyAction(DEFAULT_KEYS, 'KeyZ')).toBeNull();
  });
  it('labels', () => {
    expect(keyLabel('KeyA')).toBe('A');
    expect(keyLabel('ShiftRight')).toBe('Shift');
    expect(keyLabel('Digit1')).toBe('1');
    expect(keyLabel('ArrowLeft')).toBe('←');
    expect(keyLabel('Numpad4')).toBe('Num 4');
    expect(padLabel(7)).toBe('RT');
    expect(padLabel(20)).toBe('Button 20');
  });
});

describe('sanitizeA11y', () => {
  it('defaults', () => {
    const d = sanitizeA11y(undefined, true);
    expect(d).toEqual(defaultA11y(true));
    expect(d.steadyCamera && d.vignette).toBe(true);
  });
  it('field by field', () => {
    const s = sanitizeA11y({ fovDeg: '90', keys: { left: ['KeyJ'], bogus: ['KeyK'], right: ['Escape'] }, pad: 5 }, false);
    expect(s.fovDeg).toBe(75);
    expect(s.keys.left).toEqual(['KeyJ']);
    expect(s.keys.right).toEqual(DEFAULT_KEYS.right);
    expect('bogus' in s.keys).toBe(false);
    expect(s.pad).toEqual(DEFAULT_PAD);
  });
  it('fov range', () => {
    expect(sanitizeA11y({ fovDeg: 120 }, false).fovDeg).toBe(75);
    expect(sanitizeA11y({ fovDeg: 90 }, false).fovDeg).toBe(90);
  });
  it('duplicate code stays with first action', () => {
    const s = sanitizeA11y({ keys: { left: ['KeyJ'], right: ['KeyJ'] } }, false);
    expect(s.keys.left).toEqual(['KeyJ']);
    expect(s.keys.right).toEqual([]);
  });
});

describe('sanitizeA11y one key one action', () => {
  it('keys: default owner keeps a code a saved action also claims', () => {
    const s = sanitizeA11y({ keys: { right: ['KeyA'] } }, false);
    expect(s.keys.left).toEqual(DEFAULT_KEYS.left);
    expect(s.keys.right).toEqual([]);
    const all = Object.values(s.keys).flat();
    expect(new Set(all).size).toBe(all.length);
  });
  it('a layout saved with the old Look down and Poke check drops them, and their keys are free', () => {
    const s = sanitizeA11y({ keys: { ...DEFAULT_KEYS, lookDown: ['KeyF'], poke: ['KeyX'], cover: ['KeyJ'] }, pad: { ...DEFAULT_PAD, lookDown: [10, 13], poke: [11] } }, false);
    expect(s.keys).toEqual({ ...DEFAULT_KEYS, cover: ['KeyJ'] });
    expect(s.pad).toEqual(DEFAULT_PAD);
    for (const c of ['KeyF', 'KeyX']) expect(keyAction(s.keys, c)).toBeNull();
  });
  it('pad: first action keeps a button a saved action also claims', () => {
    const s = sanitizeA11y({ pad: { replay: [7, 7] } }, false);
    expect(s.pad.butterfly).toEqual([7, 0]);
    expect(s.pad.replay).toEqual([]);
    const all = Object.values(s.pad).flat();
    expect(new Set(all).size).toBe(all.length);
  });
});

describe('arrow keys for saves from before them', () => {
  const old = { ...DEFAULT_KEYS, left: ['KeyA'], right: ['KeyD'], out: ['KeyW'], in: ['KeyS'] };
  it('adds them to an untouched layout', () => {
    const a = { keys: { ...old } };
    addArrowKeys(a);
    expect(a.keys).toEqual(DEFAULT_KEYS);
  });
  it('leaves a changed key alone, and an arrow already in use', () => {
    const a = { keys: { ...old, left: ['KeyJ'], cover: ['ArrowUp'] } };
    addArrowKeys(a);
    expect(a.keys).toEqual({ ...old, left: ['KeyJ'], cover: ['ArrowUp'], right: DEFAULT_KEYS.right, in: DEFAULT_KEYS.in });
  });
  it('survives a damaged save', () => {
    for (const x of [undefined, null, 5, {}, { keys: null }, { keys: { left: 'KeyA' } }]) expect(() => addArrowKeys(x)).not.toThrow();
  });
});

describe('store merge', () => {
  it('fills a11y and keeps other settings', async () => {
    // zustand persist reads window.localStorage; node has neither.
    const mem = new Map<string, string>();
    const storage = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => { mem.set(k, v); }, removeItem: (k: string) => { mem.delete(k); } };
    Object.defineProperty(globalThis, 'window', { configurable: true, value: { localStorage: storage } });
    const { useStore } = await import('../../src/ui/store');
    const m = useStore.persist.getOptions().merge!({ settings: { quality: 'high' } }, useStore.getState());
    expect(m.settings.a11y).toEqual(defaultA11y(false));
    expect(m.settings.quality).toBe('high');
  });
});
