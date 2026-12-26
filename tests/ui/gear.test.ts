import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { PART_NAMES } from '../../src/sim/config';
import { gearShapes } from '../../src/render/gear';
import { gearColors } from '../../src/render/look';
import { GEAR_PRESETS } from '../../src/ui/gearPresets';

// Shapes in the default (Classic) design.
const gearGeometry = (n: (typeof PART_NAMES)[number]) => gearShapes(gearColors(GEAR_PRESETS.classic)).parts[n];
const lyingPadGeometry = () => gearShapes(gearColors(GEAR_PRESETS.classic)).lyingPad;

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

  it('lying pad fills the unit box', () => {
    const b = lyingPadGeometry().boundingBox!;
    for (const a of ['x', 'y', 'z'] as const) {
      expect(b.min[a]).toBeGreaterThanOrEqual(-0.5 - 1e-6);
      expect(b.max[a]).toBeLessThanOrEqual(0.5 + 1e-6);
      expect(b.max[a] - b.min[a]).toBeGreaterThanOrEqual(0.9);
    }
  });

  it('shaped parts have real detail, and the glove pocket protrudes past its face', () => {
    for (const name of PART_NAMES) expect(gearGeometry(name).attributes.position.count).toBeGreaterThan(200);
    // The glove face box is thin in X; the pocket must reach well beyond it on the -X side.
    const g = gearGeometry('glove');
    const p = g.attributes.position;
    let minX = 0;
    for (let i = 0; i < p.count; i++) minX = Math.min(minX, p.getX(i));
    expect(minX).toBeLessThan(-0.45);
    let beyond = 0;
    for (let i = 0; i < p.count; i++) if (p.getX(i) < -0.3) beyond++; // face box front is near -0.17
    expect(beyond).toBeGreaterThan(10);
  });

  // Front view along X: the share of the part's face rectangle (Y,Z) covered by its triangles.
  const coverage = (g: THREE.BufferGeometry) => {
    const p = (g.index ? g.toNonIndexed() : g).attributes.position, N = 40;
    let hit = 0;
    for (let iy = 0; iy < N; iy++) for (let iz = 0; iz < N; iz++) {
      const y = -0.5 + (iy + 0.5) / N, z = -0.5 + (iz + 0.5) / N;
      let inside = false;
      for (let t = 0; t < p.count && !inside; t += 3) {
        const s = [0, 1, 2].map((k) => {
          const a = [p.getY(t + k), p.getZ(t + k)], b = [p.getY(t + (k + 1) % 3), p.getZ(t + (k + 1) % 3)];
          return (b[0] - a[0]) * (z - a[1]) - (b[1] - a[1]) * (y - a[0]);
        });
        inside = s.every((v) => v >= 0) || s.every((v) => v <= 0);
      }
      if (inside) hit++;
    }
    return hit / (N * N);
  };
  const cases: [string, () => THREE.BufferGeometry][] = [
    ['padL', () => gearGeometry('padL')], ['lying pad', lyingPadGeometry],
    ['blocker', () => gearGeometry('blocker')], ['glove', () => gearGeometry('glove')],
  ];
  for (const [name, geo] of cases) {
    it(`${name} covers at least 90% of its face rectangle`, () => expect(coverage(geo())).toBeGreaterThanOrEqual(0.9));
  }
});
