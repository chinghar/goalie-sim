import { describe, expect, it } from 'vitest';
import { boardsGeometry, glassGeometry, nettingGeometry, roofGeometry, standsGeometry } from '../../src/render/broadcast/arena';
import { LOOK } from '../../src/render/look';
import { RINK } from '../../src/sim/config';

describe('arena geometry', () => {
  const builders = { boardsGeometry, glassGeometry, nettingGeometry, standsGeometry, roofGeometry };
  for (const [name, build] of Object.entries(builders)) {
    it(`${name} is non-empty and finite`, () => {
      const p = build().attributes.position.array;
      expect(p.length).toBeGreaterThan(0);
      expect(p.every(Number.isFinite)).toBe(true);
    });
  }
  it('stands rise from LOOK.stands and clear the glass', () => {
    const s = LOOK.stands;
    const g = standsGeometry();
    g.computeBoundingBox();
    expect(g.boundingBox!.max.y).toBeCloseTo(s.firstRowHeight + (s.rows - 1) * s.rowRise + s.wallHeight, 5);
    expect(g.boundingBox!.max.x).toBeGreaterThan(RINK.halfLength + s.firstRowOffset);
  });
});
