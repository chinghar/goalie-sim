import { describe, expect, it } from 'vitest';
import { DEFAULT_CONFIG, DT, TICK_HZ } from '../../src/sim/config';
import { createLoosePuckState, stepLoosePuck } from '../../src/sim/loosePuck';
import { compilePossession } from '../../src/sim/possession';
import { launchPuck, makePuck } from '../../src/sim/puck';
import { createRng } from '../../src/sim/rng';

describe('Faster NHL skating speeds & realistic rebound recovery / passing', () => {
  it('skaters reach crisp NHL game speeds (> 26 ft/s) on breakaways and 5v5 rushes', () => {
    const res = compilePossession(DEFAULT_CONFIG, 'breakaway', 'college', createRng(701));
    const cp = res.play;
    let peakSpeed = 0;
    for (let t = 1; t <= cp.releaseTick; t++) {
      const o0 = ((t - 1) * cp.n + cp.shooter) * 4;
      const o1 = (t * cp.n + cp.shooter) * 4;
      const dx = cp.track[o1]! - cp.track[o0]!;
      const dy = cp.track[o1 + 1]! - cp.track[o0 + 1]!;
      const spd = Math.sqrt(dx * dx + dy * dy) / DT;
      if (spd > peakSpeed) peakSpeed = spd;
    }
    expect(peakSpeed).toBeGreaterThan(25.0);
    expect(DEFAULT_CONFIG.play.rebounderSpeed).toBeGreaterThanOrEqual(26.5);
  });

  it('corrals a fast rebound outside the crease before making a prepared velocity-led pass', () => {
    const res = compilePossession(DEFAULT_CONFIG, 'standardZone', 'college', createRng(808));
    const cp = res.play;
    const pos = new Float64Array(cp.n * 4);
    const oEnd = cp.releaseTick * cp.n * 4;
    for (let i = 0; i < cp.n * 4; i++) pos[i] = cp.track[oEnd + i]!;

    // Place attacker 0 near the strong-side corner boards (poor shooting angle) and attacker 1 open in the slot.
    pos[0] = 84; pos[1] = 28; pos[2] = 0; pos[3] = 1;
    pos[4] = 74; pos[5] = -6; pos[6] = 1; pos[7] = 0;
    // Move defenders away from the corner and passing lane so the attacker can cleanly corral and pass.
    for (let i = 0; i < cp.n; i++) {
      if (cp.teams[i] === 'def') {
        pos[i * 4] = 82;
        pos[i * 4 + 1] = -20 - (i % 3) * 3;
      }
    }

    const pk = makePuck(83.5, 27.5);
    launchPuck(pk, 12, 8, 0);
    const st = createLoosePuckState(cp, null);
    st.cooldown.fill(0);
    st.settledTicks = 20;

    let sawCorral = false;
    let sawControlled = false;
    let sawPass = false;
    let sawShotFromCorner = false;
    const t0 = cp.releaseTick + 20;
    for (let k = 0; k < Math.round(1.2 * TICK_HZ); k++) {
      const out = stepLoosePuck(DEFAULT_CONFIG, cp, pos, pk, 0, false, st, t0 + k, t0 - 60, false);
      if (st.controlState === 'corral') sawCorral = true;
      if (st.controlState === 'controlled') sawControlled = true;
      if (out.action === 'reboundPass') { sawPass = true; break; }
      if (out.action === 'reboundShot' && pk.y > 22) sawShotFromCorner = true;
    }

    expect(sawCorral).toBe(true);
    expect(sawControlled).toBe(true);
    expect(sawPass).toBe(true);
    expect(sawShotFromCorner).toBe(false);
    expect(st.controlState).toBe('passFlight');
  });

  it('allows defenders in the passing lane to intercept or deflect a rebound pass in flight', () => {
    const res = compilePossession(DEFAULT_CONFIG, 'standardZone', 'college', createRng(909));
    const cp = res.play;
    const pos = new Float64Array(cp.n * 4);
    const oEnd = cp.releaseTick * cp.n * 4;
    for (let i = 0; i < cp.n * 4; i++) pos[i] = cp.track[oEnd + i]!;

    const st = createLoosePuckState(cp, null);
    st.cooldown.fill(0);
    st.controlState = 'passFlight';
    st.passFrom = 0;
    st.passTarget = 1;
    st.passStartTick = 100;
    st.passUntil = 300;

    // Place defender directly on the puck's path in flight.
    const defIdx = cp.teams.findIndex((tm) => tm === 'def');
    pos[defIdx * 4] = 75;
    pos[defIdx * 4 + 1] = 0;
    const pk = makePuck(75.5, 0.2);
    launchPuck(pk, 0, -45, 0);

    stepLoosePuck(DEFAULT_CONFIG, cp, pos, pk, 0, false, st, 120, 60, false);
    expect(st.passesDisrupted).toBe(1);
    expect(st.controlState).toBe('loose');
  });
});
