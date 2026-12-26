import { describe, expect, it } from 'vitest';
import { planChallenge } from '../../src/challenge/challenge';
import { planGame } from '../../src/fullgame/plan';
import { BLOCKER, DEFAULT_CONFIG, GLOVE, NET, RINK, TICK_HZ } from '../../src/sim/config';
import { KEY, type InputState } from '../../src/sim/input';
import { clamp } from '../../src/sim/math';
import { makeScenario } from '../../src/sim/scenario';
import { createSim, getResult, step } from '../../src/sim/sim';

/** Position goalie on the angle bisector + press G after `reactMs` on flight (and on loose rebounds). */
function runShotWithG(
  scenario: ReturnType<typeof makeScenario>,
  seed: number,
  opts: { reactMs: number | null; position: boolean; butterflyLow?: boolean },
) {
  const sim = createSim(scenario, seed);
  const reactTicks = opts.reactMs === null ? 999999 : Math.round((opts.reactMs / 1000) * TICK_HZ);
  const inp: InputState = { keys: 0, aimLat: 0, aimH: 0 };
  let safety = 0;
  while (sim.phase !== 'done' && safety++ < 3200) {
    const g = sim.goalie, pk = sim.puck, t = sim.tick;
    let keys = 0;
    if (opts.position) {
      const dx = Math.max(2, RINK.goalLineX - pk.x);
      const depth = clamp(dx < 20 ? 3.2 : 4.4, 2.0, 5.0);
      const targetX = RINK.goalLineX - depth;
      const targetY = clamp(pk.y * (1 - depth / dx), -(NET.halfWidth - 0.5), NET.halfWidth - 0.5);
      if (targetY - g.y > 0.18) keys |= KEY.RIGHT;
      else if (targetY - g.y < -0.18) keys |= KEY.LEFT;
      if (Math.abs(targetY - g.y) > 1.3) keys |= KEY.TPUSH;
      if (targetX - g.x < -0.3) keys |= KEY.OUT;
      else if (targetX - g.x > 0.3) keys |= KEY.IN;
    }
    if (t >= sim.shot.releaseTick + reactTicks && !sim.outcome) {
      keys |= KEY.COVER; // G: glove/blocker reaction in flight, cover on loose rebound
      if (opts.butterflyLow && pk.z < 1.35) keys |= KEY.BUTTERFLY;
    }
    inp.keys = keys;
    step(sim, inp);
  }
  return { sim, result: getResult(sim)! };
}

