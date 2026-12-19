import { describe, expect, it } from 'vitest';
import { LOOK } from '../../src/render/look';
import { smoothEye, vignetteLevel } from '../../src/ui/comfort';

const target = [9, 1, 2, 3]; // offset 1

describe('smoothEye', () => {
  it('dt 0 leaves cam unchanged', () => {
    const cam = new Float64Array([4, 5, 6]);
    smoothEye(cam, target, 1, 0, 0.15);
    expect([...cam]).toEqual([4, 5, 6]);
  });
  it('tau 0 snaps to the target', () => {
    const cam = new Float64Array([4, 5, 6]);
    smoothEye(cam, target, 1, 0.01, 0);
    expect([...cam]).toEqual([1, 2, 3]);
  });
  it('two half steps equal one full step', () => {
    const a = new Float64Array([4, 5, 6]), b = new Float64Array([4, 5, 6]);
    smoothEye(a, target, 1, 0.05, 0.15);
    smoothEye(a, target, 1, 0.05, 0.15);
    smoothEye(b, target, 1, 0.1, 0.15);
    for (let i = 0; i < 3; i++) expect(Math.abs(a[i] - b[i])).toBeLessThan(1e-12);
  });
  it('settles within 1e-4 after 2 s at tau 0.15', () => {
    const cam = new Float64Array([4, 5, 6]);
    for (let i = 0; i < 120; i++) smoothEye(cam, target, 1, 2 / 120, 0.15);
    for (let i = 0; i < 3; i++) expect(Math.abs(cam[i] - target[i + 1])).toBeLessThan(1e-4);
  });
});

describe('vignetteLevel', () => {
  it('is 0 at rest, 1 at full speed, never decreasing', () => {
    expect(vignetteLevel(0)).toBe(0);
    expect(vignetteLevel(LOOK.comfort.vignetteFullSpeed)).toBe(1);
    let last = -1;
    for (let s = 0; s <= 30; s += 0.25) {
      const v = vignetteLevel(s);
      expect(v).toBeGreaterThanOrEqual(last);
      last = v;
    }
  });
});
