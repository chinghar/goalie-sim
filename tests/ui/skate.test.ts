import { describe, expect, it } from 'vitest';
import { DT } from '../../src/sim/config';
import { LOOK } from '../../src/render/look';
import { motionFrom, newMotion, newPose, skatePose, type LegPose, type Pose } from '../../src/render/skate';

const pose = (phase: number, speed: number, travel = 0, turn = 0): Pose =>
  skatePose(phase, { speed, travel, turn }, newPose());
const mf = (dx: number, dy: number, fc: number, fs: number) =>
  motionFrom(0, 0, fc, fs, dx, dy, fc, fs, newMotion());
const legKeys: (keyof LegPose)[] = ['flex', 'abduct', 'twist', 'knee', 'ankle'];
const TAU = 2 * Math.PI;

describe('motionFrom', () => {
  it('forward', () => {
    const m = mf(20 * DT, 0, 1, 0);
    expect(Math.abs(m.speed - 20)).toBeLessThan(1e-9);
    expect(m.travel).toBe(0);
  });
  it('backward', () => expect(Math.abs(mf(20 * DT, 0, -1, 0).travel)).toBeCloseTo(Math.PI, 9));
  it('moving to the right of a +y facing', () => expect(mf(20 * DT, 0, 0, 1).travel).toBeCloseTo(-Math.PI / 2, 9));
  it('a jump gives zero speed', () => expect(mf(LOOK.strideJumpFt + 1, 0, 1, 0).speed).toBe(0));
  it('zero facing stays finite', () => {
    const m = mf(20 * DT, 0, 0, 0);
    expect(Number.isFinite(m.travel) && Number.isFinite(m.turn)).toBe(true);
  });
  it('turn rate', () => {
    const m = motionFrom(0, 0, 1, 0, 0, 0, Math.cos(0.01), Math.sin(0.01), newMotion());
    expect(m.turn).toBeCloseTo(0.01 / DT, 9);
  });
});

describe('skatePose', () => {
  it('is deterministic', () => expect(pose(1.3, 14, 0.2, 0.1)).toEqual(pose(1.3, 14, 0.2, 0.1)));
  it('stand is symmetric and crouched', () => {
    const p = pose(0, 0);
    for (const k of legKeys) expect(p.legL[k]).toBe(p.legR[k]);
    expect(p.legL.knee).toBeGreaterThanOrEqual(LOOK.skate.standKnee - 1e-9);
    expect(p.shift).toBe(0);
  });
  it('legs alternate and push out', () => {
    let maxAbduct = 0;
    for (let i = 0; i < 64; i++) {
      const ph = (i / 64) * TAU;
      const a = pose(ph, 20), b = pose(ph + Math.PI, 20);
      maxAbduct = Math.max(maxAbduct, a.legL.abduct);
      for (const k of legKeys) expect(a.legL[k]).toBeCloseTo(b.legR[k], 9);
    }
    expect(maxAbduct).toBeGreaterThanOrEqual(0.25);
  });
  it('leans more with speed', () => {
    expect(pose(0, 25).lean).toBeGreaterThan(pose(0, 8).lean);
    expect(pose(0, 8).lean).toBeGreaterThan(pose(0, 0).lean);
  });
  it('shifts weight to the right leg while the left pushes', () => expect(pose(Math.PI / 2, 20).shift).toBeGreaterThan(0));
  it('swings the shoulders against the pushing leg', () => {
    const l = pose(Math.PI / 2, 20).twist, r = pose(1.5 * Math.PI, 20).twist;
    expect(l * r).toBeLessThan(0);
    expect(Math.abs(l)).toBeGreaterThanOrEqual(0.05);
    expect(Math.abs(r)).toBeGreaterThanOrEqual(0.05);
  });
  it('changes smoothly with speed and phase', () => {
    let prev: Pose | null = null;
    let ph = 0;
    for (let s = 0; s <= 35; s += 0.05) {
      const p = pose(ph, s);
      if (prev) {
        expect(Math.abs(p.shift - prev.shift)).toBeLessThanOrEqual(0.06);
        for (const k of ['lean', 'roll', 'twist'] as const) expect(Math.abs(p[k] - prev[k])).toBeLessThanOrEqual(0.06);
        for (const side of ['legL', 'legR'] as const)
          for (const k of legKeys) expect(Math.abs(p[side][k] - prev[side][k])).toBeLessThanOrEqual(0.06);
      }
      prev = p;
      ph += (TAU * 0.05) / LOOK.strideLengthFt;
    }
  });
  it('clamps at absurd speed', () => {
    const p = pose(1, 200);
    for (const side of [p.legL, p.legR]) for (const k of legKeys) {
      expect(Number.isFinite(side[k])).toBe(true);
      expect(Math.abs(side[k])).toBeLessThanOrEqual(1.6);
    }
  });
});
