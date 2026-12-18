import { describe, expect, it } from 'vitest';
import { SEAT_STRIDE, seatLayout } from '../../src/render/broadcast/seats';
import { LOOK } from '../../src/render/look';
import { RINK } from '../../src/sim/config';

describe('seatLayout', () => {
  const a = seatLayout(3000);
  it('has five values per seat', () => expect(a.length).toBe(3000 * SEAT_STRIDE));
  it('seats sit outside the boards, above the ice, with a valid palette index', () => {
    const { halfLength: hl, halfWidth: hw, cornerRadius: r } = RINK;
    for (let i = 0; i < 3000; i++) {
      const o = i * SEAT_STRIDE;
      const d = Math.hypot(Math.max(Math.abs(a[o]) - (hl - r), 0), Math.max(Math.abs(a[o + 1]) - (hw - r), 0)) - r;
      expect(d).toBeGreaterThan(2);
      expect(a[o + 2]).toBeGreaterThan(0);
      expect(a[o + 4]).toBeGreaterThanOrEqual(0);
      expect(a[o + 4]).toBeLessThan(LOOK.crowd.palette.length);
    }
  });
  it('is deterministic', () => expect(seatLayout(3000)).toEqual(a));
});
