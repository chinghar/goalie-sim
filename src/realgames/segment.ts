// Segment rules: which shots the player faces, objectives and scoring. No browser APIs.
import { DEFAULT_CONFIG } from '../sim/config';
import type { InputFrame } from '../sim/input';
import { clamp } from '../sim/math';
import { runReplay } from '../sim/replay';
import { createRng, pick, range } from '../sim/rng';
import { hash, toOutcome as shootoutOutcome } from '../shootout/daily';
import { realXg, shotScenario, shotSeed } from './scenario';
import type { Accuracy, GameFile, GoalieGame, RealShot, Segment } from './types';

const REGULATION_S = 3600;
export type Mode = 'replay' | 'live';
export type Objective = 'survive' | 'maxOne' | 'beatReal';
export type Outcome = 'goal' | 'save' | 'miss';
export interface Turn { k: number; t: number; shot: RealShot; accuracy: Accuracy; seedKey: string }

/** A sim outcome as a segment outcome (post/crossbar count as misses). */
export const toOutcome = (o: string): Outcome => shootoutOutcome(o) as Outcome;

const goalieOf = (game: GameFile, goalieId: number): GoalieGame => {
  const g = game.goalies.find((x) => x.goalie.id === goalieId);
  if (!g) throw new Error(`no goalie ${goalieId} in game ${game.id}`);
  return g;
};

/** The segment as played so far: the turns given the player's outcomes. `done` when no turn is left. */
export function turns(game: GameFile, seg: Segment, mode: Mode, mine: readonly Outcome[]): { list: Turn[]; done: boolean } {
  const gg = goalieOf(game, seg.goalieId);
  const real = gg.shots.slice(seg.first, seg.last + 1);
  const R = DEFAULT_CONFIG.realGames;
  const otPeriods = game.goalies.reduce((m, g) => g.shots.reduce((n, s) => Math.max(n, s.period - 3), m), 0);
  const interval = (REGULATION_S + otPeriods * game.otLength) / gg.shots.length;
  const list: Turn[] = [];
  let liveEnd = seg.end; // live mode: set at the split to the window end
  let split = -1; // index of the first shot that differs from the real game (live mode)
  for (let k = 0; ; k++) {
    let turn: Turn;
    if (split < 0 && k < real.length) {
      turn = { k, t: real[k]!.t, shot: real[k]!, accuracy: 'Reconstructed', seedKey: `${seg.id}#${k}` };
    } else if (split >= 0) {
      const seedKey = `${seg.id}#${k}`;
      // Gap from the previous turn: uniform in [0, 2 x the goalie's real mean gap], from this turn's own seed.
      const gap = Math.max(R.liveMinGapS, range(createRng(hash(`${seedKey}#gap`)), 0, 2 * interval));
      const t = list[k - 1]!.t + gap;
      if (t > liveEnd) return { list, done: true };
      const rng = createRng(hash(seedKey));
      const base = pick(rng, gg.shots);
      const shot: RealShot = {
        ...base, t, tag: 'cycle', result: 'save', // result is a placeholder, never a target
        x: clamp(base.x + range(rng, -R.liveJitterFt, R.liveJitterFt), R.liveMinX, R.liveMaxX),
        y: clamp(base.y + range(rng, -R.liveJitterFt, R.liveJitterFt), -R.liveMaxY, R.liveMaxY),
      };
      turn = { k, t, shot, accuracy: 'Simulated', seedKey };
    } else return { list, done: true };
    list.push(turn);
    if (k >= mine.length) return { list, done: false };
    if (mode === 'replay') continue;
    const goal = mine[k] === 'goal';
    if (split >= 0) { if (goal) return { list, done: true }; continue; }
    if (goal !== (turn.shot.result === 'goal')) {
      if (goal) return { list, done: true };
      split = k;
      const t = turn.t;
      const periodEnd = t < REGULATION_S ? (Math.floor(t / 1200) + 1) * 1200 : REGULATION_S + (Math.floor((t - REGULATION_S) / game.otLength) + 1) * game.otLength;
      liveEnd = Math.min(periodEnd, Math.max(seg.end, seg.start + R.liveWindowS));
    }
  }
}

/** The objectives that can be both met and missed: one shot cannot beat "at most one", and nobody allows fewer than no goals. */
export function objectivesFor(shots: number, realGoals: number): Objective[] {
  return ['survive', ...(shots > 1 ? ['maxOne' as const] : []), ...(realGoals > 0 ? ['beatReal' as const] : [])];
}

export function objectiveMet(obj: Objective, mine: readonly Outcome[], realGoals: number): boolean {
  const goals = mine.filter((o) => o === 'goal').length;
  return obj === 'survive' ? goals === 0 : obj === 'maxOne' ? goals <= 1 : goals < realGoals;
}

const total = (list: readonly Turn[], isGoal: (i: number) => boolean): number => {
  let s = 0;
  list.forEach((t, i) => { s += isGoal(i) ? -DEFAULT_CONFIG.realGames.goalPenalty : realXg(t.shot); });
  return s;
};
/** Σ realXg of non-goals − goalPenalty × goals. */
export const runScore = (list: readonly Turn[], mine: readonly Outcome[]): number => total(list.slice(0, mine.length), (i) => mine[i] === 'goal');
export const realScore = (list: readonly Turn[]): number => total(list, (i) => list[i]!.shot.result === 'goal');

/** Re-run every turn from its input log (in order). Null if a log does not re-run to a result. */
export function verifySegment(game: GameFile, seg: Segment, mode: Mode, logs: readonly (readonly InputFrame[])[], heightFt: number): Outcome[] | null {
  const mine: Outcome[] = [];
  for (const log of logs) {
    const { list, done } = turns(game, seg, mode, mine);
    if (done) return null; // surplus log
    const turn = list[mine.length]!;
    const hand = game.players[turn.shot.shooter]?.hand ?? null;
    const { result } = runReplay({
      version: 1, seed: shotSeed(seg.id, turn.k), scenario: shotScenario(turn.shot, hand, turn.seedKey, heightFt), inputs: [...log],
    });
    if (!result) return null;
    mine.push(toOutcome(result.outcome));
  }
  // Only logs that exactly complete the segment count: no missing turns, no surplus logs.
  return turns(game, seg, mode, mine).done && mine.length === logs.length ? mine : null;
}

/** Every shot one goalie faced, in order (replay only). */
export const gauntlet = (game: GameFile, goalieId: number): Segment => {
  const gg = goalieOf(game, goalieId);
  const last = gg.shots.length - 1;
  return { id: `${game.id}-${goalieId}-all`, goalieId, start: gg.shots[0]?.t ?? 0, end: gg.shots[last]?.t ?? 0, first: 0, last };
};
