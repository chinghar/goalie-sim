import { describe, expect, it } from 'vitest';
import { createOvertimeSim, stepOvertime, writeOvertimeSnapshot } from '../../src/ot/sim';
import { RINK, TICK_HZ } from '../../src/sim/config';
import { KEY } from '../../src/sim/input';
import { isInsideRink, isOutsideGoal, SKATER_GOAL_MARGIN, SKATER_WALL_MARGIN } from '../../src/sim/rinkBounds';
import { S_SIZE } from '../../src/sim/snapshot';

describe('NHL 3-on-3 Sudden-Death Overtime continuous simulation', () => {
  it('runs continuously from opening center-ice faceoff with 6 active skaters, 2 goalies, transitions, and valid bounds', () => {
    const sim = createOvertimeSim(4042, 'college');
    expect(sim.skaters.length).toBe(6);
    expect(sim.skaters.filter((s) => s.team === 'home').length).toBe(3);
    expect(sim.skaters.filter((s) => s.team === 'away').length).toBe(3);
    expect(sim.phase).toBe('faceoff');

    const snap = new Float64Array(S_SIZE);
    const maxTicks = Math.round(90 * TICK_HZ); // up to 90s simulated OT
    for (let t = 0; t < maxTicks && sim.phase !== 'goal'; t++) {
      stepOvertime(sim, null);
      if (t % 60 === 0) {
        writeOvertimeSnapshot(sim, snap);
        for (const k of sim.skaters) {
          expect(isInsideRink(k.x, k.y, SKATER_WALL_MARGIN)).toBe(true);
          expect(isOutsideGoal(k.x, k.y, SKATER_GOAL_MARGIN)).toBe(true);
          expect(isOutsideGoal(-k.x, k.y, SKATER_GOAL_MARGIN)).toBe(true);
        }
      }
    }

    // Continuous play produces real passes, scoring chances, and possession transitions
    expect(sim.stats.passes).toBeGreaterThan(2);
    expect(sim.stats.shotsOnGoal + sim.stats.goals).toBeGreaterThan(0);
    expect(sim.stats.possessionChanges).toBeGreaterThan(0);
  });

  it('ends sudden-death match exactly once on a legal goal and supports autonomous multi-match play', () => {
    let wins = 0;
    let totalSaves = 0;
    let totalShots = 0;
    let totalPasses = 0;
    for (const seed of [101, 202, 303, 404, 505, 606]) {
      const sim = createOvertimeSim(seed, 'college');
      for (let t = 0; t < Math.round(120 * TICK_HZ) && !sim.winner; t++) {
        stepOvertime(sim, null);
      }
      totalSaves += sim.stats.saves;
      totalShots += sim.stats.shotsOnGoal;
      totalPasses += sim.stats.passes;
      if (sim.winner) {
        wins++;
        expect(sim.phase).toBe('goal');
        expect(sim.scoreHome + sim.scoreAway).toBe(1);
        expect(sim.winningScorer).not.toBeNull();
        // Stepping further during celebration must NEVER double-count the goal
        for (let k = 0; k < 120; k++) stepOvertime(sim, null);
        expect(sim.scoreHome + sim.scoreAway).toBe(1);
        expect(sim.stats.goals).toBe(1);
      }
    }
    expect(wins).toBeGreaterThanOrEqual(3);
    expect(totalShots).toBeGreaterThan(5);
    expect(totalSaves).toBeGreaterThan(0);
    expect(totalPasses).toBeGreaterThan(15);
  });

  it('is 100% deterministic for identical seed', () => {
    const a = createOvertimeSim(9001, 'college');
    const b = createOvertimeSim(9001, 'college');
    for (let t = 0; t < 1200; t++) {
      stepOvertime(a, null);
      stepOvertime(b, null);
    }
    expect(a.puck.x).toBe(b.puck.x);
    expect(a.puck.y).toBe(b.puck.y);
    expect(a.stats).toEqual(b.stats);
  });

  it('drives primary pursuers decisively toward loose pucks and recovers possession quickly', () => {
    let looseTicks = 0;
    let maxLooseStreak = 0;
    let closingSamples = 0;
    let totalPursuitSamples = 0;

    for (const seed of [777, 888]) {
      const sim = createOvertimeSim(seed, 'college');
      let curLooseStreak = 0;
      for (let t = 0; t < Math.round(25 * TICK_HZ) && !sim.winner; t++) {
        stepOvertime(sim, null);
        if (sim.phase !== 'live') continue;
        if (sim.puckState === 'loose') {
          looseTicks++;
          curLooseStreak++;
          if (curLooseStreak > maxLooseStreak) maxLooseStreak = curLooseStreak;
          if (t % 12 === 0) {
            for (const k of sim.skaters) {
              if (k.role !== 'pursuer') continue;
              const dx = sim.puck.x - k.x, dy = sim.puck.y - k.y;
              const d = Math.sqrt(dx * dx + dy * dy);
              if (d > 4.0) {
                totalPursuitSamples++;
                const closing = (k.vx * dx + k.vy * dy) / d;
                if (closing > 5.0) closingSamples++;
              }
            }
          }
        } else {
          curLooseStreak = 0;
        }
      }
    }
    expect(looseTicks).toBeGreaterThan(0);
    // No endless aimless gliding while puck sits loose
    expect(maxLooseStreak).toBeLessThan(Math.round(6.0 * TICK_HZ));
    // Committed pursuers actively skate toward the puck
    if (totalPursuitSamples > 0) {
      expect(closingSamples / totalPursuitSamples).toBeGreaterThan(0.5);
    }
  });

  it('keeps the computer home goalie on the shooting angle, closer than one who never moves', () => {
    const offAngle = (still: boolean) => {
      let off = 0, n = 0;
      for (let seed = 1; seed <= 12; seed++) {
        const sim = createOvertimeSim(seed, 'college');
        for (let t = 0; t < 60 * TICK_HZ && !sim.winner; t++) {
          stepOvertime(sim, still ? { keys: 0, aimLat: 0, aimH: 0 } : null);
          const pk = sim.puck;
          if (sim.phase !== 'live' || pk.x < 40) continue;
          // The spot 4 ft out from the net on the line to the puck.
          off += Math.abs(sim.homeGoalie.y - (4 * pk.y) / (Math.hypot(RINK.goalLineX - pk.x, pk.y) || 1));
          n++;
        }
      }
      return off / n;
    };
    const ai = offAngle(false);
    expect(ai).toBeLessThan(1.5);
    expect(ai).toBeLessThan(offAngle(true));
  });

  it('lets the glove button stop a shot that beats a still goalie, and counts the stop', () => {
    const shootAt = (keys: number) => {
      const sim = createOvertimeSim(5, 'college');
      while (sim.phase !== 'live') stepOvertime(sim, { keys: 0, aimLat: 0, aimH: 0 });
      sim.puckState = 'shotFlight'; sim.shotTeam = 'away'; sim.carrier = -1; sim.shotPendingUntil = sim.tick + 2 * TICK_HZ;
      Object.assign(sim.puck, { x: 60, y: -2.5, z: 2, vx: 90, vy: 0, vz: 5, onIce: false }); // inside the glove-side post
      sim.skaters.forEach((k, i) => { k.x = -40; k.y = i * 5 - 12; });
      for (let t = 0; t < TICK_HZ && sim.puckState === 'shotFlight'; t++) stepOvertime(sim, { keys, aimLat: 0, aimH: 0 });
      return sim;
    };
    expect(shootAt(0).winner).toBe('away');
    expect(shootAt(0).stats.homeSaves).toBe(0);
    expect(shootAt(KEY.COVER).winner).toBeNull();
    expect(shootAt(KEY.COVER).stats.homeSaves).toBe(1);
  });
});
