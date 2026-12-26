import { describe, expect, it } from 'vitest';
import { DEFAULT_CONFIG } from '../../src/sim/config';
import { createLoosePuckState, stepLoosePuck } from '../../src/sim/loosePuck';
import { compilePossession } from '../../src/sim/possession';
import { makePuck, PUCK_REST_Z } from '../../src/sim/puck';
import { createRng } from '../../src/sim/rng';

describe('airborne deflection & puck-settle rebound rules', () => {
  it('never lets an attacker immediately shoot an airborne or sharply bouncing puck', () => {
    const { play: cp } = compilePossession(DEFAULT_CONFIG, 'reboundScramble', 'college', createRng(77));
    const n = cp.n;
    const pos = new Float64Array(n * 4);
    // Place an attacker right next to the puck in the slot, defenders far away
    for (let i = 0; i < n; i++) {
      const o = i * 4;
      if (cp.teams[i] === 'att') {
        pos[o] = 78; pos[o + 1] = 2; pos[o + 2] = 1; pos[o + 3] = 0;
      } else {
        pos[o] = 45; pos[o + 1] = -25; pos[o + 2] = 1; pos[o + 3] = 0;
      }
    }
    const st = createLoosePuckState(cp, null);
    st.cooldown.fill(0);
    const pk = makePuck(78.5, 2.0);
    pk.z = 3.2; pk.onIce = false;
    pk.vx = 0; pk.vy = 0; pk.vz = -12; // plummeting from a high deflection

    // 1. High airborne (z = 3.2) -> cannot shoot
    expect(stepLoosePuck(DEFAULT_CONFIG, cp, pos, pk, 0, false, st, 100, -1, false).action).toBe('none');
    expect(st.airbornePeakZ).toBeCloseTo(3.2, 2);

    // 2. Drops to low height (z = 0.25) while still moving sharply vertically (vz = -8) -> cannot shoot
    pk.z = 0.25; pk.vz = -8;
    expect(stepLoosePuck(DEFAULT_CONFIG, cp, pos, pk, 0, false, st, 101, -1, false).action).toBe('none');

    // 3. Lands on ice (z = PUCK_REST_Z, vz = 0) -> must wait for the post-pop-up settle window (~64 ticks)
    pk.z = PUCK_REST_Z; pk.vz = 0; pk.onIce = true;
    for (let t = 102; t < 160; t++) {
      const r = stepLoosePuck(DEFAULT_CONFIG, cp, pos, pk, 0, false, st, t, -1, false);
      expect(r.action).toBe('none');
    }

    // 4. Once settled long enough, attacker can finally corral and shoot (at hurried speed)
    let shotFired = false;
    for (let t = 160; t < 180; t++) {
      const r = stepLoosePuck(DEFAULT_CONFIG, cp, pos, pk, 0, false, st, t, -1, false);
      if (r.action === 'reboundShot') { shotFired = true; break; }
    }
    expect(shotFired).toBe(true);
  });
});
