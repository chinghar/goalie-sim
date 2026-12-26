import { describe, expect, it } from 'vitest';
import { DEFAULT_CONFIG } from '../../src/sim/config';
import { compilePossession } from '../../src/sim/possession';
import { isInsideRink, isOutsideGoal, SKATER_GOAL_MARGIN, SKATER_WALL_MARGIN } from '../../src/sim/rinkBounds';
import { createRng } from '../../src/sim/rng';

describe('Full 5v5 on-ice rosters during breakaways & odd-man rushes', () => {
  it('spawns all 10 skaters (5 att + 5 def) on breakaway, twoOnOne, and threeOnTwo with trailers skating up-ice', () => {
    for (const scen of ['breakaway', 'twoOnOne', 'threeOnTwo'] as const) {
      const res = compilePossession(DEFAULT_CONFIG, scen, 'college', createRng(1001));
      const cp = res.play;
      expect(cp.n).toBe(10);
      expect(cp.teams.filter((t) => t === 'att').length).toBe(5);
      expect(cp.teams.filter((t) => t === 'def').length).toBe(5);

      const endFrame = cp.releaseTick;
      let trailersMovedForward = 0;
      for (let i = 0; i < cp.n; i++) {
        const x0 = cp.track[i * 4]!;
        const x1 = cp.track[(endFrame * cp.n + i) * 4]!;
        const y1 = cp.track[(endFrame * cp.n + i) * 4 + 1]!;
        if (x0 < 20 && x1 > x0 + 15) trailersMovedForward++;
        expect(isInsideRink(x1, y1, SKATER_WALL_MARGIN)).toBe(true);
        expect(isOutsideGoal(x1, y1, SKATER_GOAL_MARGIN)).toBe(true);
      }
      expect(trailersMovedForward).toBeGreaterThanOrEqual(4);
    }
  });

  it('preserves special-teams skater counts (5v4 PK = 9, 6v5 empty net = 11)', () => {
    const pp = compilePossession(DEFAULT_CONFIG, 'powerPlay5v4', 'college', createRng(2002));
    expect(pp.play.n).toBe(9);
    const en = compilePossession(DEFAULT_CONFIG, 'emptyNet6v5', 'college', createRng(2003));
    expect(en.play.n).toBe(11);
  });
});
