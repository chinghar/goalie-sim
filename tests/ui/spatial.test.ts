import { describe, expect, it } from 'vitest';
import { place, type Placement } from '../../src/audio/spatial';

const out: Placement = { pan: 0, gain: 0, behind: false };
// A plain frame: the goalie faces +x and its right hand points to -y.
const F = [1, 0] as const, R = [0, -1] as const;

describe('place', () => {
  it('pans right for sounds on the right, left for the left, centre straight ahead', () => {
    expect(place(10, -10, F[0], F[1], R[0], R[1], out).pan).toBeGreaterThan(0.4);
    expect(place(10, 10, F[0], F[1], R[0], R[1], out).pan).toBeLessThan(-0.4);
    expect(place(30, 0, F[0], F[1], R[0], R[1], out).pan).toBeCloseTo(0, 9);
  });
  it('never hard-pans and treats the goalie position as centre', () => {
    expect(Math.abs(place(0, -20, F[0], F[1], R[0], R[1], out).pan)).toBeLessThanOrEqual(0.85);
    expect(place(0, 0, F[0], F[1], R[0], R[1], out).pan).toBe(0);
  });
  it('gets quieter with distance, full when near, with a floor', () => {
    expect(place(3, 0, F[0], F[1], R[0], R[1], out).gain).toBe(1);
    expect(place(46, 0, F[0], F[1], R[0], R[1], out).gain).toBeCloseTo(0.5, 9);
    expect(place(500, 0, F[0], F[1], R[0], R[1], out).gain).toBe(0.25);
  });
  it('marks sounds behind the goalie', () => {
    expect(place(-4, 1, F[0], F[1], R[0], R[1], out).behind).toBe(true);
    expect(place(20, 1, F[0], F[1], R[0], R[1], out).behind).toBe(false);
  });
});
