import { expect, test } from 'vitest';
import { cells, perlin, surfaceMap } from '../../src/render/noise';

test('noise repeats exactly at its period, so tiled textures show no seam', () => {
  for (let i = 0; i < 200; i++) {
    const x = i * 0.37, y = i * 0.61;
    for (const f of [perlin, cells]) {
      expect(f(x + 6, y, 6, 3)).toBeCloseTo(f(x, y, 6, 3), 6);
      expect(f(x, y - 6, 6, 3)).toBeCloseTo(f(x, y, 6, 3), 6);
    }
  }
});

test('a flat height field gives a flat surface, and a step tilts it', () => {
  const flat = surfaceMap(4, 2, new Float32Array(16).fill(0.5), new Float32Array(16));
  expect(Array.from(flat.subarray(0, 4))).toEqual([128, 128, 128, 0]);
  const rise = new Float32Array(16).map((_, i) => (i % 4 === 2 ? 1 : 0));
  expect(surfaceMap(4, 2, rise, new Float32Array(16))[4]).toBeLessThan(40); // left of the ridge, facing left
});
