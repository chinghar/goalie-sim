import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { planChallenge } from '../../src/challenge/challenge';
import { planGame } from '../../src/fullgame/plan';
import { LOOK } from '../../src/render/look';
import { applyPose, makeRig } from '../../src/render/rig';
import { createGait, POSE_KEYS, resetGait, stepGait, type Pose } from '../../src/render/gait';
import { attemptScenario, dailyFor, standing, turnSeed, type Schedule, type Shootout } from '../../src/shootout/daily';
import schedule from '../../src/shootout/data/schedule.json';
import shootouts from '../../src/shootout/data/shootouts.json';
import { DEFAULT_CONFIG, DT } from '../../src/sim/config';
import { PLAY_PRESETS } from '../../src/sim/plays';
import { makeScenario, type Scenario } from '../../src/sim/scenario';
import { S_GAIT, S_PUCK, S_SKATERS, SKATER_FIELDS } from '../../src/sim/snapshot';
import { GAIT_FIELDS, newSkate, setMoving, stepSkate, writeGait } from '../../src/sim/skate';
import { planShot, type ModeId } from '../../src/ui/drills';

// Skating is the same everywhere: driven through the game's own loops (session and overtime), never a copy of them.
// Limits: poses at the same sim tick agree to 1e-9. Between two 60 fps frames no part of the body turns faster than 14 rad/s and no
// skate moves faster than 26 ft/s against the body, whose own turn is part of that (a skate turns up to 17 rad/s); the chest may add a shot's or a pass's swing to that (6 rad/s).
// A goal stops play mid-frame, which can add one tick.
const FRAME = 1 / 60 + DT + 1e-6, TURN = 14 * FRAME, MOVE = 26 * FRAME, SWING = LOOK.skate.swingRate * FRAME;
const LIMIT = POSE_KEYS.map((k) => (k.startsWith('chest') || k === 'hipZ' ? SWING : 0) + (/^.yaw/.test(k) ? 17 * FRAME : /yaw|pitch|roll|toe|free|pump/i.test(k) ? TURN : MOVE));
type Session = typeof import('../../src/ui/session')['session'];
type Skating = typeof import('../../src/render/skating');
let session: Session, sk: Skating, ot: typeof import('../../src/ui/overtime');

const nums = (p: Pose): number[] => POSE_KEYS.map((k) => p[k]);
const far = (a: number[], b: number[]) => a.reduce((m, x, i) => Math.max(m, Math.abs(x - b[i]!)), 0);
const everyone = () => sk.skating.map((p) => nums(p.gait.pose));
const drawn = () => sk.skating.map((p) => nums(p.drawn));
const seedOf = (seed: number | null) => vi.spyOn(crypto, 'getRandomValues').mockImplementation((a) => { (a as Uint32Array).fill(seed ?? 1); return a; });
/** The biggest move between two poses, as a share of its limit. */
const step = (a: number[], b: number[]) => a.reduce((m, x, i) => Math.max(m, Math.abs(x - b[i]!) / LIMIT[i]!), 0);
/** One drawn frame. The clock moves with the frames, so the brief freeze on a save lasts as many of them as in the game. */
let clock = 0;
const frame = (fps: number, scale = 1) => { clock += 1000 / fps; session.advance(1 / fps, scale); };

beforeAll(async () => {
  vi.resetModules();
  const mem = new Map<string, string>();
  const localStorage = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => { mem.set(k, v); }, removeItem: (k: string) => { mem.delete(k); } };
  Object.defineProperty(globalThis, 'window', { configurable: true, value: { localStorage, matchMedia: () => ({ matches: false }) } });
  const none = () => {};
  vi.doMock('../../src/audio/sfx', () => ({ playEvent: none, setVolume: none, startGoalHorn: none, stopGoalHorn: none, unlockAudio: none }));
  vi.doMock('../../src/audio/crowd', () => ({ crowdFrame: none, crowdReact: none, playOrganCharge: none }));
  ({ session } = await import('../../src/ui/session'));
  sk = await import('../../src/render/skating');
  ot = await import('../../src/ui/overtime');
});

beforeEach(() => { vi.spyOn(performance, 'now').mockImplementation(() => clock); });

