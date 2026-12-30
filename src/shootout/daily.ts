// Daily Shootout rules and data, with no browser APIs (a server can run the same checks).
// The player is the home goalie and faces the away team's real shooters; the home team's attempts keep their real results.
import { NET, type Catches, type ShotType } from '../sim/config';
import type { InputFrame } from '../sim/input';
import type { Play, PlayEvent } from '../sim/play';
import { runReplay } from '../sim/replay';
import { makeScenario, type Scenario } from '../sim/scenario';

export interface ShootoutPlayer { id: number; name: string; number: number | null; hand: 'L' | 'R' | null }
export type RealResult = 'goal' | 'save' | 'miss' | 'failed';
export interface Attempt {
  team: 'home' | 'away';
  shooter: ShootoutPlayer;
  goalie: ShootoutPlayer | null;
  shotType: ShotType | null;
  rawShotType: string | null;
  /** Where the shot was taken, feet, rotated onto the net at x = +89. */
  x: number;
  y: number;
  result: RealResult;
  missReason: string | null;
}
export interface Shootout {
  id: number;
  season: string;
  date: string;
  home: { abbrev: string; name: string };
  away: { abbrev: string; name: string };
  attempts: Attempt[];
}
export interface Schedule { days: Record<string, { id: number; theme: string | null }> }

/** 32-bit FNV-1a. */
export function hash(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return h >>> 0;
}
export const unit = (text: string) => hash(text) / 4294967296;

export const utcDay = (ms: number): string => new Date(ms).toISOString().slice(0, 10);
const dayMs = (day: string) => Date.parse(day + 'T00:00:00Z');

/** Milliseconds until the next UTC midnight (the daily reset). */
export function msToReset(now: number): number {
  return dayMs(utcDay(now)) + 86400000 - now;
}

/** The shootout for a UTC day: the scheduled one, else a stable pick (so unscheduled days still work). */
export function dailyFor(day: string, all: readonly Shootout[], schedule: Schedule): { shootout: Shootout; theme: string | null; number: number } {
  const first = Object.keys(schedule.days).sort()[0] ?? '2026-12-17';
  const number = Math.max(1, Math.round((dayMs(day) - dayMs(first)) / 86400000) + 1);
  const s = schedule.days[day];
  const found = s ? all.find((x) => x.id === s.id) : undefined;
  if (found) return { shootout: found, theme: s!.theme, number };
  return { shootout: all[hash(day) % all.length]!, theme: null, number };
}

// ---------------------------------------------------------------------------------------------
// Turns and scoring.

export const ROUNDS = 3;
export const MAX_ROUNDS = 20;
/** Goal chance for the home team's extra sudden-death attempts beyond the real data. */
export const EXTRA_GOAL_CHANCE = 0.33;

export interface Turn {
  k: number;
  round: number;
  team: 'home' | 'away';
  attempt: Attempt;
  /** Beyond the real attempts (sudden death went longer than the real game): shooters repeat in order. */
  extra: boolean;
  /** The player faces this one (away shooter who got a shot off). */
  faces: boolean;
}

/** Turn k: teams alternate, starting with whoever shot first in the real game. */
export function turnAt(s: Shootout, k: number): Turn {
  const first = s.attempts[0]?.team ?? 'away';
  const team = k % 2 === 0 ? first : first === 'home' ? 'away' : 'home';
  const list = s.attempts.filter((a) => a.team === team);
  const round = Math.floor(k / 2);
  const attempt = list[round % Math.max(1, list.length)]!;
  const extra = round >= list.length;
  return { k, round, team, attempt, extra, faces: team === 'away' && attempt.result !== 'failed' };
}

/** 'Round 2', or 'SD 1' in sudden death. */
export const roundLabel = (round: number): string => (round < ROUNDS ? `Round ${round + 1}` : `SD ${round - ROUNDS + 1}`);

export type Outcome = 'goal' | 'save' | 'miss' | 'failed';

export interface Standing {
  /** Results so far, by turn. */
  results: Outcome[];
  home: number;
  away: number;
  /** The next turn the player must face, or null when the shootout is over. */
  next: Turn | null;
  done: boolean;
  /** The home team is the player's. */
  winner: 'home' | 'away' | null;
}

/**
 * Play the shootout forward with the player's results (one per faced turn, in order). Home attempts use the
 * real result (or a seeded one beyond the data); away attempts that never got a shot off are no goal.
 */
