import { DIFFICULTIES, LEVELS, normalizeDifficulty, type Difficulty, type Level } from '../sim/config';
import type { ShotOutcome } from '../fullgame/plan';
import { PLAN_VERSION } from '../fullgame/version';

// Full-game mode's save: the game in progress and the win-loss record, in this browser only (localStorage).
// Small on purpose: the menu reads it, so it sits in the entry chunk; the game code itself loads on demand.

export interface SavedGame {
  planVersion: number; seed: number; level: Level; difficulty: Difficulty; outcomes: ShotOutcome[];
  shootout: { theirs: boolean[]; mine: boolean[] } | null;
  /** Shots you faced in a finished overtime. Missing before one, and in saves from before overtime was added. */
  overtime?: { shots: number; saves: number };
  summary: { home: number; away: number; period: 1 | 2 | 3 | 'OT' | 'SO' };
  homeTeam?: string;
  awayTeam?: string;
  youAreHome?: boolean;
}
export interface GameFile { current: SavedGame | null; record: { wins: number; losses: number }; dropped: boolean }

const KEY = 'goalie-sim-game';
const OUTCOMES: unknown[] = ['goal', 'save', 'miss'];
const ALL_DIFFS: unknown[] = [...DIFFICULTIES, 'easy', 'medium', 'hard'];
/** Set only when a write failed (storage blocked or full): the file for the rest of this visit. */
let mem: { current: SavedGame | null; record: GameFile['record'] } | null = null;

const count = (n: unknown) => (Number.isInteger(n) && (n as number) >= 0 ? (n as number) : 0);
const bools = (a: unknown) => Array.isArray(a) && a.every((b) => typeof b === 'boolean');
function valid(g: unknown): g is SavedGame {
  const s = g as SavedGame;
  return !!s && typeof s === 'object' && s.planVersion === PLAN_VERSION && Number.isInteger(s.seed)
    && LEVELS.includes(s.level) && ALL_DIFFS.includes(s.difficulty)
    && Array.isArray(s.outcomes) && s.outcomes.every((o) => OUTCOMES.includes(o))
    && (s.shootout === null || (!!s.shootout && bools(s.shootout.theirs) && bools(s.shootout.mine)))
    && (s.overtime === undefined || (!!s.overtime && Number.isInteger(s.overtime.shots) && Number.isInteger(s.overtime.saves)))
    && !!s.summary && Number.isInteger(s.summary.home) && Number.isInteger(s.summary.away) && [1, 2, 3, 'OT', 'SO'].includes(s.summary.period);
}

function write(current: SavedGame | null, record: GameFile['record']): void {
  try {
    localStorage.setItem(KEY, JSON.stringify({ current, record }));
    mem = null;
  } catch {
    mem = { current, record };
  }
}

/** The saved game and record. A save from an older plan version, or a broken one, is removed once with `dropped` set. */
export function loadGame(): GameFile {
  let raw: { current?: unknown; record?: { wins?: unknown; losses?: unknown } } | null = mem;
  if (!raw) {
    try { raw = JSON.parse(localStorage.getItem(KEY) ?? 'null') as typeof raw; } catch { raw = null; }
  }
  const record = { wins: count(raw?.record?.wins), losses: count(raw?.record?.losses) };
  const cur = raw?.current ?? null;
  if (cur === null) return { current: null, record, dropped: false };
  if (valid(cur)) return { current: { ...cur, difficulty: normalizeDifficulty(cur.difficulty) }, record, dropped: false };
  write(null, record);
  droppedNow = true;
  return { current: null, record, dropped: true };
}

let droppedNow = false;
/** True once a save was dropped during this visit (renders that React throws away may read the file first). */
export const droppedThisVisit = (): boolean => droppedNow;

export function saveCurrent(g: SavedGame | null): void {
  write(g, loadGame().record);
}

/** One write when a game ends: no game in progress, the record counts it. */
export function finishGame(won: boolean): void {
  const { record } = loadGame();
  write(null, won ? { ...record, wins: record.wins + 1 } : { ...record, losses: record.losses + 1 });
}

/** Starting a new game over a saved one: the abandoned game counts as a loss. */
export const abandonGame = (): void => finishGame(false);

const ORD = ['', '1st', '2nd', '3rd'];
export const continueLabel = (s: SavedGame['summary'], homeTeam?: string, awayTeam?: string): string => {
  const teams = homeTeam && awayTeam ? `${homeTeam}–${awayTeam}` : 'game';
  return `Continue ${teams} (${s.home}–${s.away}, ${typeof s.period === 'string' ? s.period : ORD[s.period]})`;
};

const MATCHUP_KEY = 'goalie-sim-matchup';
export function loadLastMatchup(): { home: string; away: string; youAreHome: boolean } {
  try {
    const raw = JSON.parse(localStorage.getItem(MATCHUP_KEY) ?? 'null') as { home?: unknown; away?: unknown; youAreHome?: unknown } | null;
    if (raw && typeof raw.home === 'string' && typeof raw.away === 'string' && raw.home !== raw.away) {
      return { home: raw.home, away: raw.away, youAreHome: raw.youAreHome !== false };
    }
  } catch { /* ignore storage errors */ }
  return { home: 'EDM', away: 'FLA', youAreHome: true };
}
export function saveLastMatchup(home: string, away: string, youAreHome = true): void {
  try { localStorage.setItem(MATCHUP_KEY, JSON.stringify({ home, away, youAreHome })); } catch { /* ignore */ }
}