const goalieHeightFt = DEFAULT_CONFIG.goalie.heightFt;
const slot = makeScenario('slot', 'college');
const drill = (m: ModeId): [string, Scenario, number] => {
  const random = vi.spyOn(Math, 'random').mockReturnValue(0.5); // the same shot every run
  const s = planShot(m, slot, 1, Date.UTC(2026, 11, 20))!;
  random.mockRestore();
  return [`drill ${m}`, s.scenario, s.seed ?? 9];
};
const day = '2026-12-20', shoot = dailyFor(day, shootouts as unknown as Shootout[], schedule as unknown as Schedule).shootout;
const turn = standing(shoot, day, []).next!;
const game = planGame(7, 'pro', 'college').shots[2]!, friend = planChallenge(7, 'pro', 'college')[1]!;
const MODES: [string, Scenario, number][] = [
  ['free slot', { ...slot, ai5v5: true }, 3],
  ['free point', { ...makeScenario('point', 'college'), ai5v5: true }, 4],
  ['free breakaway', { ...makeScenario('breakaway', 'college'), possession: 'breakaway' }, 5],
  ['free one-timer', { ...makeScenario('oneTimer', 'college'), ai5v5: true }, 6],
  ['5v4', { ...slot, ai5v5: true, possession: 'powerPlay5v4' }, 7],
  ['6v5', { ...slot, ai5v5: true, possession: 'emptyNet6v5' }, 8],
  ...(['repeat', 'warmup', 'daily', 'reading', 'angle', 'tracking', 'pick'] as const).map(drill),
  // A save while a skater stops hard: the freeze on a save must not hold the poses back and then let them jump.
  ['warm-up save', { ...makeScenario('slot', 'youth'), shotType: 'wrist', target: { y: -0.44525832272951277, z: 1.2690810897497646 }, traffic: 'none', ai5v5: true }, 9],
  ['full game', { ...game.scenario, goalieHeightFt }, game.seed],
  ['friend challenge', { ...friend.scenario, goalieHeightFt }, friend.seed],
  ['daily shootout', attemptScenario(turn, day, goalieHeightFt), turnSeed(day, turn.k)],
  ['scenario creator and embeds', { ...slot, play: PLAY_PRESETS.crossIce }, 9],
];

describe('the same movement gives the same pose', () => {
  it.each(MODES)('%s: at every frame rate and play speed', (_, scenario, seed) => {
    const run = (fps: number, scale: number) => {
      const at = new Map<number, number[][]>();
      session.startShot(scenario, seed);
      for (let i = 0; i < 20_000 && session.sim!.phase !== 'done'; i++) { frame(fps, scale); at.set(session.sim!.tick, everyone()); }
      return at;
    };
    const ref = run(240, 1);
    for (const [fps, scale] of [[30, 1], [60, 1], [120, 1], [60, 0.5], [60, 0.25]] as const) {
      let same = 0, worst = 0;
      for (const [tick, poses] of run(fps, scale)) {
        const r = ref.get(tick);
        if (!r) continue;
        same++;
        poses.forEach((p, i) => { worst = Math.max(worst, far(p, r[i]!)); });
      }
      expect(same).toBeGreaterThan(50);
      expect(worst, `${fps} fps at ${scale}x`).toBeLessThan(1e-9);
    }
  });

  it('overtime skates like the shot modes: the snapshots alone decide the pose', () => {
    seedOf(21);
    ot.startOvertime('broadcast');
    vi.restoreAllMocks();
    session.setStart(0); // no count-in
    const own = Array.from({ length: 6 }, (_, i) => createGait(i + 1));
    let worst = 0, strides = 0;
    for (let n = 0; n < 20 * 240; n++) {
      session.advance(DT + 1e-12, 1); // one tick a frame
      const { prev: a, cur: b } = session;
      for (let i = 0; i < 6; i++) {
        const o = S_SKATERS + i * SKATER_FIELDS, c = own[i]!, was = c.g[5];
        if (n === 0) resetGait(c, i + 1);
        stepGait(c, a[o]!, a[o + 1]!, b[o]!, b[o + 1]!, b[o + 2]!, b[o + 3]!, b, S_GAIT + (i + 1) * GAIT_FIELDS, b[S_PUCK]!, b[S_PUCK + 1]!);
        if (n > 480) worst = Math.max(worst, far(nums(c.pose), nums(sk.skating[i + 1]!.gait.pose)));
        if (c.g[5] !== was) strides++;
      }
    }
    expect(worst).toBeLessThan(1e-6); // the two began a tick apart
    expect(strides / (6 * 20 * 240)).toBeGreaterThan(0.4); // their legs once never moved at all
    ot.stopOvertime();
  });
});