export function standing(s: Shootout, day: string, mine: readonly Outcome[]): Standing {
  const results: Outcome[] = [];
  let home = 0, away = 0, used = 0, takenHome = 0, takenAway = 0;
  for (let k = 0; k < MAX_ROUNDS * 2; k++) {
    const t = turnAt(s, k);
    let r: Outcome;
    if (t.faces) {
      if (used >= mine.length) return { results, home, away, next: t, done: false, winner: null };
      r = mine[used++]!;
    } else if (t.team === 'away') r = 'failed';
    else if (t.extra) r = unit(`extra#${day}#${k}`) < EXTRA_GOAL_CHANCE ? 'goal' : 'save';
    else r = t.attempt.result;
    results.push(r);
    if (t.team === 'home') { takenHome++; if (r === 'goal') home++; } else { takenAway++; if (r === 'goal') away++; }
    const over = t.round < ROUNDS
      // Over early if one side can't catch up within the first three rounds.
      ? home > away + (ROUNDS - takenAway) || away > home + (ROUNDS - takenHome)
      : takenHome === takenAway && home !== away;
    if (over) return { results, home, away, next: null, done: true, winner: home > away ? 'home' : 'away' };
  }
  return { results, home, away, next: null, done: true, winner: home > away ? 'home' : away > home ? 'away' : null };
}

// ---------------------------------------------------------------------------------------------
// The shot the player faces.

export const DEKE_TYPES = new Set(['backhand', 'between-legs', 'cradle', 'wrap-around']);

/** Seed for turn k of a day: the same for everyone. */
export const turnSeed = (day: string, k: number): number => hash(`shootout#${day}#${k}`);

/** Where a real miss went, as a target on the goal-line plane. Reasons are from the shooter's view: their left is the goalie's right (+y). */
export function missTarget(reason: string | null, side: number): { y: number; z: number } {
  const hw = NET.halfWidth;
  if (reason === 'hit-left-post') return { y: hw + 0.05, z: 0.8 };
  if (reason === 'hit-right-post') return { y: -(hw + 0.05), z: 0.8 };
  if (reason === 'wide-left') return { y: hw + 0.7, z: 0.6 };
  if (reason === 'wide-right') return { y: -(hw + 0.7), z: 0.6 };
  if (reason === 'high-and-wide-left') return { y: hw + 0.6, z: NET.height + 0.3 };
  if (reason === 'high-and-wide-right') return { y: -(hw + 0.6), z: NET.height + 0.3 };
  if (reason === 'hit-crossbar') return { y: 0.5 * side, z: NET.height + 0.05 };
  if (reason === 'above-crossbar' || reason === 'over-net') return { y: 0.5 * side, z: NET.height + 0.4 };
  return { y: side * (hw + 0.6), z: 0.5 };
}

/** A shootout attempt as a play: the shooter skates in from center ice, weaving, and shoots from the real spot. */
export function attemptScenario(t: Turn, day: string, goalieHeightFt: number, goalieCatches: Catches = 'L'): Scenario {
  const a = t.attempt;
  const rx = Math.min(86, Math.max(55, a.x)), ry = Math.max(-20, Math.min(20, a.y));
  const s = ry >= 0 ? 1 : -1;
  const u = unit(`weave#${day}#${t.k}`);
  // The path is the skater's body; the puck rides about 1.7 ft ahead.
  const bx = rx - 1.7;
  const deke = a.rawShotType !== null && DEKE_TYPES.has(a.rawShotType);
  // A deke pulls the puck 3 ft across, so the skater comes in 3 ft wide of the real spot.
  const by = deke ? ry + s * 3 : ry;
  const events: PlayEvent[] = [];
  if (deke) events.push({ kind: 'deke', t: 3.3, by: 'S', dy: -s * 3, chance: 1 });
  else if (u < 0.3) events.push({ kind: 'fake', t: 3.1, by: 'S', chance: 1 });
  events.push({ kind: 'shot', t: 3.75, by: 'S' });
  const play: Play = {
    name: 'Daily Shootout',
    carrier: 'S',
    skaters: [{
      id: 'S', team: 'att', hand: a.shooter.hand,
      path: [
        { x: 4, y: s * 3, t: 0 },
        { x: 38, y: -s * (3 + 4 * u), t: 1.4 },
        { x: 60, y: s * (2 + 3 * u), t: 2.4 },
        { x: bx - 8, y: by + s * 1.5, t: 3.25 },
        { x: bx, y: by, t: 3.75 },
        { x: Math.min(85, bx + 4), y: by - s * 1.5, t: 4.05 },
      ],
    }],
    events,
    shooter: { skill: 4, tendency: 'mixed' },
    random: { pos: 0, time: 0 },
  };
  return {
    ...makeScenario('breakaway', 'college'),
    goalieHeightFt,
    goalieCatches,
    shotType: a.shotType ?? 'wrist',
    target: a.result === 'miss' ? missTarget(a.missReason, s) : null,
    traffic: 'none',
    puckMotion: 'clean',
    play,
  };
}

/** Re-run one faced attempt from its input log (what a server would do to check a score). */
export function verifyAttempt(s: Shootout, day: string, k: number, inputs: readonly InputFrame[], goalieHeightFt: number, goalieCatches: Catches = 'L'): Outcome | null {
  const t = turnAt(s, k);
  if (!t.faces) return null;
  const { result } = runReplay({ version: 1, seed: turnSeed(day, k), scenario: attemptScenario(t, day, goalieHeightFt, goalieCatches), inputs: [...inputs] });
  if (!result) return null;
  return toOutcome(result.outcome);
}

