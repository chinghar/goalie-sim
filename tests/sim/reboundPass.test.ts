import { describe, expect, it } from 'vitest';
import { DEFAULT_CONFIG } from '../../src/sim/config';
import { createLoosePuckState, stepLoosePuck } from '../../src/sim/loosePuck';
import { compilePossession } from '../../src/sim/possession';
import { makePuck, PUCK_REST_Z } from '../../src/sim/puck';
import { createRng } from '../../src/sim/rng';

describe('loose-puck rebound shoot-vs-pass IQ', () => {
  it('passes to an open slot teammate when recovering a rebound out by the boards / sharp corner angle', () => {
    const { play: cp } = compilePossession(DEFAULT_CONFIG, 'reboundScramble', 'college', createRng(55));
    const n = cp.n;
    const pos = new Float64Array(n * 4);
    let attCount = 0;
    let slotTeammate = -1;
    for (let i = 0; i < n; i++) {
      const o = i * 4;
      if (cp.teams[i] === 'att') {
        if (attCount === 0) {
          // Attacker 0 recovers rebound near the corner boards at a sharp angle
          pos[o] = 84; pos[o + 1] = 28; pos[o + 2] = 0; pos[o + 3] = -1;
        } else if (attCount === 1) {
          // Open teammate waiting in the prime slot
          slotTeammate = i;
          pos[o] = 74; pos[o + 1] = -2; pos[o + 2] = 1; pos[o + 3] = 0;
        } else {
          pos[o] = 45; pos[o + 1] = -20; pos[o + 2] = 1; pos[o + 3] = 0;
        }
        attCount++;
      } else {
        // Defenders away from the passing lane
        pos[o] = 62; pos[o + 1] = 22; pos[o + 2] = 1; pos[o + 3] = 0;
      }
    }
    const st = createLoosePuckState(cp, null);
    st.cooldown.fill(0);
    st.settledTicks = 20;
    const pk = makePuck(84, 27.5);
    pk.z = PUCK_REST_Z; pk.onIce = true;

    // Step through realistic puck corralling & body-orientation prep (~0.15-0.35 s) before the pass releases.
    let out = stepLoosePuck(DEFAULT_CONFIG, cp, pos, pk, 0, false, st, 200, -1, false);
    for (let k = 1; k < 160 && out.action === 'none'; k++) {
      out = stepLoosePuck(DEFAULT_CONFIG, cp, pos, pk, 0, false, st, 200 + k, -1, false);
    }
    expect(out.action).toBe('reboundPass');
    expect(st.passTarget).toBe(slotTeammate);
    expect(pk.z).toBeCloseTo(PUCK_REST_Z, 4);
    expect(pk.vz).toBe(0);
    // Puck velocity should head toward the open slot teammate (negative X, negative Y), not straight into the net
    expect(pk.vx).toBeLessThan(0);
    expect(pk.vy).toBeLessThan(0);
  });

  it('still shoots immediately when recovering a clean crease/slot rebound with an open lane', () => {
    const { play: cp } = compilePossession(DEFAULT_CONFIG, 'reboundScramble', 'college', createRng(55));
    const n = cp.n;
    const pos = new Float64Array(n * 4);
    let attCount = 0;
    for (let i = 0; i < n; i++) {
      const o = i * 4;
      if (cp.teams[i] === 'att') {
        if (attCount === 0) {
          pos[o] = 81; pos[o + 1] = 2; pos[o + 2] = 1; pos[o + 3] = 0;
        } else {
          pos[o] = 65; pos[o + 1] = -15; pos[o + 2] = 1; pos[o + 3] = 0;
        }
        attCount++;
      } else {
        pos[o] = 55; pos[o + 1] = 20; pos[o + 2] = 1; pos[o + 3] = 0;
      }
    }
    const st = createLoosePuckState(cp, null);
    st.cooldown.fill(0);
    st.settledTicks = 20;
    const pk = makePuck(81.5, 2.0);
    pk.z = PUCK_REST_Z; pk.onIce = true;

    const out = stepLoosePuck(DEFAULT_CONFIG, cp, pos, pk, 0, false, st, 200, -1, false);
    expect(out.action).toBe('reboundShot');
    expect(pk.vx).toBeGreaterThan(0); // shot toward the goal (+X)
  });
});
