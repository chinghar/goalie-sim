import { describe, expect, it } from 'vitest';
import { validatePlay } from '../../src/sim/play';
import { missTarget } from '../../src/shootout/daily';
import { realXg, shotScenario, shotSeed } from '../../src/realgames/scenario';
import { TAGS, type GameFile, type IndexGame, type RealShot, type Segment } from '../../src/realgames/types';
import { KEY, type InputFrame, type InputState } from '../../src/sim/input';
import { recordInput } from '../../src/sim/replay';
import { createSim, getResult, step } from '../../src/sim/sim';
import { DEFAULT_CONFIG } from '../../src/sim/config';
import {
  gauntlet, objectiveMet, objectivesFor, realScore, runScore, toOutcome, turns, verifySegment, type Outcome,
} from '../../src/realgames/segment';
import { scorebugText, turnClock } from '../../src/realgames/scorebug';
import { clockLeft, collection, dateText, difficultyOf, filterSegments, inGameOrder, latestTitle, periodLabel, segStory } from '../../src/realgames/browse';

const shot = (o: Partial<RealShot> = {}) => ({
  x: 80, y: 5, type: 'wrist' as const, rawType: null, result: 'save' as const, missReason: null, tag: 'rush' as const, ...o,
});
const SPOTS: [number, number][] = [[80, 3], [40, -4], [78, 30], [10, 20], [-40, -10]];

describe('real shot scenario', () => {
  it('every tag gives a valid play, even from the far end', () => {
    for (const tag of TAGS) for (const [x, y] of SPOTS) for (const rawType of [null, 'wrap-around']) {
      const sc = shotScenario(shot({ tag, x, y, rawType }), 'L', `k#${tag}#${x}`, 6);
      const v = validatePlay(JSON.parse(JSON.stringify(sc.play)));
      expect(typeof v).not.toBe('string'); // validatePlay returns the Play, or an error string
      expect(v).toMatchObject({ carrier: 'S' });
      expect(sc.play!.events.filter((e) => e.kind === 'shot')).toHaveLength(1);
    }
  });

  it('only the odd shot types deke, not a plain backhand', () => {
    const dekes = (o: Partial<RealShot>) => shotScenario(shot(o), 'L', 'a', 6).play!.events.filter((e) => e.kind === 'deke').length;
    expect(dekes({ type: 'backhand', rawType: null })).toBe(0);
    expect(dekes({ type: 'backhand', rawType: 'wrap-around' })).toBe(1);
  });

  it('release spot stays real', () => {
    for (const tag of TAGS) for (const [x, y] of [[80, 3], [40, -4], [78, 22]] as const) {
      const sim = createSim(shotScenario(shot({ tag, x, y }), 'R', 'a', 6), 7);
      expect(Math.abs(sim.shot.release.x - x)).toBeLessThan(2);
      expect(Math.abs(sim.shot.release.y - y)).toBeLessThan(2);
    }
  });

  it('far-end shots are clamped to a long point shot', () => {
    const sim = createSim(shotScenario(shot({ x: -40, y: -60 }), 'L', 'a', 6), 7);
    expect(sim.shot.release.x).toBeGreaterThan(27);
    expect(Math.abs(sim.shot.release.y)).toBeLessThan(40);
  });

  it('real misses aim at the real miss point; goals and saves are not forced', () => {
    expect(shotScenario(shot({ result: 'miss', missReason: 'wide-left', y: 5 }), 'L', 'a', 6).target).toEqual(missTarget('wide-left', 1));
    expect(shotScenario(shot({ result: 'miss', missReason: 'wide-left', y: -5 }), 'L', 'a', 6).target).toEqual(missTarget('wide-left', -1));
    expect(shotScenario(shot({ result: 'goal' }), 'L', 'a', 6).target).toBeNull();
    expect(shotScenario(shot({ result: 'save' }), 'L', 'a', 6).target).toBeNull();
  });

  it('point shots get seeded traffic', () => {
    const n = (x: number) => Array.from({ length: 200 }, (_, i) => shotScenario(shot({ x }), 'L', `s${i}`, 6).traffic);
    const pt = n(40).filter((t) => t !== 'none').length;
    expect(pt).toBeGreaterThan(60);
    expect(pt).toBeLessThan(140);
    expect(n(80).every((t) => t === 'none')).toBe(true);
  });

  it('realXg falls with distance and rises for rebounds', () => {
    expect(realXg(shot({ x: 84 }))).toBeGreaterThan(realXg(shot({ x: 50 })));
    expect(realXg(shot({ tag: 'rebound' }))).toBeGreaterThan(realXg(shot({ tag: 'cycle' })));
  });

  it('same seedKey, same scenario', () => {
    expect(shotScenario(shot(), 'L', 'q', 6)).toEqual(shotScenario(shot(), 'L', 'q', 6));
    expect(shotSeed('g#1', 2)).toBe(shotSeed('g#1', 2));
    expect(shotSeed('g#1', 2)).not.toBe(shotSeed('g#1', 3));
  });
});