describe('context-sensitive G glove reaction & catch/deflection physics', () => {
  it('pressing G in flight snaps glove on left shots and blocker on right shots (never drops to cover)', () => {
    const leftShot = {
      ...makeScenario('slot', 'college'),
      release: { x: 65, y: 0 },
      target: { y: -2.1, z: 3.1 },
      speedMph: 65,
      traffic: 'none' as const,
      puckMotion: 'clean' as const,
    };
    const rightShot = { ...leftShot, target: { y: 2.1, z: 3.1 } };

    const simL = createSim(leftShot, 1);
    const simR = createSim(rightShot, 1);
    for (let t = 0; t <= simL.shot.releaseTick + 25; t++) {
      const k = t >= simL.shot.releaseTick + 8 ? KEY.COVER : 0;
      step(simL, { keys: k, aimLat: 0, aimH: 0 });
      step(simR, { keys: k, aimLat: 0, aimH: 0 });
    }
    expect(simL.goalie.gloveTargetHand).toBe(GLOVE);
    expect(simL.goalie.coverTicks).toBe(0);
    expect(simR.goalie.gloveTargetHand).toBe(BLOCKER);
    expect(simR.goalie.coverTicks).toBe(0);
  });

  it('produces clean glove catches, glove-rim deflections, and goals depending on positioning and G timing', () => {
    // 1. High glove-side corner shot + timely G => clean catch
    const catchShot = {
      ...makeScenario('slot', 'college'),
      release: { x: 60, y: 0 },
      target: { y: -2.45, z: 3.45 },
      speedMph: 62,
      traffic: 'none' as const,
      puckMotion: 'clean' as const,
    };
    const caught = runShotWithG(catchShot, 10, { reactMs: 90, position: true });
    expect(caught.result.outcome).toBe('save');
    expect(caught.result.contactPart).toBe('glove');
    expect(caught.result.controlled).toBe(true);

    // 2. Same shot with no G press and no movement => beats goalie into the top corner
    const beaten = runShotWithG(catchShot, 10, { reactMs: null, position: false });
    expect(beaten.result.outcome).toBe('goal');

    // 3. Sweep edge targets & reaction latencies to verify both clean catches and glove-rim deflections occur
    let cleanCatches = 0;
    let gloveDeflections = 0;
    for (let i = 0; i < 30; i++) {
      const sc = {
        ...makeScenario('slot', 'college'),
        release: { x: 64, y: 0 },
        target: { y: -1.5 - (i % 10) * 0.14, z: 2.3 + Math.floor(i / 10) * 0.5 },
        speedMph: 74,
        traffic: 'none' as const,
        puckMotion: 'clean' as const,
      };
      const { result } = runShotWithG(sc, 20 + i, { reactMs: 120 + (i % 5) * 40, position: true });
      if (result.contactPart === 'glove') {
        if (result.controlled) cleanCatches++;
        else if (result.rebound) gloveDeflections++;
      }
    }
    expect(cleanCatches).toBeGreaterThan(0);
    expect(gloveDeflections).toBeGreaterThan(0);
  });

  it('calibrates realistic NHL save percentages across 60 shots (positioned + timely G >> stationary/no G)', () => {
    let goodOnNet = 0, goodSaves = 0;
    let badOnNet = 0, badSaves = 0;

    for (let seed = 1; seed <= 60; seed++) {
      const sc = makeScenario(seed % 3 === 0 ? 'point' : 'slot', 'college');
      const good = runShotWithG(sc, seed * 13, { reactMs: 150, position: true, butterflyLow: true }).result;
      const bad = runShotWithG(sc, seed * 13, { reactMs: null, position: false, butterflyLow: false }).result;
      if (good.outcome === 'save' || good.outcome === 'goal') {
        goodOnNet++;
        if (good.outcome === 'save') goodSaves++;
      }
      if (bad.outcome === 'save' || bad.outcome === 'goal') {
        badOnNet++;
        if (bad.outcome === 'save') badSaves++;
      }
    }
    const goodSvPct = goodSaves / Math.max(1, goodOnNet);
    const badSvPct = badSaves / Math.max(1, badOnNet);
    // Well-positioned + timely G achieves realistic strong NHL save % without being 100% invincible,
    // and clearly outperforms stationary / unreacting play.
    expect(goodSvPct).toBeGreaterThanOrEqual(0.75);
    expect(goodSvPct).toBeLessThan(1.0);
    expect(goodSvPct).toBeGreaterThan(badSvPct + 0.1);
  });

  it('prevents holding or spamming G before release from granting a free glove snap', () => {
    const highGlove = {
      ...makeScenario('slot', 'college'),
      release: { x: 64, y: 0 },
      target: { y: -2.15, z: 3.15 },
      speedMph: 65,
      traffic: 'none' as const,
      puckMotion: 'clean' as const,
    };

    // 1. Holding G continuously from tick 0 must NOT auto-snap when the shot releases.
    const simHold = createSim(highGlove, 7);
    let heldSnapTicks = 0;
    for (let t = 0; t <= simHold.shot.releaseTick + 35; t++) {
      step(simHold, { keys: KEY.COVER, aimLat: 0, aimH: 0 });
      if (t >= simHold.shot.releaseTick && simHold.goalie.gloveReactTicks > 0) heldSnapTicks++;
    }
    expect(heldSnapTicks).toBe(0);

    // 2. Spamming G every 0.15s before and during the shot locks out the hands on cooldown.
    const simSpam = createSim(highGlove, 7);
    let spamSnapTicks = 0;
    for (let t = 0; t <= simSpam.shot.releaseTick + 35; t++) {
      const tap = t % 36 === 0 ? KEY.COVER : 0;
      step(simSpam, { keys: tap, aimLat: 0, aimH: 0 });
      if (t >= simSpam.shot.releaseTick && simSpam.goalie.gloveReactTicks > 0) spamSnapTicks++;
    }
    expect(spamSnapTicks).toBe(0);
    expect(simSpam.goalie.gloveCooldownTicks).toBeGreaterThan(0);

    // 3. A single well-timed press of G after release triggers cleanly with zero cooldown penalty beforehand.
    const simTimed = createSim(highGlove, 7);
    let timedSnapTicks = 0;
    for (let t = 0; t <= simTimed.shot.releaseTick + 35; t++) {
      const tap = t === simTimed.shot.releaseTick + 12 ? KEY.COVER : 0;
      step(simTimed, { keys: tap, aimLat: 0, aimH: 0 });
      if (simTimed.goalie.gloveReactTicks > 0) timedSnapTicks++;
    }
    expect(timedSnapTicks).toBeGreaterThan(10);
  });

  it('works consistently across Full Game and Challenge modes', () => {
    const fg = planGame(5, 'pro', 'college').shots[0]!;
    const fgRes = runShotWithG({ ...fg.scenario, goalieHeightFt: DEFAULT_CONFIG.goalie.heightFt }, fg.seed, { reactMs: 140, position: true, butterflyLow: true });
    expect(['save', 'goal', 'post', 'crossbar', 'miss']).toContain(fgRes.result.outcome);

    const ch = planChallenge(5, 'pro', 'college')[0]!;
    const chRes = runShotWithG({ ...ch.scenario, goalieHeightFt: DEFAULT_CONFIG.goalie.heightFt }, ch.seed, { reactMs: 140, position: true, butterflyLow: true });
    expect(['save', 'goal', 'post', 'crossbar', 'miss']).toContain(chRes.result.outcome);
  });
});
