import { describe, expect, it } from 'vitest';
import { datan2, dcos, dsin } from '../../src/sim/math';
import { createRng, nextFloat } from '../../src/sim/rng';

describe('deterministic math', () => {
  it('dsin/dcos match built-ins within 1e-8', () => {
    for (let x = -20; x <= 20; x += 0.0137) {
      expect(Math.abs(dsin(x) - Math.sin(x))).toBeLessThan(1e-8);
      expect(Math.abs(dcos(x) - Math.cos(x))).toBeLessThan(1e-8);
    }
  });
  it('datan2 matches Math.atan2 within 1e-12 in every quadrant', () => {
    const r = createRng(7);
    for (let i = 0; i < 20000; i++) {
      const y = (nextFloat(r) - 0.5) * 200, x = (nextFloat(r) - 0.5) * 200;
      expect(Math.abs(datan2(y, x) - Math.atan2(y, x))).toBeLessThan(1e-12);
    }
    expect(datan2(0, -1)).toBeCloseTo(Math.PI, 12);
    expect(datan2(1, 0)).toBeCloseTo(Math.PI / 2, 12);
  });
  it('rng is reproducible from a seed', () => {
    const a = createRng(42), b = createRng(42);
    for (let i = 0; i < 1000; i++) expect(nextFloat(a)).toBe(nextFloat(b));
  });
});
