import { describe, expect, it } from 'vitest';
import { DEFAULT_CONFIG, DT } from '../../src/sim/config';
import { compilePlay } from '../../src/sim/play';
import { PLAY_PRESET_IDS, PLAY_PRESETS } from '../../src/sim/plays';
import { createRng } from '../../src/sim/rng';
import { LOOK } from '../../src/render/look';
import {
  motionFrom, newMotion, newPose, newSkateSmooth, skatePose, smoothMotion, type LegPose, type Pose,
} from '../../src/render/skate';
import { newStride, stepStride } from '../../src/render/stride';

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

describe('turns, crossovers and backward skating', () => {
  const sweep = (f: (ph: number) => void) => { for (let i = 0; i < 64; i++) f((i / 64) * TAU); };
  it('leans into a turn, within rollMax', () => {
    expect(pose(0, 20, 0, 1.5).roll).toBeLessThan(0);
    expect(pose(0, 20, 0, -1.5).roll).toBeGreaterThan(0);
    expect(Math.abs(pose(0, 40, 0, 3).roll)).toBeLessThanOrEqual(LOOK.skate.rollMax + 1e-9);
  });
  it('crosses the outside leg over only above the crossover turn', () => {
    const above = LOOK.skate.crossoverFull + 0.1;
    let minR = 0;
    sweep((ph) => { minR = Math.min(minR, pose(ph, 20, 0, above).legR.abduct); });
    expect(minR).toBeLessThan(0);
    let minL = 0;
    sweep((ph) => { minL = Math.min(minL, pose(ph, 20, 0, -above).legL.abduct); });
    expect(minL).toBeLessThan(0);
    sweep((ph) => {
      expect(pose(ph, 20, 0, LOOK.skate.crossoverTurn).legR.abduct).toBeGreaterThanOrEqual(0);
      expect(pose(ph, 20, 0, 0).legR.abduct).toBeGreaterThanOrEqual(0);
    });
  });
  it('skates backward upright with heel-out C-pushes', () => {
    let cPush = false;
    sweep((ph) => {
      const p = pose(ph, 12, Math.PI);
      expect(p.lean).toBeLessThanOrEqual(LOOK.skate.backLean + 1e-9);
      for (const l of [p.legL, p.legR]) if (l.twist < 0 && l.abduct > 0) cPush = true;
    });
    expect(cPush).toBe(true);
    sweep((ph) => {
      const p = pose(ph, 12, 0);
      expect(Math.min(p.legL.twist, p.legR.twist)).toBeGreaterThanOrEqual(0);
    });
  });
  it('changes smoothly with travel and turn', () => {
    const diff = (a: Pose, b: Pose) => {
      let d = Math.max(Math.abs(a.shift - b.shift), Math.abs(a.lean - b.lean), Math.abs(a.roll - b.roll), Math.abs(a.twist - b.twist));
      for (const side of ['legL', 'legR'] as const) for (const k of legKeys) d = Math.max(d, Math.abs(a[side][k] - b[side][k]));
      return d;
    };
    for (const ph of [0.7, Math.PI / 2, 4]) {
      for (let i = 1; i <= 200; i++) {
        expect(diff(pose(ph, 12, ((i - 1) / 200) * Math.PI), pose(ph, 12, (i / 200) * Math.PI))).toBeLessThanOrEqual(0.06);
        expect(diff(pose(ph, 20, 0, -3 + ((i - 1) * 6) / 200), pose(ph, 20, 0, -3 + (i * 6) / 200))).toBeLessThanOrEqual(0.06);
      }
    }
  });
});

const poseDiff = (a: Pose, b: Pose): number => {
  let d = Math.max(Math.abs(a.shift - b.shift), Math.abs(a.lean - b.lean), Math.abs(a.roll - b.roll), Math.abs(a.twist - b.twist));
  for (const side of ['legL', 'legR'] as const) for (const k of legKeys) d = Math.max(d, Math.abs(a[side][k] - b[side][k]));
  return d;
};

