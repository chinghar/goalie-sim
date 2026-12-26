import { describe, expect, it } from 'vitest';
import { DEFAULT_CONFIG, DT } from '../../src/sim/config';
import { KEY, type InputState } from '../../src/sim/input';
import { PLAY_PRESETS } from '../../src/sim/plays';
import { makeScenario } from '../../src/sim/scenario';
import { createSim, getResult, step } from '../../src/sim/sim';
import { S_SHOOTER, S_SIZE, writeSnapshot } from '../../src/sim/snapshot';
import { attemptScenario, turnAt } from '../../src/shootout/daily';
import { scenario } from './helpers';

const idle: InputState = { keys: 0, aimLat: 0, aimH: 0 };

describe('puck cover mechanic', () => {
  it('covering a loose rebound near the goalie smothers it and prevents a rebound', () => {
    const sc = scenario({ release: { x: 65, y: 0 }, target: { y: 0.8, z: 0.3 }, speedMph: 65 });
    const sim = createSim(sc, 5);
    let hitTick = -1;
    while (sim.phase !== 'done' && sim.tick < 2000) {
      if (hitTick < 0 && sim.contactPart >= 0) hitTick = sim.tick;
      const keys = hitTick >= 0 ? (KEY.BUTTERFLY | KEY.COVER) : KEY.BUTTERFLY;
      step(sim, { keys, aimLat: 0, aimH: 0 });
    }
    const r = getResult(sim)!;
    expect(r.outcome).toBe('save');
    expect(r.covered).toBe(true);
    expect(r.rebound).toBe(false);
  });

  it('covering does not falsely freeze a fast shot far away from the goalie', () => {
    const sc = scenario({ release: { x: 55, y: 0 }, target: { y: 2.5, z: 3.4 }, speedMph: 85 });
    const sim = createSim(sc, 3);
    while (sim.phase !== 'done' && sim.tick < 2000) {
      step(sim, { keys: KEY.COVER, aimLat: 0, aimH: 0 });
    }
    const r = getResult(sim)!;
    expect(r.covered).toBe(false);
    expect(r.outcome).toBe('goal');
  });
});

describe('shootout and breakaway in-stride release', () => {
  it('breakaway shooter stays in motion right up to releaseTick (no dead stop during windup)', () => {
    const sim = createSim(makeScenario('breakaway', 'college'), 7, { config: DEFAULT_CONFIG });
    const sBefore = new Float64Array(S_SIZE);
    const sAt = new Float64Array(S_SIZE);
    while (sim.tick < sim.shot.releaseTick - 24) step(sim, idle);
    writeSnapshot(sim, sBefore);
    while (sim.tick < sim.shot.releaseTick) step(sim, idle);
    writeSnapshot(sim, sAt);
    const speedFps = Math.hypot(sAt[S_SHOOTER]! - sBefore[S_SHOOTER]!, sAt[S_SHOOTER + 1]! - sBefore[S_SHOOTER + 1]!) / (24 * DT);
    expect(speedFps).toBeGreaterThan(5);
  });

  it('PLAY_PRESETS.shootout and Daily Shootout release while skating in stride', () => {
    const sim = createSim({ ...makeScenario('breakaway', 'college'), play: PLAY_PRESETS.shootout }, 5);
    const cp = sim.shot.play!;
    const t0 = cp.releaseTick - 24, t1 = cp.releaseTick;
    const dx = cp.track[t1 * cp.n * 4]! - cp.track[t0 * cp.n * 4]!;
    const dy = cp.track[t1 * cp.n * 4 + 1]! - cp.track[t0 * cp.n * 4 + 1]!;
    expect(Math.hypot(dx, dy) / (24 * DT)).toBeGreaterThan(4);

    const mockShootout = {
      id: 1, season: '20232024', date: '2024-01-01',
      home: { abbrev: 'HOM', name: 'Home' }, away: { abbrev: 'AWY', name: 'Away' },
      attempts: [{ team: 'away' as const, shooter: { id: 1, name: 'Test', number: 9, hand: 'L' as const }, goalie: null, shotType: 'wrist' as const, rawShotType: 'wrist', x: 78, y: 2, result: 'save' as const, missReason: null }],
    };
    const dailySc = attemptScenario(turnAt(mockShootout, 0), '2024-01-01', 6.2);
    const dSim = createSim(dailySc, 1);
    const dcp = dSim.shot.play!;
    const dt0 = dcp.releaseTick - 24, dt1 = dcp.releaseTick;
    const ddx = dcp.track[dt1 * dcp.n * 4]! - dcp.track[dt0 * dcp.n * 4]!;
    const ddy = dcp.track[dt1 * dcp.n * 4 + 1]! - dcp.track[dt0 * dcp.n * 4 + 1]!;
    expect(Math.hypot(ddx, ddy) / (24 * DT)).toBeGreaterThan(4);
  });
});