// Synthetic game: one goalie, 6 real shots over 1000 s; shot 2 is a goal, shot 3 a miss.
const rs = (i: number, result: RealShot['result']): RealShot => ({
  ...shot({ result, x: 70 + i, y: i - 3 }), t: 100 + i * 100, period: 1, shooter: 7, rawType: null, missReason: null,
  strength: '5v5', situation: 'EV', score: { us: 0, them: 0 }, clip: null,
});
const RESULTS6: RealShot['result'][] = ['save', 'save', 'goal', 'miss', 'save', 'save'];
const G: GameFile = {
  id: 1, season: '20232024', date: '2024-01-15', playoff: false, seriesGame: null, otLength: 300,
  home: { abbrev: 'AAA', name: 'A' }, away: { abbrev: 'BBB', name: 'B' },
  goalies: [{ goalie: { id: 9, name: 'G', number: 1, hand: 'L' }, team: 'home', shots: RESULTS6.map((r, i) => rs(i, r)), events: [] }],
  players: { '7': { id: 7, name: 'S', number: 7, hand: 'R' } },
  segments: [], skipped: [],
};
const SEG: Segment = { id: '1-0', goalieId: 9, start: 100, end: 1100, first: 0, last: 5 };

describe('segment rules', () => {
  it('replay mode keeps every real shot whatever the player does', () => {
    const r = turns(G, SEG, 'replay', ['goal', 'goal', 'goal', 'goal', 'goal', 'goal']);
    expect(r.list.map((t) => t.shot.result)).toEqual(RESULTS6);
    expect(r.done).toBe(true);
    expect(turns(G, SEG, 'replay', []).list).toHaveLength(1);
    expect(r.list[2]).toMatchObject({ k: 2, seedKey: '1-0#2', accuracy: 'Reconstructed' });
  });

  it('live mode matches replay until the first different goal/no-goal', () => {
    // Real miss followed by the player's save is not a difference.
    const mine: Outcome[] = ['save', 'save', 'goal', 'save', 'save', 'miss'];
    expect(turns(G, SEG, 'live', mine).list.map((t) => t.shot.result)).toEqual(RESULTS6);
  });

  it('live mode: a goal the real goalie did not allow ends the segment', () => {
    const r = turns(G, SEG, 'live', ['save', 'goal']);
    expect(r.list).toHaveLength(2);
    expect(r.done).toBe(true);
  });

  it('live mode: a save on a real goal fills the rest with Simulated shots up to seg.end', () => {
    const mine: Outcome[] = ['save', 'save', 'save'];
    const a = turns(G, SEG, 'live', mine), b = turns(G, SEG, 'live', mine);
    expect(a).toEqual(b);
    expect(a.list[3]!.accuracy).toBe('Simulated');
    const mean = 3600 / 6;
    expect(a.list[3]!.t).toBeGreaterThanOrEqual(300 + DEFAULT_CONFIG.realGames.liveMinGapS);
    expect(a.list[3]!.t).toBeLessThanOrEqual(300 + 2 * mean);
    const all = turns(G, SEG, 'live', Array(40).fill('save') as Outcome[]);
    expect(all.done).toBe(true);
    for (const t of all.list.slice(3)) { expect(t.t).toBeLessThanOrEqual(SEG.end); expect(t.accuracy).toBe('Simulated'); }
    all.list.slice(3).forEach((t, i) => expect(t.t).toBeGreaterThan(all.list[2 + i]!.t));
    // A goal on a generated shot ends the list.
    expect(turns(G, SEG, 'live', ['save', 'save', 'save', 'goal']).list).toHaveLength(4);
    expect(turns(G, SEG, 'live', ['save', 'save', 'save', 'goal']).done).toBe(true);
  });

  it('live mode: a realistic short segment (one shot, 15 s) sometimes gets Simulated turns, deterministically', () => {
    // 20 shots over a 60-minute game (mean gap 180 s); the segment is the one real goal, 15 s long.
    const shots = Array.from({ length: 20 }, (_, i) => ({ ...rs(i, i === 5 ? 'goal' : 'save'), t: 100 + i * 150 }));
    const sims = (n: number) => {
      const game: GameFile = { ...G, id: n, goalies: [{ ...G.goalies[0]!, shots }] };
      const seg: Segment = { id: `${n}-0`, goalieId: 9, start: shots[5]!.t - 15, end: shots[5]!.t, first: 5, last: 5 };
      const r = turns(game, seg, 'live', ['save']);
      expect(turns(game, seg, 'live', ['save'])).toEqual(r);
      expect(r.list.every((t) => t.t <= seg.start + 60 || t.accuracy === 'Reconstructed')).toBe(true);
      return r.list.filter((t) => t.accuracy === 'Simulated').length;
    };
    const counts = Array.from({ length: 60 }, (_, i) => sims(i + 1));
    expect(counts.some((c) => c > 0)).toBe(true);
    expect(counts.some((c) => c === 0)).toBe(true);
  });

  it('objectives', () => {
    expect(objectiveMet('survive', ['save', 'miss'], 1)).toBe(true);
    expect(objectiveMet('survive', ['goal'], 1)).toBe(false);
    expect(objectiveMet('maxOne', ['goal', 'save'], 1)).toBe(true);
    expect(objectiveMet('maxOne', ['goal', 'goal'], 1)).toBe(false);
    expect(objectiveMet('beatReal', ['goal'], 1)).toBe(false);
    expect(objectiveMet('beatReal', ['save'], 1)).toBe(true);
  });

  it('runScore subtracts goalPenalty per goal', () => {
    const list = turns(G, SEG, 'replay', Array(6).fill('save') as Outcome[]).list;
    const x = list.map((t) => realXg(t.shot));
    const pen = DEFAULT_CONFIG.realGames.goalPenalty;
    expect(runScore(list, ['save', 'goal'])).toBeCloseTo(x[0]! - pen);
    expect(runScore(list, ['save', 'save'])).toBeCloseTo(x[0]! + x[1]!);
    expect(realScore(list)).toBeCloseTo(x.reduce((a, b) => a + b, 0) - x[2]! - pen);
  });

  // Play a segment to its end with a scripted goalie; returns outcomes and logs. With `avoidGoals`, each turn tries
  // several butterfly timings and keeps the first that does not concede (so live mode reaches the generated shots).
  const playOut = (mode: 'replay' | 'live', avoidGoals = false, game = G) => {
    const mine: Outcome[] = [], logs: InputFrame[][] = [];
    for (;;) {
      const { list, done } = turns(game, SEG, mode, mine);
      if (done) return { mine, logs };
      const turn = list[mine.length]!, i = mine.length;
      let out: Outcome = 'goal', log: InputFrame[] = [];
      for (const lead of avoidGoals ? [60, 20, 100, 160, 200, 0, 240] : [60]) {
        const sim = createSim(shotScenario(turn.shot, 'R', turn.seedKey, 6), shotSeed(SEG.id, turn.k));
        log = [];
        while (sim.phase !== 'done' && sim.tick < 240 * 15) {
          const press = avoidGoals || i % 2 === 0;
          const inp: InputState = { keys: press && sim.tick > sim.shot.releaseTick - lead ? KEY.BUTTERFLY : 0, aimLat: 0, aimH: 0 };
          recordInput(log, sim.tick, inp);
          step(sim, inp);
        }
        out = toOutcome(getResult(sim)!.outcome);
        if (out !== 'goal') break;
      }
      mine.push(out);
      logs.push(log);
    }
  };

  it('verifySegment re-runs logs to the same outcomes, and only for exactly complete logs', () => {
    const { mine, logs } = playOut('replay');
    expect(mine).toHaveLength(6);
    expect(new Set(mine).size).toBeGreaterThan(1); // not all identical, so this is a real re-run
    expect(verifySegment(G, SEG, 'replay', logs, 6)).toEqual(mine);
    expect(verifySegment(G, SEG, 'replay', logs.slice(0, 5), 6)).toBeNull();
    expect(verifySegment(G, SEG, 'replay', [...logs, logs[0]!], 6)).toBeNull();
  });

  it('verifySegment in live mode follows the generated shots', () => {
    // The real game's first shot is a goal; saving it makes the rest generated.
    const G2: GameFile = { ...G, goalies: [{ ...G.goalies[0]!, shots: ['goal', ...RESULTS6.slice(1)].map((r, i) => rs(i, r as RealShot['result'])) }] };
    const { mine, logs } = playOut('live', true, G2);
    expect(mine.length).toBeGreaterThan(1);
    expect(turns(G2, SEG, 'live', mine).list.some((t) => t.accuracy === 'Simulated')).toBe(true);
    expect(verifySegment(G2, SEG, 'live', logs, 6)).toEqual(mine);
  });

  it('gauntlet holds every shot of one goalie in order', () => {
    const g = gauntlet(G, 9);
    expect(g.id).toBe('1-9-all');
    expect(turns(G, g, 'replay', []).list).toHaveLength(1);
    expect(turns(G, g, 'replay', Array(6).fill('save') as Outcome[]).list.map((t) => t.shot.t)).toEqual([100, 200, 300, 400, 500, 600]);
  });
});

