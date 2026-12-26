import { describe, expect, it } from 'vitest';
import { DEFAULT_CONFIG, TICK_HZ } from '../../src/sim/config';
import { KEY, type InputState } from '../../src/sim/input';
import { PLAY_PRESETS } from '../../src/sim/plays';
import { makeScenario } from '../../src/sim/scenario';
import { createSim, getResult, step } from '../../src/sim/sim';

describe('continuous live play rules', () => {
  it('keeps play live after a rebound save until goalie covers, defender clears, or goal is scored', () => {
    let sawExtendedLive = 0;
    let sawDefenderClear = 0;
    let sawReboundFollowUp = 0;

    for (let seed = 1; seed <= 45; seed++) {
      const sim = createSim({ ...makeScenario('slot', 'college'), possession: 'reboundScramble' }, seed);
      const down: InputState = { keys: KEY.BUTTERFLY, aimLat: 0, aimH: 0 };
      let safety = 0;
      let firstSaveTick = -1;
      while (sim.phase !== 'done' && safety++ < 2600) {
        step(sim, down);
        if (firstSaveTick < 0 && sim.firstContact === 'save' && !sim.caught) firstSaveTick = sim.tick;
      }
      const res = getResult(sim);
      expect(res).not.toBeNull();
      if (firstSaveTick >= 0 && res!.resolvedTick - firstSaveTick > DEFAULT_CONFIG.timing.framePendingSeconds * TICK_HZ) {
        sawExtendedLive++;
      }
      if (res!.clearedByDefender) sawDefenderClear++;
      if (res!.reboundShots > 0) sawReboundFollowUp++;
    }

    expect(sawExtendedLive).toBeGreaterThanOrEqual(2);
    expect(sawDefenderClear + sawReboundFollowUp).toBeGreaterThan(5);
  });

  it('stops play immediately with a whistle when goalie presses G to cover a loose rebound', () => {
    let covered = 0;
    for (let seed = 1; seed <= 25; seed++) {
      const sim = createSim({ ...makeScenario('slot', 'college'), possession: 'reboundScramble' }, seed);
      const inp: InputState = { keys: 0, aimLat: 0, aimH: 0 };
      let safety = 0;
      while (sim.phase !== 'done' && safety++ < 2600) {
        // Drop to butterfly on the shot, then press G as soon as a loose rebound occurs.
        const loose = sim.contactPart >= 0 && !sim.caught && !sim.shotInFlight;
        inp.keys = KEY.BUTTERFLY | (loose ? KEY.COVER : 0);
        step(sim, inp);
      }
      const res = getResult(sim);
      if (res?.covered) {
        covered++;
        expect(res.outcome).toBe('save');
        expect(res.controlled).toBe(true);
      }
    }
    expect(covered).toBeGreaterThan(0);
  });

  it('keeps 1-on-0 shootouts ending immediately on a single save or miss', () => {
    const sim = createSim({ ...makeScenario('breakaway', 'college'), play: PLAY_PRESETS.shootout }, 7);
    const down: InputState = { keys: KEY.BUTTERFLY, aimLat: 0, aimH: 0 };
    let safety = 0;
    while (sim.phase !== 'done' && safety++ < 2000) step(sim, down);
    const res = getResult(sim);
    expect(res).not.toBeNull();
    expect(res!.resolvedTick - sim.shot.releaseTick).toBeLessThan(Math.round(3.5 * TICK_HZ));
  });
});
