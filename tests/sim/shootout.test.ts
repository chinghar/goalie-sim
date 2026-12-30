import { describe, expect, it } from 'vitest';
import { KEY, type InputFrame, type InputState } from '../../src/sim/input';
import { validatePlay } from '../../src/sim/play';
import { recordInput } from '../../src/sim/replay';
import { createSim, getResult, step } from '../../src/sim/sim';
import {
  attemptScenario, compareWithReal, dailyFor, guessOptions, msToReset, scout, shareText, standing, toOutcome, turnAt, turnSeed,
  verifyShootout, type Attempt, type Outcome, type Shootout,
} from '../../src/shootout/daily';

const player = (id: number, name: string) => ({ id, name, number: id % 99, hand: (id % 2 ? 'L' : 'R') as 'L' | 'R' });
function attempt(team: 'home' | 'away', id: number, result: Attempt['result'], raw = 'wrist'): Attempt {
  return {
    team, shooter: player(id, `Shooter ${id}`), goalie: player(900, 'Real Goalie'), shotType: raw === 'backhand' ? 'backhand' : 'wrist',
    rawShotType: raw, x: 78, y: id % 2 ? 4 : -4, result, missReason: result === 'miss' ? 'wide-left' : null,
  };
}
function game(id: number, attempts: Attempt[], home = 'AAA', away = 'BBB'): Shootout {
  return { id, season: '20232024', date: '2024-01-15', home: { abbrev: home, name: `Home ${home}` }, away: { abbrev: away, name: `Away ${away}` }, attempts };
}
// Away shoots first. Real: A1 goal, H1 save, A2 save, H2 goal, A3 failed, H3 save (1-1), then sudden death A4 goal, H4 save.
const S = game(1, [
  attempt('away', 11, 'goal'), attempt('home', 21, 'save'), attempt('away', 12, 'save', 'backhand'), attempt('home', 22, 'goal'),
  attempt('away', 13, 'failed'), attempt('home', 23, 'save'), attempt('away', 14, 'goal'), attempt('home', 24, 'save'),
]);
const DAY = '2026-12-20';