describe('no pose jumps', () => {
  /** The biggest step between two drawn frames, as a share of its limit. */
  const play = (frames: number, before: number[][], fps = 60) => {
    let worst = 0;
    for (let i = 0; i < frames; i++) {
      frame(fps);
      const now = drawn();
      now.forEach((p, k) => { if (k === 0 || sk.skating[k]!.on) worst = Math.max(worst, step(p, before[k]!)); });
      before = now;
    }
    return worst;
  };

  it.each(MODES)('%s: from the first frame to the last, then in the replay', (_, scenario, seed) => {
    session.startShot(scenario, seed);
    expect(play(1500, drawn())).toBeLessThanOrEqual(1);
    expect(session.sim!.phase).toBe('done');
    expect(session.startReplay()).toBe(true);
    expect(play(900, drawn())).toBeLessThanOrEqual(1);
  });

  it('a replay has the poses the live shot had, also when restarted', () => {
    const [, scenario, seed] = MODES[0]!;
    const live = new Map<number, number[][]>();
    session.startShot(scenario, seed);
    for (let i = 0; i < 9000 && session.sim!.phase !== 'done'; i++) { frame(240); live.set(session.sim!.tick, everyone()); }
    for (const restart of [false, true]) {
      expect(session.startReplay(restart)).toBe(true);
      expect(session.sim!.tick).toBeGreaterThan(0);
      for (let i = 0; i < 300; i++) {
        everyone().forEach((p, k) => { expect(far(p, live.get(session.sim!.tick)![k]!)).toBeLessThan(1e-9); });
        frame(240);
      }
    }
  });

  it('a pause holds everyone, the far goalie too, and play goes on from there', () => {
    const [, scenario, seed] = MODES[4]!;
    session.startShot(scenario, seed);
    for (let i = 0; i < 90; i++) frame(60);
    const before = drawn(), goalie = { ...sk.farGoalie };
    session.paused = true;
    for (let i = 0; i < 60; i++) frame(60);
    expect(drawn()).toEqual(before);
    expect(sk.farGoalie).toEqual(goalie);
    session.paused = false;
    expect(play(1, before)).toBeLessThanOrEqual(1);
  });

  it('a new shot starts everyone from a ready stance', () => {
    session.startShot(MODES[5]![1], 8);
    for (let i = 0; i < 100; i++) frame(60);
    session.startShot(MODES[5]![1], 9);
    for (const p of sk.skating) { expect(p.gait.pose.ly).toBe(0); expect(p.gait.pose.ry).toBe(0); } // both skates down
    expect(play(120, drawn())).toBeLessThanOrEqual(1);
  });
});

