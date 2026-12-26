import { describe, expect, it } from 'vitest';
import { NET, RINK, TICK_HZ } from '../../src/sim/config';
import { KEY, type InputState } from '../../src/sim/input';
import { clamp } from '../../src/sim/math';
import { makeScenario } from '../../src/sim/scenario';
import { createSim, getResult, step } from '../../src/sim/sim';

function simActive(seed: number, preset: 'slot' | 'point' | 'oneTimer') {
  const sim = createSim(makeScenario(preset, 'college'), seed);
  const reactTicks = Math.round(0.14 * TICK_HZ);
  const inp: InputState = { keys: 0, aimLat: 0, aimH: 0 };
  let safety = 0;
  while (sim.phase !== 'done' && safety++ < 3200) {
    const g = sim.goalie, pk = sim.puck, t = sim.tick;
    const dx = Math.max(2, RINK.goalLineX - pk.x);
    const depth = clamp(dx < 20 ? 3.2 : 4.4, 2.0, 5.0);
    const targetX = RINK.goalLineX - depth;
    const targetY = clamp(pk.y * (1 - depth / dx), -(NET.halfWidth - 0.5), NET.halfWidth - 0.5);
    let keys = 0;
    if (targetY - g.y > 0.16) keys |= KEY.RIGHT;
    else if (targetY - g.y < -0.16) keys |= KEY.LEFT;
    if (Math.abs(targetY - g.y) > 1.2) keys |= KEY.TPUSH;
    if (targetX - g.x < -0.3) keys |= KEY.OUT;
    else if (targetX - g.x > 0.3) keys |= KEY.IN;
    if (t >= sim.shot.releaseTick + reactTicks && !sim.outcome) {
      keys |= KEY.COVER;
      if (pk.z < 1.35) keys |= KEY.BUTTERFLY;
    }
    inp.keys = keys;
    step(sim, inp);
  }
  return getResult(sim)!;
}

function simStagnant(seed: number, preset: 'slot' | 'point' | 'oneTimer') {
  const sim = createSim(makeScenario(preset, 'college'), seed);
  const idle: InputState = { keys: 0, aimLat: 0, aimH: 0 };
  let safety = 0;
  while (sim.phase !== 'done' && safety++ < 2400) step(sim, idle);
  return getResult(sim)!;
}

describe('pro open-net reading & high-xG shot selection', () => {
  it('punishes a stagnant unreacting goalie (>55% goals) while active play keeps realistic NHL SV%', () => {
    let stagGoals = 0, stagOnNet = 0;
    let actSaves = 0, actOnNet = 0;
    const presets = ['slot', 'point', 'oneTimer'] as const;

    for (let i = 1; i <= 60; i++) {
      const preset = presets[i % presets.length]!;
      const s = simStagnant(i * 19, preset);
      if (s.outcome === 'save' || s.outcome === 'goal') {
        stagOnNet++;
        if (s.outcome === 'goal') stagGoals++;
      }
      const a = simActive(i * 19, preset);
      if (a.outcome === 'save' || a.outcome === 'goal') {
        actOnNet++;
        if (a.outcome === 'save') actSaves++;
      }
    }

    const stagGoalRate = stagGoals / Math.max(1, stagOnNet);
    const actSvPct = actSaves / Math.max(1, actOnNet);
    expect(stagGoalRate).toBeGreaterThanOrEqual(0.55);
    expect(actSvPct).toBeGreaterThanOrEqual(0.75);
    expect(actSvPct).toBeLessThan(1.0);
  });

  it('reads open side when goalie cheats to one post and elevates over an early butterfly', () => {
    let aimedOpen = 0;
    let highOverButterfly = 0;
    for (let seed = 1; seed <= 25; seed++) {
      const sc = { ...makeScenario('slot', 'college'), release: { x: 68, y: 0 }, traffic: 'none' as const, puckMotion: 'clean' as const };
      // Goalie pinned to right post (+y) => open side is left (-y)
      const sPost = createSim(sc, seed);
      while (sPost.tick <= sPost.shot.releaseTick) step(sPost, { keys: KEY.POST_R, aimLat: 0, aimH: 0 });
      if (sPost.shot.target.y < -0.5) aimedOpen++;
      if (sPost.shot.target.z > 2.4) highOverButterfly++;
    }
    expect(aimedOpen).toBeGreaterThanOrEqual(16);
    expect(highOverButterfly).toBeGreaterThanOrEqual(16);
  });
});
