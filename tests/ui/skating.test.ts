import { beforeAll, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { planChallenge } from '../../src/challenge/challenge';
import { planGame } from '../../src/fullgame/plan';
import { LOOK } from '../../src/render/look';
import { applyPose, HIP_Y, makeRig, poseBoxes } from '../../src/render/rig';
import { newPose, type Pose } from '../../src/render/skate';
import { createSkateController, evaluateStatePose, resetSkateController, stepSkateController, type SkateState } from '../../src/render/skateController';
import { attemptScenario, dailyFor, standing, turnSeed, type Schedule, type Shootout } from '../../src/shootout/daily';
import schedule from '../../src/shootout/data/schedule.json';
import shootouts from '../../src/shootout/data/shootouts.json';
import { DEFAULT_CONFIG, DT } from '../../src/sim/config';
import { PLAY_PRESETS } from '../../src/sim/plays';
import { makeScenario, type Scenario } from '../../src/sim/scenario';
import { S_SKATERS, SKATER_FIELDS } from '../../src/sim/snapshot';
import { planShot, type ModeId } from '../../src/ui/drills';

// Skating is the same everywhere: driven through the game's own loops (session and overtime), never a copy of them.
// Limits: poses at the same sim tick agree to 1e-9 rad. No leg joint turns faster than 14 rad/s (0.23 rad in a 60 fps frame);
// the chest may add a shot's or a pass's swing to that (6 rad/s). A goal stops play mid-frame, which can add one tick.
const FRAME = 1 / 60 + DT + 1e-6, LEGS = LOOK.skate.jointRate * FRAME;
type Session = typeof import('../../src/ui/session')['session'];
type Skating = typeof import('../../src/render/skating');
let session: Session, sk: Skating, ot: typeof import('../../src/ui/overtime'), fb: typeof import('../../src/render/feedbackState')['feedbackState'];

const nums = (p: Pose): number[] => [p.shift, p.lean, p.roll, p.twist, p.pelvisDip ?? 0, p.lowerYaw ?? 0, ...Object.values(p.legL), ...Object.values(p.legR)];
const far = (a: number[], b: number[]) => a.reduce((m, x, i) => Math.max(m, Math.abs(x - b[i]!)), 0);
const everyone = () => sk.skating.map((p) => nums(p.ctrl.pose));
const drawn = () => sk.skating.map((p) => nums(p.drawn));
const seedOf = (seed: number | null) => vi.spyOn(crypto, 'getRandomValues').mockImplementation((a) => { (a as Uint32Array).fill(seed ?? 1); return a; });
/** The biggest move between two poses, as a share of its limit. */
const step = (a: number[], b: number[]) => Math.max(far(a.slice(6), b.slice(6)) / LEGS, far(a.slice(0, 6), b.slice(0, 6)) / (LEGS + LOOK.skate.swingRate * FRAME));
/** One drawn frame. The brief freeze on a save is timed by the real clock, which these runs outpace. */
const frame = (fps: number, scale = 1) => { fb.hitStopUntil = 0; session.advance(1 / fps, scale); };

beforeAll(async () => {
  vi.resetModules();
  const mem = new Map<string, string>();
  const localStorage = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => { mem.set(k, v); }, removeItem: (k: string) => { mem.delete(k); } };
  Object.defineProperty(globalThis, 'window', { configurable: true, value: { localStorage, matchMedia: () => ({ matches: false }) } });
  const none = () => {};
  vi.doMock('../../src/audio/sfx', () => ({ playEvent: none, setVolume: none, startGoalHorn: none, stopGoalHorn: none, unlockAudio: none }));
  vi.doMock('../../src/audio/crowd', () => ({ crowdFrame: none, crowdReact: none, playOrganCharge: none }));
  ({ session } = await import('../../src/ui/session'));
  ({ feedbackState: fb } = await import('../../src/render/feedbackState'));
  sk = await import('../../src/render/skating');
  ot = await import('../../src/ui/overtime');
});