describe('daily shootout', () => {
  it('picks the scheduled game, numbers days from the first, and falls back stably', () => {
    const all = [S, game(2, S.attempts, 'CCC', 'DDD')];
    const sched = { days: { '2026-12-17': { id: 2, theme: null }, '2026-12-20': { id: 1, theme: 'Backhand Wednesday' } } };
    expect(dailyFor('2026-12-20', all, sched)).toMatchObject({ number: 4, theme: 'Backhand Wednesday' });
    expect(dailyFor('2026-12-20', all, sched).shootout.id).toBe(1);
    expect(dailyFor('2027-03-01', all, sched).shootout.id).toBe(dailyFor('2027-03-01', all, sched).shootout.id);
    expect(msToReset(Date.parse('2026-12-17T23:00:00Z'))).toBe(3600000);
  });

  it('alternates turns in the real order and skips failed attempts', () => {
    expect([0, 1, 2, 3].map((k) => turnAt(S, k).team)).toEqual(['away', 'home', 'away', 'home']);
    expect(turnAt(S, 4).faces).toBe(false);
    expect(turnAt(S, 2).attempt.shooter.id).toBe(12);
    // Beyond the data, shooters repeat in order and are marked extra.
    expect(turnAt(S, 8)).toMatchObject({ extra: true, round: 4 });
    expect(turnAt(S, 8).attempt.shooter.id).toBe(11);
  });

  it('scores three rounds then sudden death, ending early when one side cannot catch up', () => {
    // All saves: the home team's round-2 goal wins it 1-0 once the away team is out of shots.
    expect(standing(S, DAY, ['save', 'save'])).toMatchObject({ done: true, winner: 'home', home: 1, away: 0 });
    expect(standing(S, DAY, ['goal']).next?.k).toBe(2);
    // Two goals allowed: 2-1 and the home team's last real shot is a save.
    expect(standing(S, DAY, ['goal', 'goal'])).toMatchObject({ done: true, winner: 'away', away: 2, home: 1 });
    // 1-1 after three rounds: sudden death.
    const sd = standing(S, DAY, ['goal', 'save']);
    expect(sd.done).toBe(false);
    expect(sd.next?.round).toBe(3);
    expect(standing(S, DAY, ['goal', 'save', 'goal'])).toMatchObject({ done: true, winner: 'away' });
    expect(standing(S, DAY, ['goal', 'save', 'save', 'save']).results.length).toBeGreaterThan(8);
  });

  it('builds valid attempt plays from the real spot and shot type', () => {
    for (let k = 0; k < 8; k++) {
      const t = turnAt(S, k);
      const sc = attemptScenario(t, DAY, 6);
      expect(typeof validatePlay(JSON.parse(JSON.stringify(sc.play)))).toBe('object');
      expect(sc.shotType).toBe(t.attempt.shotType);
      const sim = createSim(sc, turnSeed(DAY, k));
      expect(Math.abs(sim.shot.release.x - t.attempt.x)).toBeLessThan(4);
      expect(Math.abs(sim.shot.release.y - t.attempt.y)).toBeLessThan(4);
    }
    expect(turnSeed(DAY, 0)).not.toBe(turnSeed(DAY, 2));
  });

  it('re-runs the input logs to the same score (what a server would check)', () => {
    const logs: InputFrame[][] = [];
    const mine: Outcome[] = [];
    for (let i = 0; i < 6; i++) {
      const st = standing(S, DAY, mine);
      if (!st.next) break;
      const sim = createSim(attemptScenario(st.next, DAY, 6), turnSeed(DAY, st.next.k));
      const log: InputFrame[] = [];
      while (sim.phase !== 'done' && sim.tick < 240 * 15) {
        const inp: InputState = { keys: i % 2 === 0 && sim.tick > sim.shot.releaseTick - 60 ? KEY.BUTTERFLY : 0, aimLat: 0, aimH: 0 };
        recordInput(log, sim.tick, inp);
        step(sim, inp);
      }
      mine.push(toOutcome(getResult(sim)!.outcome));
      logs.push(log);
    }
    expect(mine.length).toBeGreaterThan(0);
    expect(verifyShootout(S, DAY, logs, 6)?.results).toEqual(standing(S, DAY, mine).results);
    // A forged result does not survive the check.
    const forged = mine.map((r) => (r === 'goal' ? 'save' : 'goal') as Outcome);
    expect(verifyShootout(S, DAY, logs, 6)?.results).not.toEqual(standing(S, DAY, forged).results);
  });

  it('re-runs each attempt with the hand it was played with, and older logs as left', () => {
    const hands = ['R', 'L', 'R', 'R', 'L', 'R'] as const, logs: InputFrame[][] = [], mine: Outcome[] = [];
    const play = (hand: 'L' | 'R', t: NonNullable<ReturnType<typeof standing>['next']>, log: InputFrame[]) => {
      const sim = createSim(attemptScenario(t, DAY, 6, hand), turnSeed(DAY, t.k));
      while (sim.phase !== 'done' && sim.tick < 240 * 15) {
        const inp: InputState = { keys: sim.tick > sim.shot.releaseTick + 20 ? KEY.COVER : 0, aimLat: 0, aimH: 0 };
        recordInput(log, sim.tick, inp);
        step(sim, inp);
      }
      return sim;
    };
    for (const hand of hands) {
      const st = standing(S, DAY, mine);
      if (!st.next) break;
      const log: InputFrame[] = [];
      const sim = play(hand, st.next, log);
      expect(sim.goalie.catches).toBe(hand);
      mine.push(toOutcome(getResult(sim)!.outcome));
      logs.push(log);
    }
    expect(verifyShootout(S, DAY, logs, 6, hands)?.results).toEqual(standing(S, DAY, mine).results);
    expect(attemptScenario(turnAt(S, 0), DAY, 6).goalieCatches).toBe('L');
  });

  it('share text has no teams, players or dates', () => {
    const text = shareText(4, standing(S, DAY, ['goal', 'save', 'save', 'save']), S, 3);
    expect(text).toContain('#4');
    expect(text).toContain('🚨');
    for (const banned of ['AAA', 'BBB', 'Home', 'Away', 'Shooter', 'Real Goalie', '2024']) expect(text).not.toContain(banned);
  });

  it('compares with the real goalie, scouts without spoilers, and offers four guesses', () => {
    expect(compareWithReal(S, ['save', 'save'])).toEqual({ shots: 2, mineGoals: 0, realGoals: 1 });
    const other = game(2, [attempt('away', 11, 'goal', 'backhand'), attempt('home', 22, 'save')], 'AAA', 'CCC');
    const all = [S, other, game(3, S.attempts, 'BBB', 'EEE'), game(4, S.attempts, 'FFF', 'AAA'), game(5, S.attempts, 'GGG', 'HHH')];
    expect(scout(S.attempts[0]!.shooter, all, S.id)).toMatchObject({ attempts: 4, goals: 4, favorite: 'wrist', dekes: 1 });
    expect(scout(S.attempts[0]!.shooter, [S], S.id).attempts).toBe(0);
    const g = guessOptions(S, all, DAY);
    expect(g).toHaveLength(4);
    expect(new Set(g.map((x) => x.id)).size).toBe(4);
    expect(g.map((x) => x.id)).toContain(S.id);
  });
});
