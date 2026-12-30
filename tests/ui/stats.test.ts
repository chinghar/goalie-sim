import { describe, expect, it } from 'vitest';
import { analyzeShot, type Analysis } from '../../src/sim/analysis';
import { runReplay } from '../../src/sim/replay';
import { distanceBand, goalReasons, groupBy, levelOffer, makeRecord, sessions, sideOf, summarize, toCSV, zoneOf, type ShotRecord } from '../../src/ui/stats';
import { positionText, shotLine, whyText } from '../../src/ui/Feedback';
import { describeSpot } from '../../src/ui/NetDiagram';
import { scenario } from '../sim/helpers';

function rec(over: Partial<ShotRecord>): ShotRecord {
  const sc = scenario();
  const { sim, result } = runReplay({ version: 1, seed: 1, scenario: sc, inputs: [] });
  const base = makeRecord({ t: 1000, session: 'a', mode: 'free', seed: 1, scenario: sc, result: result!, analysis: analyzeShot(sim)!, lagMs: 0, timeScale: 1 });
  return { ...base, ...over };
}

describe('stats', () => {
  it('zones split the opening into a 3x3 grid; off-net is null', () => {
    expect(zoneOf(-2, 0.5)).toBe(0); // low glove side
    expect(zoneOf(0, 2)).toBe(4); // middle center
    expect(zoneOf(2, 3.5)).toBe(8); // high blocker side
    expect(zoneOf(3.5, 1)).toBeNull();
    expect(zoneOf(0, 4.2)).toBeNull();
    expect(zoneOf(null, 1)).toBeNull();
    expect(sideOf(-1.5)).toBe('glove');
    expect(sideOf(0.2)).toBe('center');
    expect(distanceBand(10)).toBe('close');
    expect(distanceBand(25)).toBe('mid');
    expect(distanceBand(45)).toBe('far');
  });

  it('the glove side follows the catching hand kept with each shot; older records count as left', () => {
    expect([sideOf(-1.5, 'R'), sideOf(1.5, 'R'), sideOf(0.2, 'R')]).toEqual(['blocker', 'glove', 'center']);
    expect([zoneOf(2, 0.5, 'R'), zoneOf(-2, 3.5, 'R'), zoneOf(0, 2, 'R')]).toEqual([0, 8, 4]);
    const old = rec({ netY: -2, netZ: 3 }), sc = { ...scenario(), goalieCatches: 'R' as const };
    expect(old.scenario.goalieCatches).toBeUndefined();
    const sides = groupBy([old, rec({ netY: 2, netZ: 3, scenario: sc }), rec({ netY: -2, netZ: 3, scenario: sc })], (r) => sideOf(r.netY, r.scenario.goalieCatches));
    expect([sides.get('glove')!.shots, sides.get('blocker')!.shots]).toEqual([2, 1]);
    expect([describeSpot(2, 3, 'L'), describeSpot(2, 3, 'R'), describeSpot(-3.5, 1, 'R')]).toEqual(['high, blocker side', 'high, glove side', 'wide, blocker side']);
  });

  it('offers another difficulty once per 10 shots on net, from free play at this difficulty only', () => {
    const shots = (saves: number, n = 10, over: Partial<ShotRecord> = {}) => Array.from({ length: n }, (_, i) => rec({ mode: 'free', difficulty: 'junior', outcome: i < saves ? 'save' : 'goal', ...over }));
    const to = (rs: ShotRecord[]) => levelOffer(rs)?.to ?? null;
    expect(levelOffer(shots(3))).toEqual({ from: 'junior', to: 'youth', saves: 3, harder: false });
    expect(levelOffer(shots(9))).toEqual({ from: 'junior', to: 'college', saves: 9, harder: true });
    expect(to(shots(4))).toBeNull();
    expect(to(shots(8))).toBeNull();
    expect(to(shots(0, 9))).toBeNull(); // not a full set yet
    expect(to(shots(0, 11))).toBeNull(); // asked already
    expect(to([...shots(10), ...shots(2)])).toBe('youth'); // the latest set counts
    expect(to([...shots(0), rec({ mode: 'free', difficulty: 'junior', outcome: 'miss' })])).toBeNull(); // not again on a miss
    expect(to([...shots(0, 5, { difficulty: 'college' }), ...shots(0, 5)])).toBeNull(); // the level changed on the way
    expect(to(shots(0, 10, { mode: 'daily' }))).toBeNull();
    expect(to(shots(0, 10, { difficulty: 'youth' }))).toBeNull(); // nothing easier
    expect(to(shots(10, 10, { difficulty: 'pro' }))).toBeNull(); // nothing harder
  });

  it('goal reasons: most common first, latest only, records from before the exact reasons left out', () => {
    const rs = [
      rec({ outcome: 'goal', reason: 'read', reasonV: undefined }), rec({ outcome: 'goal', reason: 'shot' }), rec({ outcome: 'goal', reason: 'late' }),
      rec({ outcome: 'goal', reason: 'position' }), rec({ outcome: 'save', reason: null }), rec({ outcome: 'goal', reason: 'position' }),
    ];
    expect(goalReasons(rs)).toEqual([['position', 2], ['shot', 1], ['late', 1]]);
    expect(goalReasons(rs, 2)).toEqual([['position', 2]]);
  });

  it('a goal is explained in one line that names the bigger position error', () => {
    const at = (reason: Analysis['reason'], angleErr = 0, depthErr = 0) => ({ reason, positioning: { x: 0, y: 0, angleErr, depthErr } }) as Analysis;
    const r = { reactionTicks: null };
    expect(whyText(at(null), r)).toBeNull();
    expect(whyText(at('position', 2.1, 1), r)).toBe('Out of position: 2.1 ft too far to your right.');
    expect(whyText(at('position', -0.8, 0), r)).toBe('Out of position: 0.8 ft too far to your left.');
    expect(whyText(at('position', 0.3, -2.5), r)).toBe('Out of position: 2.5 ft too deep in the net.');
    const pos = (angleErr: number, depthErr: number) => positionText({ ...at(null, angleErr, depthErr), anticipation: 61.7 });
    expect(pos(0.2, -1)).toBe('Position 62/100: close to the right angle and depth.');
    expect(pos(-1.3, 0)).toBe('Position 62/100: 1.3 ft too far to your left.');
    expect(pos(1, 2)).toBe('Position 62/100: 1.0 ft too far to your right, 2.0 ft too far out.');
    expect(whyText(at('late'), r)).toBe('You made no move after the shot.');
    expect(whyText(at('late'), { reactionTicks: 90 })).toBe('Your first move came too late.');
  });

  it('save % counts shots on net only; GSAx is expected goals minus goals', () => {
    const rs = [
      rec({ outcome: 'save', xg: 0.2 }), rec({ outcome: 'save', xg: 0.1 }), rec({ outcome: 'goal', xg: 0.3 }),
      rec({ outcome: 'miss', xg: 0.05 }), rec({ outcome: 'post', xg: 0.15 }),
    ];
    const s = summarize(rs);
    expect(s.shots).toBe(5);
    expect(s.onNet).toBe(3);
    expect(s.svPct).toBeCloseTo(2 / 3, 9);
    expect(s.gsax).toBeCloseTo(0.8 - 1, 9);
  });

  it('reaction averages use full-speed shots only', () => {
    const s = summarize([rec({ reactionMs: 200, timeScale: 1 }), rec({ reactionMs: 600, timeScale: 0.5 }), rec({ reactionMs: null })]);
    expect(s.reactionMs).toBe(200);
  });

  it('groups and sessions', () => {
    const rs = [rec({ shotType: 'slap', session: 'x', t: 5 }), rec({ shotType: 'wrist', session: 'y', t: 1 }), rec({ shotType: 'slap', session: 'x', t: 7 })];
    expect(groupBy(rs, (r) => r.shotType).get('slap')!.shots).toBe(2);
    const ss = sessions(rs);
    expect(ss.map((s) => s.id)).toEqual(['y', 'x']);
    expect(ss[1].start).toBe(5);
  });

  it('CSV has a header and one line per shot, with quoting', () => {
    const csv = toCSV([rec({ mode: 'a,b' }), rec({})]);
    const lines = csv.trim().split('\n');
    expect(lines).toHaveLength(3);
    expect(lines[0].startsWith('t,session,mode')).toBe(true);
    expect(lines[1]).toContain('"a,b"');
  });
});