const goalieHeightFt = DEFAULT_CONFIG.goalie.heightFt;
const slot = makeScenario('slot', 'college');
const drill = (m: ModeId): [string, Scenario, number] => { const s = planShot(m, slot, 1, Date.UTC(2026, 11, 20))!; return [`drill ${m}`, s.scenario, s.seed ?? 9]; };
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

  it('overtime skates like the shot modes: the path alone decides the pose', () => {
    seedOf(21);
    ot.startOvertime('broadcast');
    vi.restoreAllMocks();
    session.setStart(0); // no count-in
    const own = Array.from({ length: 6 }, (_, i) => createSkateController(i + 1));
    own.forEach(resetSkateController);
    let worst = 0, strides = 0;
    const phase = own.map((c) => c.phase);
    for (let n = 0; n < 20 * 240; n++) {
      session.advance(DT + 1e-12, 1); // one tick a frame
      const { prev: a, cur: b } = session;
      for (let i = 0; i < 6; i++) {
        const o = S_SKATERS + i * SKATER_FIELDS;
        stepSkateController(own[i]!, a[o]!, a[o + 1]!, a[o + 2]!, a[o + 3]!, b[o]!, b[o + 1]!, b[o + 2]!, b[o + 3]!);
        worst = Math.max(worst, far(nums(own[i]!.pose), nums(sk.skating[i + 1]!.ctrl.pose)));
        if (sk.skating[i + 1]!.ctrl.phase !== phase[i]) strides++;
        phase[i] = sk.skating[i + 1]!.ctrl.phase;
      }
    }
    expect(worst).toBeLessThan(1e-9);
    expect(strides / (6 * 20 * 240)).toBeGreaterThan(0.4); // their legs once never moved at all
    ot.stopOvertime();
  });

  it('box players on Low put their feet where the jointed players do', () => {
    const rig = makeRig('#8f2430', new THREE.MeshStandardMaterial(), 'skater');
    const [l, r, upper] = [new THREE.Mesh(), new THREE.Mesh(), new THREE.Group()];
    const a = new THREE.Vector3(), b = new THREE.Vector3(), pose = newPose();
    for (const [state, speed, travel] of [['stride', 14, 0], ['fast', 24, 0], ['backward', 10, Math.PI], ['shuffle', 6, 1.4], ['glide', 9, 0], ['idle', 0, 0]] as [SkateState, number, number][]) {
      for (let k = 0; k < 12; k++) {
        evaluateStatePose(state, (k / 12) * Math.PI * 2, { speed, travel, turn: 0 }, pose);
        applyPose(rig, pose);
        poseBoxes(l, r, upper, pose);
        for (const [leg, box] of [[rig.legL, l], [rig.legR, r]] as const) {
          leg.blade.getWorldPosition(a);
          box.updateMatrixWorld(true);
          b.set(0, -HIP_Y / 2, 0).applyMatrix4(box.matrixWorld);
          expect(Math.hypot(a.x - b.x, a.z - b.z), `${state} ${k}`).toBeLessThan(0.45);
        }
      }
    }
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
    for (const p of sk.skating) { expect(p.ctrl.state).toBe('idle'); expect(p.ctrl.motion.speed).toBe(0); }
    expect(play(120, drawn())).toBeLessThanOrEqual(1);
  });
});

describe('legs match the ice covered', () => {
  const skate = (speed: (t: number) => number, seconds: number, each: (c: ReturnType<typeof createSkateController>, t: number) => void) => {
    const c = createSkateController(1);
    resetSkateController(c);
    let x = 0;
    for (let t = 0; t < seconds; t += DT) { const x0 = x; x += speed(t) * DT; stepSkateController(c, x0, 0, 1, 0, x, 0, 1, 0); each(c, t); }
  };
  it('holding full speed after easing off takes strides, not one endless glide', () => {
    let was = 0, moving = 0, n = 0;
    skate((t) => (t < 1.5 ? 24 : Math.max(20, 24 - (t - 1.5) * 3)), 5, (c, t) => { if (t > 3.5) { n++; if (c.phase !== was) moving++; } was = c.phase; });
    expect(moving / n).toBeGreaterThan(0.95);
  });
  it('the skate on the ice runs along its blade: under 0.25 ft sideways per ft, at any speed and any angle the hips can turn to', () => {
    const rig = makeRig('#8f2430', new THREE.MeshStandardMaterial(), 'skater');
    const now = [new THREE.Vector3(), new THREE.Vector3()], was = [new THREE.Vector3(), new THREE.Vector3()];
    const q = new THREE.Quaternion(), blade = new THREE.Vector3();
    for (const travel of [0, 0.5, -0.8, Math.PI]) for (const speed of [3, 6, 10, 16, 22]) {
      const c = createSkateController(1), fc = Math.cos(travel), fs = -Math.sin(travel);
      resetSkateController(c);
      let x = 0, slip = 0, ft = 0;
      for (let t = 0; t < 5; t += DT) {
        const x0 = x;
        x += speed * Math.min(1, t) * DT;
        stepSkateController(c, x0, 0, fc, fs, x, 0, fc, fs);
        rig.root.position.set(x, 0, 0);
        rig.root.rotation.y = -travel;
        applyPose(rig, c.pose);
        const legs = [rig.legL, rig.legR];
        legs.forEach((l, k) => l.blade.getWorldPosition(now[k]!));
        const k = now[0]!.y <= now[1]!.y ? 0 : 1;
        if (t > 2) {
          blade.set(1, 0, 0).applyQuaternion(legs[k]!.blade.getWorldQuaternion(q));
          slip += Math.abs((now[k]!.z - was[k]!.z) * blade.x - (now[k]!.x - was[k]!.x) * blade.z) / Math.hypot(blade.x, blade.z);
          ft += x - x0;
        }
        was[0]!.copy(now[0]!); was[1]!.copy(now[1]!);
      }
      expect(slip / ft, `${speed} ft/s, ${travel} rad`).toBeLessThan(0.25);
    }
  });
  it('standing still, the feet stay put', () => {
    let worst = 0, last: number[] | null = null;
    skate((t) => (t < 1 ? 15 : 0), 4, (c, t) => { const now = nums(c.pose).slice(6); if (t > 2 && last) worst = Math.max(worst, far(now, last)); last = now; });
    expect(worst * 4).toBeLessThan(0.005); // per 60 fps frame: breathing only
  });
});
