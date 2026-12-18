import { describe, expect, it } from 'vitest';
import { LOOK } from '../../src/render/look';
import { legSwing, newStride, stepStride } from '../../src/render/stride';

const walk = (step: number, n: number) => {
  const s = newStride();
  for (let i = 0; i <= n; i++) stepStride(s, i * step, 0);
  return s;
};

describe('stride', () => {
  it('first call leaves phase unchanged', () => expect(stepStride(newStride(), 5, 5)).toBe(0));
  it('pauses when the position does not change', () => {
    const s = newStride();
    stepStride(s, 1, 1);
    expect(stepStride(s, 1, 1)).toBe(0);
  });
  it('advances by distance', () => {
    expect(Math.abs(walk(1, 6).phase - (2 * Math.PI * 6) / LOOK.strideLengthFt)).toBeLessThan(1e-9);
  });
  it('slow motion advances half as much', () => {
    expect(walk(0.5, 6).phase).toBeCloseTo(walk(1, 6).phase / 2, 9);
  });
  it('a jump is ignored and stepping resumes', () => {
    const s = newStride();
    stepStride(s, 0, 0);
    expect(stepStride(s, 50, 0)).toBe(0);
    expect(stepStride(s, 51, 0)).toBeCloseTo((2 * Math.PI) / LOOK.strideLengthFt, 9);
  });
});

describe('legSwing', () => {
  it('holds a constant non-zero angle while the position is held (pause)', () => {
    const s = walk(1, 1);
    const angles = [0, 1, 2, 3].map(() => legSwing(stepStride(s, 1, 0)));
    expect(angles[0]).not.toBe(0);
    expect(new Set(angles).size).toBe(1);
  });
});