describe('smoothMotion', () => {
  const raw = { speed: 20, travel: 3, turn: -2 };
  it('snaps on the first call', () => expect(smoothMotion(newSkateSmooth(), raw, 1, newMotion())).toEqual(raw));
  it('holds still for zero ticks', () => {
    const s = newSkateSmooth();
    smoothMotion(s, { speed: 0, travel: 0, turn: 0 }, 1, newMotion());
    smoothMotion(s, raw, 5, newMotion());
    const before = { ...s };
    expect(smoothMotion(s, { speed: 3, travel: -1, turn: 4 }, 0, newMotion())).toEqual({ speed: s.speed, travel: s.travel, turn: s.turn });
    expect(s).toEqual(before);
  });
  it('four ticks at once equal four single ticks', () => {
    const a = newSkateSmooth(), b = newSkateSmooth(), m = newMotion(), start = { speed: 0, travel: -3, turn: 1 };
    smoothMotion(a, start, 1, m); smoothMotion(b, start, 1, m);
    smoothMotion(a, raw, 4, m);
    for (let i = 0; i < 4; i++) smoothMotion(b, raw, 1, m);
    for (const k of ['speed', 'travel', 'turn'] as const) expect(Math.abs(a[k] - b[k])).toBeLessThan(1e-9);
  });
  it('travel takes the short way round', () => {
    const s = newSkateSmooth(), m = newMotion();
    smoothMotion(s, { speed: 10, travel: 3, turn: 0 }, 1, m);
    smoothMotion(s, { speed: 10, travel: -3, turn: 0 }, 1, m);
    expect(Math.abs(m.travel)).toBeGreaterThan(3);
  });
  it('a reset snaps to the raw motion', () => {
    const s = newSkateSmooth(), m = newMotion();
    smoothMotion(s, raw, 1, m);
    s.has = false;
    expect(smoothMotion(s, { speed: 0, travel: 0, turn: 0 }, 1, m)).toEqual({ speed: 0, travel: 0, turn: 0 });
  });
});

describe('turn lean needs a forward stride', () => {
  it('a slow pivot stays upright with no crossover', () => {
    for (let i = 0; i < 64; i++) {
      const p = pose((i / 64) * TAU, 3.9, 0, 12), q = pose((i / 64) * TAU, 3.9, 0, 0);
      expect(Math.abs(p.roll)).toBe(0);
      expect(poseDiff(p, q)).toBe(0);
    }
  });
  it('a fast sustained turn still leans', () => {
    expect(pose(0, 15, 0, 1.5).roll).toBeLessThan(-0.1);
    expect(pose(0, 18, 0, -2).roll).toBeGreaterThan(0.1);
  });
});

/** Largest per-tick pose change over all compiled preset plays, every skater, ticks 1..release.
 * motion: the part caused by the motion changing (pose at this tick's phase with last tick's motion vs this tick's);
 * total: the whole change, which also holds the stride itself (pushAbduct * phase step, 0.061 rad a tick at 20 ft/s). */
function maxPlayJump(smoothed: boolean): { motion: number; total: number; where: string } {
  const worst = { motion: 0, total: 0, where: '' };
  const was = newMotion();
  for (const id of PLAY_PRESET_IDS) for (const seed of [1, 2, 3]) {
    const cp = compilePlay(DEFAULT_CONFIG, PLAY_PRESETS[id], createRng(seed), null);
    const tr = cp.track, n = cp.n;
    for (let i = 0; i < n; i++) {
      const st = newStride(), sm = newSkateSmooth(), raw = newMotion(), m = newMotion();
      let prev: Pose | null = null;
      for (let t = 1; t <= cp.releaseTick; t++) {
        const a = ((t - 1) * n + i) * 4, b = (t * n + i) * 4;
        motionFrom(tr[a], tr[a + 1], tr[a + 2], tr[a + 3], tr[b], tr[b + 1], tr[b + 2], tr[b + 3], raw);
        const ph = stepStride(st, tr[b], tr[b + 1]);
        const cur = smoothed ? smoothMotion(sm, raw, 1, m) : raw;
        const p = skatePose(ph, cur, newPose());
        if (prev) {
          const d = poseDiff(skatePose(ph, was, newPose()), p);
          if (d > worst.motion) { worst.motion = d; worst.where = `${id} seed ${seed} ${cp.ids[i]} t=${t}`; }
          worst.total = Math.max(worst.total, poseDiff(prev, p));
        }
        was.speed = cur.speed; was.travel = cur.travel; was.turn = cur.turn;
        prev = p;
      }
    }
  }
  return worst;
}

describe('compiled plays', () => {
  it('no pose field jumps more than 0.06 between ticks from a motion change', () => {
    const raw = maxPlayJump(false), w = maxPlayJump(true);
    process.stderr.write(`per-tick pose change, raw: motion ${raw.motion.toFixed(4)} (${raw.where}) total ${raw.total.toFixed(4)}\n`);
    process.stderr.write(`per-tick pose change, smoothed: motion ${w.motion.toFixed(4)} (${w.where}) total ${w.total.toFixed(4)}\n`);
    expect(w.motion).toBeLessThanOrEqual(0.06);
  });
});
