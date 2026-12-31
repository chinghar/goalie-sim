import { describe, expect, it } from 'vitest';
import { AIM_UNITS_PER_FT, DEFAULT_CONFIG, GLOVE, HEAD, type StanceId } from '../../src/sim/config';
import { createGoalie, goalieEye, updateGoalie } from '../../src/sim/goalie';
import { KEY, type InputState } from '../../src/sim/input';

const settle = (keys: number, heightFt = 6.083, ticks = 480, aim: Partial<InputState> = {}) => {
  const g = createGoalie(DEFAULT_CONFIG, heightFt);
  const input: InputState = { keys, aimLat: 0, aimH: 0, ...aim };
  for (let t = 0; t < ticks; t++) updateGoalie(g, input, true, 60, 0, DEFAULT_CONFIG, [], t);
  return g;
};
const eyeZ = (keys: number, h?: number) => {
  const out = [0, 0, 0];
  goalieEye(settle(keys, h), out);
  return out[2];
};

describe('goalie', () => {
  it('each stance changes eye level: standing > crouch > post > butterfly', () => {
    const e: Record<StanceId, number> = {
      standing: eyeZ(KEY.STAND), crouch: eyeZ(0), butterfly: eyeZ(KEY.BUTTERFLY), postL: eyeZ(KEY.POST_L), postR: eyeZ(KEY.POST_R),
    };
    expect(e.standing).toBeGreaterThan(e.crouch);
    expect(e.crouch).toBeGreaterThan(e.postL);
    expect(e.postL).toBeGreaterThan(e.butterfly);
    expect(e.postL).toBeCloseTo(e.postR, 6);
  });
  it('eye height scales with goalie height from 5\'0" to 6\'8"', () => {
    const lo = eyeZ(KEY.STAND, 5), hi = eyeZ(KEY.STAND, 6 + 8 / 12);
    expect(hi / lo).toBeCloseTo((6 + 8 / 12) / 5, 6);
    expect(eyeZ(KEY.STAND, 9)).toBeCloseTo(hi, 9); // clamped
    expect(eyeZ(KEY.STAND, 3)).toBeCloseTo(lo, 9);
  });
  it('butterfly seals the ice: pads drop to the ice', () => {
    const g = settle(KEY.BUTTERFLY);
    expect(g.boxes[0].cz - g.boxes[0].hz).toBeLessThan(0.05);
    expect(g.boxes[0].hl).toBeGreaterThan(1);
  });
  it('the glove moves at limited speed and cannot teleport to the aim', () => {
    const g = settle(0);
    const start = g.local[GLOVE * 6 + 1];
    const input: InputState = { keys: 0, aimLat: -2.5 * AIM_UNITS_PER_FT, aimH: 4 * AIM_UNITS_PER_FT };
    updateGoalie(g, input, true, 60, 0, DEFAULT_CONFIG, [], 0);
    const moved = Math.abs(g.local[GLOVE * 6 + 1] - start);
    expect(moved).toBeLessThanOrEqual(DEFAULT_CONFIG.goalie.gloveSpeed / 240 + 1e-12);
    for (let t = 0; t < 240; t++) updateGoalie(g, input, true, 60, 0, DEFAULT_CONFIG, [], t);
    expect(g.local[GLOVE * 6 + 1]).toBeCloseTo(-2.5, 6);
  });
  it('aiming on the blocker side moves the blocker, not the glove', () => {
    const rest = settle(0).local.slice();
    const g = settle(0, 6.083, 480, { aimLat: 2 * AIM_UNITS_PER_FT, aimH: 1 * AIM_UNITS_PER_FT });
    expect(g.local[GLOVE * 6 + 1]).toBeCloseTo(rest[GLOVE * 6 + 1], 9);
    expect(g.local[5 * 6 + 1]).toBeCloseTo(2, 6);
  });
  it('recovery from butterfly takes time', () => {
    const g = settle(KEY.BUTTERFLY);
    const headZ = () => g.world[HEAD * 3 + 2];
    const low = headZ();
    for (let t = 0; t < 24; t++) updateGoalie(g, { keys: 0, aimLat: 0, aimH: 0 }, true, 60, 0, DEFAULT_CONFIG, [], t);
    expect(headZ() - low).toBeLessThan(0.2); // 0.1 s after release: barely moved (recover delay)
  });
  it('look-down is rate limited, capped, and returns when released', () => {
    const g = settle(0);
    updateGoalie(g, { keys: KEY.LOOK_DOWN, aimLat: 0, aimH: 0 }, true, 60, 0, DEFAULT_CONFIG, [], 0);
    expect(g.look).toBeCloseTo(DEFAULT_CONFIG.goalie.lookDownRate / 240, 12);
    const held = settle(KEY.LOOK_DOWN);
    expect(held.look).toBe(DEFAULT_CONFIG.goalie.lookDownMax);
    for (let t = 0; t < 240; t++) updateGoalie(held, { keys: 0, aimLat: 0, aimH: 0 }, true, 60, 0, DEFAULT_CONFIG, [], t);
    expect(held.look).toBe(0);
  });
  it('T-push is faster than a shuffle', () => {
    const run = (keys: number) => { const g = settle(keys, 6.083, 60); return g.y; };
    expect(run(KEY.RIGHT | KEY.TPUSH)).toBeGreaterThan(run(KEY.RIGHT) + 0.5);
  });
});
