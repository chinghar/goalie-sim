import { describe, expect, test } from 'vitest';
import { createOvertimeSim, stepOvertime } from '../../src/ot/sim';
import { AIM_UNITS_PER_FT, BLOCKER, DEFAULT_CONFIG, GLOVE, PART_COUNT, type Catches, type PresetId } from '../../src/sim/config';
import { createGoalie, updateGoalie, type GoalieShotContext, type GoalieState } from '../../src/sim/goalie';
import { KEY, type InputState } from '../../src/sim/input';
import { PLAY_PRESETS } from '../../src/sim/plays';
import { makeScenario, type Scenario } from '../../src/sim/scenario';
import { createSim, getResult, step, type Sim } from '../../src/sim/sim';

const idle: InputState = { keys: 0, aimLat: 0, aimH: 0 };
const run = (sim: Sim, input: (s: Sim) => InputState = () => idle) => {
  for (let i = 0; i < 20000 && sim.phase !== 'done'; i++) step(sim, input(sim));
  return getResult(sim)!;
};
/** Body part i on one goalie is part SWAP[i] on the mirror image: the pads change places. */
const SWAP = [1, 0, 2, 3, 4, 5, 6, 7];

function expectMirrored(l: GoalieState, r: GoalieState): void {
  expect([r.x, r.y, r.alpha]).toEqual([l.x, -l.y, -l.alpha].map((v) => expect.closeTo(v, 9)));
  for (let i = 0; i < PART_COUNT; i++) {
    const a = i * 6, b = SWAP[i]! * 6;
    const part = [l.local[a]!, -l.local[a + 1]!, l.local[a + 2]!, l.local[a + 3]!, l.local[a + 4]!, l.local[a + 5]!];
    expect(Array.from(r.local.slice(b, b + 6)), `part ${i}`).toEqual(part.map((v) => expect.closeTo(v, 9)));
  }
}