describe('the skates carry the body', () => {
  const K = DEFAULT_CONFIG.skating;
  /** One skater after another wanted velocity and gaze, drawn on the real figure. `each` gets both blades: place, direction, on the ice. */
  type Blade = { x: number; y: number; z: number; dx: number; dy: number };
  const run = (seconds: number, start: [number, number], want: (t: number) => [number, number, number, number], each: (b: Blade[], t: number, v: number, c: ReturnType<typeof createGait>) => void) => {
    const rig = makeRig('#8f2430', new THREE.MeshStandardMaterial(), 'skater'), s = newSkate(1, 1, 0), c = createGait(1), g = new Float64Array(GAIT_FIELDS);
    const v = new THREE.Vector3(), q = new THREE.Quaternion();
    setMoving(s, ...start);
    let x = 0, y = 0;
    for (let t = 0; t < seconds; t += DT) {
      const [dx, dy, fx, fy] = want(t);
      stepSkate(s, dx, dy, 27, fx, fy, false, K);
      const x0 = x, y0 = y;
      x += s.mx * DT; y += s.my * DT;
      writeGait(s, g, 0);
      stepGait(c, x0, y0, x, y, s.fc, s.fs, g, 0, x + 50 * fx, y + 50 * fy);
      rig.root.position.set(x, 0, -y); rig.root.rotation.y = Math.atan2(s.fs, s.fc);
      applyPose(rig, c.pose);
      each([rig.legL, rig.legR].map((l) => {
        l.blade.getWorldPosition(v);
        const b = { x: v.x, y: -v.z, z: v.y, dx: 0, dy: 0 };
        v.set(1, 0, 0).applyQuaternion(l.blade.getWorldQuaternion(q));
        const n = Math.hypot(v.x, v.z); b.dx = v.x / n; b.dy = -v.z / n;
        return b;
      }), t, Math.hypot(s.vx, s.vy), c);
    }
  };

  it('a skate on the ice runs along its blade: forward, backward, in turns and sidesteps', () => {
    const moves: Record<string, [[number, number], (t: number) => [number, number, number, number]]> = {
      sprint: [[0, 0], () => [27, 0, 1, 0]], cruise: [[16, 0], () => [16, 0, 1, 0]], slow: [[6, 0], () => [6, 0, 1, 0]],
      backward: [[-14, 0], () => [-16, 0, 1, 0]],
      circle: [[18, 0], (t) => [18 * Math.cos(t), 18 * Math.sin(t), Math.cos(t + 0.4), Math.sin(t + 0.4)]],
      'looking aside': [[14, 0], () => [14, 0, 0.5, 0.85]],
    };
    for (const [name, [start, want]] of Object.entries(moves)) {
      let was: Blade[] | null = null, slip = 0, ft = 0;
      run(4, start, want, (b, _, v) => {
        if (was) b.forEach((n, k) => { const o = was![k]!; if (n.z < 0.02 && o.z < 0.02) slip += Math.abs((n.y - o.y) * n.dx - (n.x - o.x) * n.dy); });
        ft += v * DT; was = b;
      });
      expect(slip / ft, name).toBeLessThan(0.1);
    }
  });

  it('a hard stop turns both skates across the path and throws snow', () => {
    let most = 0, across = 0, back = 1;
    run(1.6, [24, 0], (t) => (t < 0.3 ? [24, 0, 1, 0] : [0, 0, 1, 0]), (b, t, v, c) => {
      most = Math.max(most, c.spray);
      if (t > 0.6 && t < 0.8) across = Math.max(across, Math.abs(b[0]!.dy), Math.abs(b[1]!.dy));
      if (t > 1.5) back = v;
    });
    expect(across).toBeGreaterThan(0.85);
    expect(most).toBeGreaterThan(0.7);
    expect(back).toBeLessThan(1);
  });

  it('the body leans into a turn before the path bends, and the skates stay outside it', () => {
    let leanAt = 9, bendAt = 9, out = 0;
    run(2, [20, 0], (t) => (t < 0.5 ? [20, 0, 1, 0] : [0, 20, 0, 1]), (_b, t, _v, c) => {
      if (t > 0.5 && c.pose.chestRoll < -0.1 && leanAt === 9) leanAt = t;
      if (t > 0.5 && c.g[11]! > 2.5 && bendAt === 9) bendAt = t;
      if (t > 0.9 && t < 1) out = Math.min(c.pose.lz, c.pose.rz) + Math.max(c.pose.lz, c.pose.rz);
    });
    expect(leanAt).toBeLessThan(bendAt);
    expect(out).toBeGreaterThan(0.6); // turning left, both to the right of the body
  });

  it('standing still, the skates stay put', () => {
    let worst = 0, last: Blade[] | null = null;
    run(5, [15, 0], (t) => [t < 1 ? 15 : 0, 0, 1, 0], (b, t) => {
      if (t > 3.5 && last) b.forEach((n, k) => { worst = Math.max(worst, Math.hypot(n.x - last![k]!.x, n.y - last![k]!.y)); });
      last = b;
    });
    expect(worst * 4).toBeLessThan(0.005); // per 60 fps frame
  });
});
