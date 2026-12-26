import { describe, expect, it } from 'vitest';
import { DEFAULT_CONFIG, DT } from '../../src/sim/config';
import { createLoosePuckState, stepLoosePuck } from '../../src/sim/loosePuck';
import { compilePossession } from '../../src/sim/possession';
import { integratePuck, launchPuck, makePuck } from '../../src/sim/puck';
import {
  computePassReleaseVelocity,
  evaluateReceptionQuality,
  getReboundPassStats,
  REBOUND_PASS_CFG,
  resetReboundPassStats,
} from '../../src/sim/reboundPass';
import { createRng } from '../../src/sim/rng';

describe('Physics-based post-rebound offensive passing & reception', () => {
  it('centralized target distribution sums to 100%', () => {
    const T = REBOUND_PASS_CFG.targets;
    expect(T.clean + T.imperfect + T.deflected + T.slipped + T.failedControl).toBeCloseTo(1, 6);
  });

  it('routine short unobstructed passes are highly reliable while hot/stretched/awkward reaches bobble or bounce', () => {
    const rngEasy = new Uint32Array([12345]);
    const rngHard = new Uint32Array([12345]);
    let easyClean = 0;
    let hardClean = 0;
    let hardBobble = 0;
    let hardFail = 0;
    const N = 1000;
    for (let i = 0; i < N; i++) {
      if (evaluateReceptionQuality(1.2, 42, 0.9, 10, false, rngEasy) === 'clean') easyClean++;
      const q = evaluateReceptionQuality(3.0, 68, -0.2, 24, true, rngHard);
      if (q === 'clean') hardClean++;
      else if (q === 'imperfect') hardBobble++;
      else hardFail++;
    }
    expect(easyClean / N).toBeGreaterThan(0.90);
    expect(hardClean / N).toBeLessThan(0.65);
    expect(hardBobble).toBeGreaterThan(150);
    expect(hardFail).toBeGreaterThan(40);
  });

  it('adds greater release spread under defensive pressure & cross-ice angle than on calm short passes', () => {
    const out = new Float64Array(2);
    const rngA = new Uint32Array([777]);
    const rngB = new Uint32Array([777]);
    let calmErr = 0, pressErr = 0;
    for (let i = 0; i < 400; i++) {
      computePassReleaseVelocity(70, 20, 70, 8, 0, 0, 50, 14, 0.95, false, rngA, out);
      calmErr += Math.abs(out[0]!); // ideal vx is 0
      computePassReleaseVelocity(70, 20, 70, -16, 0, 0, 55, 3.0, 0.1, true, rngB, out);
      pressErr += Math.abs(out[0]!);
    }
    expect(pressErr).toBeGreaterThan(calmErr * 2.5);
  });

  it('detects a pass slipping past a receiver outside stick reach while keeping the puck live', () => {
    resetReboundPassStats();
    const { play: cp } = compilePossession(DEFAULT_CONFIG, 'standardZone', 'college', createRng(501));
    const pos = new Float64Array(cp.n * 4);
    // Put receiver 1 stationary at (74, 0), defenders far away, and fire a pass 4.8 ft behind receiver's skates.
    for (let i = 0; i < cp.n; i++) {
      pos[i * 4] = cp.teams[i] === 'def' ? 50 : 60;
      pos[i * 4 + 1] = -28;
      pos[i * 4 + 2] = 1;
      pos[i * 4 + 3] = 0;
    }
    pos[4] = 74; pos[5] = 0; pos[6] = 1; pos[7] = 0; // intended receiver 1

    const st = createLoosePuckState(cp, null);
    st.cooldown.fill(0);
    st.postReboundActive = true;
    st.postReboundEndTick = 1000;
    st.controlState = 'passFlight';
    st.passQualifying = true;
    st.passKind = 'crossIce';
    st.passDist = 24;
    st.passPressure = 0.6;
    st.passFrom = 0;
    st.passTarget = 1;
    st.passStartTick = 100;
    st.passUntil = 260;
    st.passClosestDist = 14;

    const pk = makePuck(69.2, 12);
    launchPuck(pk, 0, -52, 0);

    let slipped = false;
    for (let t = 101; t < 200; t++) {
      integratePuck(pk, DEFAULT_CONFIG.physics, 0.6);
      // Freeze receiver so we isolate the physical slip-past geometry
      pos[4] = 74; pos[5] = 0;
      stepLoosePuck(DEFAULT_CONFIG, cp, pos, pk, 0, false, st, t, 60, false);
      if (st.lastPassOutcome === 'slipped') { slipped = true; break; }
    }

    expect(slipped).toBe(true);
    expect(st.controlState).toBe('loose'); // puck remains live!
    expect(Math.abs(pk.vy)).toBeGreaterThan(10 * DT);
    expect(getReboundPassStats().slipped).toBe(1);
  });

  it('activates post-rebound state outside the crease and ends it on defensive possession or new shot', () => {
    const { play: cp } = compilePossession(DEFAULT_CONFIG, 'reboundScramble', 'college', createRng(602));
    const pos = new Float64Array(cp.n * 4);
    for (let i = 0; i < cp.n; i++) {
      pos[i * 4] = cp.teams[i] === 'def' ? 50 : 62;
      pos[i * 4 + 1] = -25;
      pos[i * 4 + 2] = 1;
      pos[i * 4 + 3] = 0;
    }
    // Attacker 0 recovers rebound outside crease in the corner
    pos[0] = 84; pos[1] = 26;
    const pk = makePuck(84, 25.5);
    const st = createLoosePuckState(cp, null);
    st.cooldown.fill(0);
    st.settledTicks = 20;

    stepLoosePuck(DEFAULT_CONFIG, cp, pos, pk, 0, false, st, 200, -1, false);
    expect(st.postReboundActive).toBe(true);

    // Puck exiting zone ends post-rebound state
    pk.x = 20;
    stepLoosePuck(DEFAULT_CONFIG, cp, pos, pk, 0, false, st, 201, -1, false);
    expect(st.postReboundActive).toBe(false);
  });
});