describe('a goalie who catches right', () => {
  test('left is the default: a scenario without a hand plays the same as one set to left', () => {
    const shots: Scenario[] = [...(['slot', 'point', 'breakaway', 'oneTimer'] satisfies PresetId[]).map((p) => makeScenario(p, 'pro')), ...Object.values(PLAY_PRESETS).map((play) => ({ ...makeScenario('slot', 'college'), play }))];
    for (const sc of shots) {
      const keys = (s: Sim) => ({ keys: s.phase === 'flight' ? KEY.BUTTERFLY | KEY.COVER : KEY.LEFT, aimLat: 0, aimH: 0 });
      const a = createSim(sc, 77), b = createSim({ ...sc, goalieCatches: 'L' }, 77);
      expect(run(a, keys)).toEqual(run(b, keys));
      expect([...a.goalie.local]).toEqual([...b.goalie.local]);
    }
  });

  test('is the exact mirror image in every stance, moving, aiming and reacting', () => {
    const l = createGoalie(DEFAULT_CONFIG, 6.2), r = createGoalie(DEFAULT_CONFIG, 6.2, 'R');
    expectMirrored(l, r);
    expect(l.local[GLOVE * 6 + 1]).toBeLessThan(0);
    expect(r.local[GLOVE * 6 + 1]).toBeGreaterThan(0);
    // [keys, keys mirrored, aim across in ft, aim up in ft, a shot's place across or null]
    const moves: [number, number, number, number, number | null][] = [
      [0, 0, 0, 0, null], [KEY.STAND, KEY.STAND, 0, 0, null], [KEY.BUTTERFLY, KEY.BUTTERFLY, 0, 0, null], [0, 0, 0, 0, null],
      [KEY.POST_L, KEY.POST_R, 0, 0, null], [KEY.POST_R, KEY.POST_L, 0, 0, null], [KEY.LEFT, KEY.RIGHT, 0, 0, null], [KEY.RIGHT | KEY.TPUSH, KEY.LEFT | KEY.TPUSH, 0, 0, null],
      [0, 0, -2, 4, null], [0, 0, 2, 1, null], [KEY.BUTTERFLY, KEY.BUTTERFLY, -2.5, 2, null], [0, 0, 0, 0, null],
      [KEY.COVER, KEY.COVER, 0, 0, -1.8], [0, 0, 0, 0, null], [KEY.COVER, KEY.COVER, 0, 0, 1.6], [0, 0, 0, 0, null], [KEY.COVER, KEY.COVER, 0, 0, null], [KEY.POKE, KEY.POKE, 0, 0, null],
    ];
    let t = 0;
    for (const [k, km, lat, h, shot] of moves) {
      const ctx = (side: number): GoalieShotContext | null => (shot === null ? null : { inFlightShot: true, canRead: true, predLat: shot * side, predZ: 3 });
      for (let i = 0; i < 240; i++, t++) {
        updateGoalie(l, { keys: k, aimLat: lat * AIM_UNITS_PER_FT, aimH: h * AIM_UNITS_PER_FT }, true, 60, 9, DEFAULT_CONFIG, [], t, ctx(1));
        updateGoalie(r, { keys: km, aimLat: -lat * AIM_UNITS_PER_FT, aimH: h * AIM_UNITS_PER_FT }, true, 60, -9, DEFAULT_CONFIG, [], t, ctx(-1));
        if (i % 40 === 0) expectMirrored(l, r);
      }
      expectMirrored(l, r);
    }
  });

  // The same straight, unscreened shot at one spot, with the hand held there.
  const shotAt = (goalieCatches: Catches, y: number) => createSim({ ...makeScenario('slot', 'youth'), goalieCatches, shotType: 'wrist', handedness: 'L', traffic: 'none', puckMotion: 'clean', speedMph: 45, release: { x: 60, y: 0 }, target: { y, z: 3 } }, 3);
  const reach = (y: number) => (s: Sim): InputState => {
    const p = s.puck, dt = Math.max(0, (s.goalie.x - p.x) / Math.max(1, p.vx)), flying = s.phase === 'flight' && p.vx > 0;
    return { keys: 0, aimLat: Math.round((flying ? p.y + p.vy * dt - s.goalie.y : y * 0.8) * AIM_UNITS_PER_FT), aimH: Math.round((flying ? p.z + p.vz * dt - 16.1 * dt * dt : 3) * AIM_UNITS_PER_FT) };
  };

  test('the glove catches on the right, and the blocker stops shots on the left', () => {
    for (const [hand, side] of [['L', -1], ['R', 1]] as const) {
      const glove = shotAt(hand, 2 * side), g = run(glove, reach(2 * side));
      expect([hand, g.outcome, g.contactPart, glove.caught, g.catches]).toEqual([hand, 'save', 'glove', true, hand]);
      expect(run(shotAt(hand, -2 * side), reach(-2 * side)).contactPart, hand).toBe('blocker');
    }
  });

  test('the blocker sends rebounds to its own side', () => {
    const across = (hand: Catches, y: number) => {
      const s = shotAt(hand, y);
      for (let i = 0; i < 20000 && s.contactPart < 0; i++) { step(s, reach(y)(s)); }
      expect(s.contactPart).toBe(BLOCKER);
      return s.puck.vy;
    };
    const l = across('L', 1.9), r = across('R', -1.9);
    expect(l).toBeGreaterThan(5);
    expect(r).toBeLessThan(-5);
  });

  test('a glove-high shooter aims at the glove, and every other shot is the same for both hands', () => {
    const play = PLAY_PRESETS[Object.keys(PLAY_PRESETS)[0] as keyof typeof PLAY_PRESETS];
    const aim = (tendency: typeof play.shooter.tendency, goalieCatches: Catches, seed: number) => createSim({ ...makeScenario('slot', 'pro'), goalieCatches, play: { ...play, shooter: { skill: 5, tendency } } }, seed).shot.target;
    let glove = 0;
    for (let seed = 1; seed <= 20; seed++) {
      if (aim('gloveHigh', 'L', seed)!.y < 0 && aim('gloveHigh', 'R', seed)!.y > 0) glove++;
      for (const t of ['mixed', 'low', 'fiveHole', 'farSide'] as const) expect(aim(t, 'R', seed)).toEqual(aim(t, 'L', seed));
    }
    expect(glove).toBeGreaterThan(17);
  });

  test('overtime gives only your goalie the hand, and left plays as before', () => {
    const play = (catches?: Catches) => { const s = createOvertimeSim(11, 'college', DEFAULT_CONFIG, catches); for (let i = 0; i < 240 * 20 && !s.winner; i++) stepOvertime(s); return s; };
    const none = play(), left = play('L'), right = play('R');
    expect(none.puck).toEqual(left.puck);
    expect(none.stats).toEqual(left.stats);
    expect(right.homeGoalie.stickSide).toBe(-1);
    expect(right.homeGoalie.local[GLOVE * 6 + 1]).toBeGreaterThan(0);
  });
});