const sum = (id: string, over: Partial<IndexGame['segments'][0]> = {}) => ({
  id, goalieId: 9, start: 0, period: 1, situation: 'EV' as const, goals: 0, otWinner: false,
  shots: [[80, 2, 0, 0, 1], [60, 5, 1, 1, 0]] as IndexGame['segments'][0]['shots'], ...over,
});
const ig = (id: number, drama: number, segments: IndexGame['segments'], o: Partial<IndexGame> = {}): IndexGame => ({
  id, season: '20232024', date: '2024-01-15', playoff: false, game7: false, ot: false, drama,
  home: { abbrev: 'AAA', name: 'A' }, away: { abbrev: 'BBB', name: 'B' }, goalies: [], segments, ...o,
});
const IDX = [
  ig(1, 1, [sum('a'), sum('b', { situation: 'PK', otWinner: true, period: 4, shots: [[40, 15, 1, 1, 1]] })]),
  ig(2, 5, [sum('c', { shots: [[85, 0, 0, 3, 1]] })], { game7: true, season: '20222023', home: { abbrev: 'CCC', name: 'C' } }),
];

describe('browse', () => {
  it('filters and sorts by game drama', () => {
    const all = { team: null, season: null, goalieId: null, situation: null, difficulty: null };
    expect(filterSegments(IDX, all).map((h) => h.seg.id)).toEqual(['c', 'a', 'b']); // drama first, then xg
    expect(filterSegments(IDX, { ...all, team: 'CCC' }).map((h) => h.seg.id)).toEqual(['c']);
    expect(filterSegments(IDX, { ...all, season: '20232024' })).toHaveLength(2);
    expect(filterSegments(IDX, { ...all, situation: 'OT' }).map((h) => h.seg.id)).toEqual(['b']);
    expect(filterSegments(IDX, { ...all, situation: 'PK' }).map((h) => h.seg.id)).toEqual(['b']);
    const d = filterSegments(IDX, all).map((h) => difficultyOf(h.seg, IDX));
    expect(new Set(d)).toEqual(new Set(['easy', 'medium', 'hard']));
  });

  it('famousSaves are saves; no collection is goals-only', () => {
    expect(collection(IDX, 'otWinners').map((h) => h.seg.id)).toEqual(['b']);
    expect(collection(IDX, 'game7s').map((h) => h.seg.id)).toEqual(['c']);
    expect(collection(IDX, 'penaltyKills').map((h) => h.seg.id)).toEqual(['b']);
    const fs = collection(IDX, 'famousSaves');
    expect(fs.length).toBeGreaterThan(0);
    for (const h of fs) expect(h.seg.shots.some((s) => s[4] === 1)).toBe(true);
    const goalOnly = ig(3, 1, [sum('g', { shots: [[80, 0, 0, 0, 0]], goals: 1 })]);
    expect(collection([goalOnly], 'famousSaves')).toHaveLength(0);
    expect(collection(Array.from({ length: 60 }, (_, i) => ig(i, 1, [sum(`s${i}`)])), 'famousSaves')).toHaveLength(50);
  });

  it('inGameOrder keeps games together and plays each from its start', () => {
    const idx = [ig(1, 1, [sum('a2', { start: 90 }), sum('a1', { start: 5 })]), ig(2, 5, [sum('b2', { start: 70 }), sum('b1', { start: 10 })]), ig(3, 5, [sum('c1', { start: 20 })])];
    const hits = filterSegments(idx, { team: null, season: null, goalieId: null, situation: null, difficulty: null });
    const before = hits.map((h) => h.seg.id);
    expect(inGameOrder(hits).map((h) => h.seg.id)).toEqual(['b1', 'b2', 'c1', 'a1', 'a2']);
    expect(hits.map((h) => h.seg.id)).toEqual(before);
  });

  it('segStory names the best chance and what the real goalie allowed', () => {
    const g = ig(1, 1, [], { goalies: [{ id: 9, name: 'Pat Doe', team: 'home', shots: 5 }] });
    // The far slap shot comes first; the close rebound is the better chance.
    expect(segStory(g, sum('a', { shots: [[40, 15, 2, 1, 1], [81, 6, 0, 3, 0]], goals: 1 }))).toBe('Toughest: 10 ft wrist shot off a rebound · Pat Doe allowed 1 goal');
    expect(segStory(g, sum('b', { shots: [[79, 0, 3, 0, 1]] }))).toBe('10 ft backhand off the rush · Pat Doe allowed no goals');
    expect(segStory(g, sum('c', { shots: [[79, 0, 1, 2, 0], [79, 0, 1, 2, 0]], goals: 2 }))).toBe('Toughest: 10 ft snap shot off a faceoff · Pat Doe allowed 2 goals');
  });

  it('latestTitle', () => {
    const now = Date.parse('2026-12-17T10:00Z');
    expect(latestTitle('2026-12-16', now)).toBe('Last night in the NHL');
    expect(latestTitle('2026-12-15', now)).toBe('Latest games: Dec 15');
    expect(latestTitle('2024-06-24', now)).toBe('Latest games: Jun 24, 2024');
    expect(dateText('2024-04-05')).toBe('Apr 5, 2024');
  });

  it('objectivesFor offers only objectives that can be met and missed', () => {
    expect(objectivesFor(1, 0)).toEqual(['survive']);
    expect(objectivesFor(1, 1)).toEqual(['survive', 'beatReal']);
    expect(objectivesFor(4, 0)).toEqual(['survive', 'maxOne']);
    expect(objectivesFor(30, 2)).toEqual(['survive', 'maxOne', 'beatReal']);
    for (const shots of [1, 2]) for (const real of [0, 1]) for (const o of objectivesFor(shots, real)) {
      expect(objectiveMet(o, Array<Outcome>(shots).fill('save'), real)).toBe(true);
      expect(objectiveMet(o, Array<Outcome>(shots).fill('goal'), real)).toBe(false);
    }
  });

  it('periodLabel/clockLeft in regular and playoff OT', () => {
    expect(periodLabel(4, false)).toBe('OT');
    expect(periodLabel(5, true)).toBe('2OT');
    expect(periodLabel(2, false)).toBe('2nd');
    expect(clockLeft(3600 + 100, 4, 300)).toBe('03:20');
    expect(clockLeft(3600 + 100, 4, 1200)).toBe('18:20');
    expect(clockLeft(1300, 2, 300)).toBe('18:20');
  });
});