/** Posts and crossbars count as misses. */
export const toOutcome = (o: string): Outcome => (o === 'goal' ? 'goal' : o === 'save' ? 'save' : 'miss');

/** Re-run every faced attempt from its log (in order) and score the shootout. Null if a log does not re-run. `catches` has each attempt's hand; without one it is left. */
export function verifyShootout(s: Shootout, day: string, logs: readonly (readonly InputFrame[])[], goalieHeightFt: number, catches: readonly Catches[] = []): Standing | null {
  const mine: Outcome[] = [];
  for (const [i, log] of logs.entries()) {
    const st = standing(s, day, mine);
    if (!st.next) break;
    const r = verifyAttempt(s, day, st.next.k, log, goalieHeightFt, catches[i]);
    if (!r) return null;
    mine.push(r);
  }
  return standing(s, day, mine);
}

// ---------------------------------------------------------------------------------------------
// Comparison, sharing, scouting and the guess-the-game bonus.

/** The real goalie against the same real shots the player faced (extra rounds left out). */
export function compareWithReal(s: Shootout, mine: readonly Outcome[]): { shots: number; mineGoals: number; realGoals: number } {
  let shots = 0, mineGoals = 0, realGoals = 0, used = 0;
  for (let k = 0; used < mine.length && k < MAX_ROUNDS * 2; k++) {
    const t = turnAt(s, k);
    if (!t.faces) continue;
    const r = mine[used++]!;
    if (t.extra) continue;
    shots++;
    if (r === 'goal') mineGoals++;
    if (t.attempt.result === 'goal') realGoals++;
  }
  return { shots, mineGoals, realGoals };
}

const EMOJI: Record<Outcome, string> = { save: '🧤', goal: '🚨', miss: '⬜', failed: '➖' };

/** Spoiler-free share text: no teams, players or dates of the real game; only the shots the player's side faced. */
export function shareText(number: number, st: Standing, s: Shootout, streak: number): string {
  const faced = st.results.map((r, k) => ({ r, t: turnAt(s, k) })).filter((x) => x.t.team === 'away');
  const reg = faced.filter((x) => x.t.round < ROUNDS).map((x) => EMOJI[x.r]).join('');
  const sd = faced.filter((x) => x.t.round >= ROUNDS).map((x) => EMOJI[x.r]).join('');
  const verdict = st.winner === 'home' ? 'Won the shootout' : st.winner === 'away' ? 'Lost the shootout' : 'Shootout tied';
  return [`Goalie Sim · Daily Shootout #${number}`, `${reg}${sd ? ` | SD ${sd}` : ''}`, `${verdict} ${st.home}–${st.away}${streak > 1 ? ` · 🔥${streak}` : ''}`].join('\n');
}

export interface Scouting { name: string; number: number | null; hand: 'L' | 'R' | null; attempts: number; goals: number; favorite: string | null; dekes: number }

/** What the data says about a shooter, from the other shootouts (the one being played is left out: no spoilers). */
export function scout(shooter: ShootoutPlayer, all: readonly Shootout[], excludeId: number): Scouting {
  const mine = all.filter((s) => s.id !== excludeId).flatMap((s) => s.attempts.filter((a) => a.shooter.id === shooter.id));
  const count = new Map<string, number>();
  for (const a of mine) if (a.rawShotType) count.set(a.rawShotType, (count.get(a.rawShotType) ?? 0) + 1);
  const favorite = [...count.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
  return {
    name: shooter.name, number: shooter.number, hand: shooter.hand,
    attempts: mine.length,
    goals: mine.filter((a) => a.result === 'goal').length,
    favorite,
    dekes: mine.filter((a) => a.rawShotType !== null && DEKE_TYPES.has(a.rawShotType)).length,
  };
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const gameLabel = (s: Shootout): string => `${s.away.abbrev} at ${s.home.abbrev}, ${MONTHS[Number(s.date.slice(5, 7)) - 1]} ${Number(s.date.slice(8, 10))}, ${s.date.slice(0, 4)}`;

/** Four games to guess from (the real one and three others), in the same order for everyone today. */
export function guessOptions(s: Shootout, all: readonly Shootout[], day: string): Shootout[] {
  const near = all.filter((x) => x.id !== s.id && [x.home.abbrev, x.away.abbrev].some((a) => a === s.home.abbrev || a === s.away.abbrev));
  const pool = near.length >= 3 ? near : all.filter((x) => x.id !== s.id);
  const picked: Shootout[] = [];
  for (let i = 0; picked.length < Math.min(3, pool.length) && i < 200; i++) {
    const c = pool[hash(`guess#${day}#${i}`) % pool.length]!;
    if (!picked.includes(c)) picked.push(c);
  }
  return [s, ...picked].map((o, i) => ({ o, r: hash(`order#${day}#${i}`) })).sort((a, b) => a.r - b.r).map((x) => x.o);
}
