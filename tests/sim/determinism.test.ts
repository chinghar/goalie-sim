import { describe, expect, it } from 'vitest';
import { AIM_UNITS_PER_FT } from '../../src/sim/config';
import type { InputFrame } from '../../src/sim/input';
import { runReplay, type Replay } from '../../src/sim/replay';
import { createRng, nextFloat } from '../../src/sim/rng';
import { writeSnapshot, S_SIZE } from '../../src/sim/snapshot';
import { scenario } from './helpers';

function randomLog(seed: number): InputFrame[] {
  const r = createRng(seed);
  const log: InputFrame[] = [];
  for (let tick = 0; tick < 1200; tick += 1 + Math.floor(nextFloat(r) * 40)) {
    log.push({
      tick,
      keys: Math.floor(nextFloat(r) * 1024),
      aimLat: Math.round((nextFloat(r) * 5 - 2.5) * AIM_UNITS_PER_FT),
      aimH: Math.round(nextFloat(r) * 5 * AIM_UNITS_PER_FT),
    });
  }
  return log;
}

function fingerprint(replay: Replay): string {
  const { sim, result } = runReplay(replay);
  const snap = new Float64Array(S_SIZE);
  writeSnapshot(sim, snap);
  return JSON.stringify({ result, tick: sim.tick, puck: sim.puck, events: sim.events, snap: Array.from(snap) });
}

describe('determinism', () => {
  it('same seed, scenario and input log give identical results across 100 runs', () => {
    for (const preset of ['point', 'slot', 'breakaway'] as const) {
      const replay: Replay = {
        version: 1,
        seed: 123456789,
        scenario: scenario({ preset, difficulty: 'hard' }),
        inputs: randomLog(99),
      };
      // Round-trip through JSON, as a shared replay would.
      const parsed = JSON.parse(JSON.stringify(replay)) as Replay;
      const first = fingerprint(replay);
      for (let i = 0; i < 100; i++) expect(fingerprint(i % 2 ? parsed : replay)).toBe(first);
    }
  });

  it('different seeds give different shots', () => {
    const a = runReplay({ version: 1, seed: 1, scenario: scenario(), inputs: [] }).sim.shot;
    const b = runReplay({ version: 1, seed: 2, scenario: scenario(), inputs: [] }).sim.shot;
    expect(a.target).not.toEqual(b.target);
  });
});