describe('scorebug', () => {
  // Real shots carry different scores, periods and strengths, so a copied one would show.
  const shots = RESULTS6.map((r, i) => ({ ...rs(i, r), score: { us: 1, them: i }, strength: i === 0 ? '4v5' : '6v5', period: i < 3 ? 1 : 2 }));
  const GS: GameFile = { ...G, goalies: [{ ...G.goalies[0]!, shots }] };
  it('real turn: real score, home goalie is "us"', () => {
    expect(scorebugText(GS, SEG, 'live', 1, ['save'])).toBe('BBB 1 – 1 AAA · 1st 16:40 · 6v5 · Reconstructed · Shot 2/6');
  });
  it('live after divergence: score and strength carry from the last real turn, clock from the turn itself', () => {
    // Save on the real goal (turn 2): turn 3 is Simulated at t = 300 + 600 = 900 s (1st period t < 1200).
    const mine: Outcome[] = ['save', 'save', 'save'];
    const sim = turns(GS, SEG, 'live', mine).list[3]!;
    expect(sim.accuracy).toBe('Simulated');
    // Real them before turn 2 is 2; the player saved it, so turn 3 stays at 2 (not the copied shot's score).
    // The period comes from the turn's own time, not from the shot it copies.
    expect(turnClock(GS, { ...sim, t: 3700, shot: { ...sim.shot, period: 1 } })).toBe('OT 03:20');
    expect(scorebugText(GS, SEG, 'live', 3, mine)).toBe(`BBB 2 – 1 AAA · 1st ${clockLeft(sim.t, 1, 300)} · 6v5 · Simulated · Shot 4/6`);
  });
  it('gauntlet shows running save percentage, not other segments', () => {
    const GA = gauntlet(GS, 9);
    expect(scorebugText(GS, GA, 'replay', 0, [])).toMatch(/ · Sv% —$/);
    expect(scorebugText(GS, GA, 'replay', 3, ['save', 'save', 'goal'])).toMatch(/ · Sv% \.667$/);
    expect(scorebugText(GS, GA, 'replay', 4, ['save', 'save', 'goal', 'miss'])).toMatch(/ · Sv% \.667$/);
    expect(scorebugText(GS, SEG, 'replay', 3, ['save', 'save', 'goal'])).not.toContain('Sv%');
  });
  it('simulated turn in a later period uses its own period', () => {
    const mine: Outcome[] = ['save', 'save', 'save'];
    const G2: GameFile = { ...GS, goalies: [{ ...GS.goalies[0]!, shots: shots.map((s) => ({ ...s, t: s.t + 1000 })) }] };
    const S2: Segment = { ...SEG, start: 1100, end: 3000, first: 0, last: 5 };
    const sim = turns(G2, S2, 'live', mine).list[3]!;
    expect(sim.t).toBeGreaterThanOrEqual(1200);
    expect(scorebugText(G2, S2, 'live', 3, mine)).toContain(`2nd ${clockLeft(sim.t, 2, 300)}`);
  });
});
