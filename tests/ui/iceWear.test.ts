import { describe, expect, it } from 'vitest';
import { wearStrokes } from '../../src/render/broadcast/iceWear';
import { RINK } from '../../src/sim/config';

describe('wearStrokes', () => {
  const s = wearStrokes();
  it('is the same on every call', () => expect(wearStrokes()).toEqual(s));
  it('stays inside the rink', () => {
    expect(s.every((k) => Math.abs(k.x) <= RINK.halfLength && Math.abs(k.y) <= RINK.halfWidth)).toBe(true);
  });
  it('is densest near the nets', () => {
    const near = s.filter((k) => Math.abs(Math.abs(k.x) - 89) <= 20).length;
    const neutral = s.filter((k) => Math.abs(k.x) < 25).length;
    expect(near).toBeGreaterThan(neutral);
  });
});
