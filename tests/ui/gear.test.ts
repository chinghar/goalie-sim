import { describe, expect, it } from 'vitest';
import { PART_NAMES } from '../../src/sim/config';
import { gearGeometry } from '../../src/render/gear';

describe('gearGeometry', () => {
  for (const name of PART_NAMES) {
    it(`${name} fills the unit box and stays inside it`, () => {
      const b = gearGeometry(name).boundingBox!;
      for (const a of ['x', 'y', 'z'] as const) {
        expect(b.min[a]).toBeGreaterThanOrEqual(-0.5 - 1e-6);
        expect(b.max[a]).toBeLessThanOrEqual(0.5 + 1e-6);
        expect(b.max[a] - b.min[a]).toBeGreaterThanOrEqual(0.9);
      }
    });
  }
});