describe('the shot in words', () => {
  const shot = { shotType: 'backhand', oneTimer: false, distanceFt: 27, angleDeg: 26, shotStyle: 'highSlot', scenario: 'wraparound' } as const;
  it('says what was shot, not what was planned', () => {
    expect(shotLine(shot)).toBe('Backhand from the slot');
    expect(shotLine({ ...shot, distanceFt: 5, angleDeg: 70, shotStyle: 'wraparound' })).toBe('Wraparound');
    expect(shotLine({ ...shot, scenario: 'reboundScramble', shotType: 'wrist', distanceFt: 41 })).toBe('Wrist shot from the point');
    expect(shotLine({ ...shot, scenario: 'reboundScramble', shotType: 'snap', distanceFt: 13 })).toBe('Snap shot from the slot, in a scramble');
    expect(shotLine({ ...shot, scenario: 'crossCrease', shotType: 'slap', distanceFt: 38 })).toBe('Slap shot from the point');
    expect(shotLine({ ...shot, scenario: 'crossCrease', oneTimer: true, distanceFt: 38 })).toBe('One-timer from the point, off a cross-ice pass');
  });
  it('names each place and rush', () => {
    const at = (distanceFt: number, angleDeg: number) => shotLine({ ...shot, scenario: null, distanceFt, angleDeg });
    expect(at(8, 20)).toBe('Backhand from in tight');
    expect(at(8, 60)).toBe('Backhand from a sharp angle');
    expect(at(30, 48)).toBe('Backhand from the circle');
    expect(at(32, 10)).toBe('Backhand from the high slot');
    expect(shotLine({ ...shot, scenario: 'twoOnOne' })).toBe('Backhand from the slot, on a 2-on-1');
    expect(shotLine({ ...shot, scenario: 'breakaway' })).toBe('Backhand on a breakaway');
    expect(shotLine({ ...shot, scenario: 'powerPlay5v4' })).toBe('Backhand from the slot, on the power play');
  });
});
