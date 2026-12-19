import { describe, expect, it } from 'vitest';
import { KEY, type InputState } from '../../src/sim/input';
import { PLAY_PRESETS } from '../../src/sim/plays';
import { createSim, step, type Sim } from '../../src/sim/sim';
import { calloutAfterStep, type Callout } from '../../src/ui/callouts';
import { scenario } from '../sim/helpers';

const still: InputState = { keys: 0, aimLat: 0, aimH: 0 };
const fly: InputState = { keys: KEY.BUTTERFLY, aimLat: 0, aimH: 0 };

function calls(sim: Sim, inp = still): { what: Callout; tick: number }[] {
  const st = { rebound: false };
  const out: { what: Callout; tick: number }[] = [];
  while (sim.phase !== 'done') {
    step(sim, inp);
    const c = calloutAfterStep(sim, st);
    if (c === 'Rebound!') expect(sim.firstContact).toBe('save'); // never off the frame
    if (c) out.push({ what: c, tick: sim.tick - 1 });
  }
  return out;
}

describe('teammate callouts', () => {
  it('a plain shot gets none', () => {
    expect(calls(createSim(scenario(), 1))).toEqual([]);
  });
  it('calls a screen once, when the shooter sets up', () => {
    const sim = createSim(scenario({ traffic: 'screen' }), 2);
    expect(calls(sim)).toEqual([{ what: 'Screen!', tick: sim.shot.readyTicks }]);
  });
  it('calls each pass in a play', () => {
    let seed = 1, sim = createSim(scenario({ play: PLAY_PRESETS.crossIce }), seed);
    while (sim.shot.play!.passes.length === 0 && seed < 50) sim = createSim(scenario({ play: PLAY_PRESETS.crossIce }), ++seed);
    const passes = sim.shot.play!.passes.map((p) => p.tick);
    expect(passes.length).toBeGreaterThan(0);
    expect(calls(sim).filter((c) => c.what === 'Pass!').map((c) => c.tick)).toEqual(passes);
  });
  it('calls a rebound at most once per shot, and only with an attacker to chase it', () => {
    let rebounds = 0;
    for (let seed = 1; seed <= 40; seed++) {
      const n = calls(createSim(scenario({ play: PLAY_PRESETS.scramble }), seed), fly).filter((c) => c.what === 'Rebound!').length;
      expect(n).toBeLessThanOrEqual(1);
      rebounds += n;
    }
    expect(rebounds).toBeGreaterThan(0);
    // No rebounders on a plain shot, so no call even when the goalie leaves it loose.
    for (let seed = 1; seed <= 20; seed++) expect(calls(createSim(scenario(), seed), fly).some((c) => c.what === 'Rebound!')).toBe(false);
  });
});
