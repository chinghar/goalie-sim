import { CHALLENGE as C, DIFFICULTIES, LEVELS, normalizeDifficulty, type Difficulty, type Level, type PresetId } from '../sim/config';
import { PLAY_PRESETS, type PlayPresetId } from '../sim/plays';
import { pickPossessionScenario, type PossessionScenario } from '../sim/possession';
import { createRng, nextFloat } from '../sim/rng';
import { makeScenario, type Scenario } from '../sim/scenario';
import type { Outcome } from '../sim/sim';

// Friend challenges: one seed plans 10 shots; every player's results travel in the link. No browser APIs.

/** Bump when a change alters the shots of an existing seed, or the link format. */
export const CHALLENGE_VERSION = 5; // 4 was the dropped skating engine

export type Mark = 'S' | 'G' | 'M';
export interface Row { name: string; r: string; ms: number }
export interface Challenge { seed: number; level: Level; difficulty: Difficulty; rows: Row[] }
export type ChallengeScenario = Omit<Scenario, 'goalieHeightFt'>;

const LEGACY_DIFFS = new Set(['easy', 'medium', 'hard']);
const PRESETS = new Set<string>(['point', 'slot', 'oneTimer', 'breakaway']);
const MARKS = new RegExp(`^[SGM]{${C.shots}}$`);
const DAMAGED = 'the link is damaged';

const CHALLENGE_POSSESSION: Record<string, PossessionScenario> = {
  twoOnOne: 'twoOnOne',
  crossIce: 'crossCrease',
  wraparound: 'wraparound',
  scramble: 'reboundScramble',
  powerPlay: 'sustainedPressure',
};

function scenarioFor(kind: string, level: Level, difficulty: Difficulty, shotSeed: number): ChallengeScenario {
  const isPreset = PRESETS.has(kind);
  const preset: PresetId = isPreset ? (kind as PresetId) : 'slot';
  const { goalieHeightFt: _h, ...base } = makeScenario(preset, difficulty);
  let possession: PossessionScenario | null = CHALLENGE_POSSESSION[kind] ?? null;
  if (!possession && isPreset && preset !== 'breakaway') {
    possession = pickPossessionScenario(preset, createRng(shotSeed ^ 0x51a7));
  }
  return { ...base, level, traffic: null, ai5v5: isPreset && preset !== 'breakaway', possession, play: isPreset ? null : PLAY_PRESETS[kind as PlayPresetId] };
}

export function planChallenge(seed: number, level: Level, difficulty: Difficulty): { scenario: ChallengeScenario; seed: number }[] {
  const r = createRng(seed);
  return C.kinds.map((kind) => {
    const shotSeed = Math.floor(nextFloat(r) * 4294967296) >>> 0;
    return { scenario: scenarioFor(kind, level, difficulty, shotSeed), seed: shotSeed };
  });
}

export function markOf(outcome: Outcome): Mark {
  return outcome === 'save' ? 'S' : outcome === 'goal' ? 'G' : 'M';
}

/** Average first reaction over on-net shots (S and G); no reaction counts noReactionMs. 0 when nothing came on net. */
export function avgMs(r: string, reactionMs: (number | null)[]): number {
  let sum = 0, n = 0;
  for (let i = 0; i < r.length; i++) {
    if (r[i] !== 'S' && r[i] !== 'G') continue;
    sum += reactionMs[i] ?? C.noReactionMs; n++;
  }
  return n === 0 ? 0 : Math.min(C.maxMs, Math.round(sum / n));
}

/** Shots stopped: saves plus shots that missed the net. */
export function stopped(r: string): number {
  let n = 0;
  for (const m of r) if (m !== 'G') n++;
  return n;
}

export function cleanName(s: string): string {
  const name = Array.from(s.trim()).slice(0, C.nameMax).join('').trim();
  return name === '' ? 'Player' : name;
}

/** Another player's name on screen: one who left the box empty was saved as "Player", which is what you may be too. */
export const shownName = (name: string): string => (name === 'Player' ? 'Friend' : name);

export function challengeJson(c: Challenge): string {
  return JSON.stringify({ v: CHALLENGE_VERSION, seed: c.seed, level: c.level, difficulty: c.difficulty, rows: c.rows.map((w) => ({ name: w.name, r: w.r, ms: w.ms })) });
}

const isObj = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);
const isInt = (x: unknown, lo: number, hi: number): x is number => typeof x === 'number' && Number.isInteger(x) && x >= lo && x <= hi;

function parseRow(x: unknown): Row | null {
  if (!isObj(x) || typeof x.name !== 'string' || typeof x.r !== 'string' || !MARKS.test(x.r) || !isInt(x.ms, 0, C.maxMs)) return null;
  const name = x.name.trim(), len = Array.from(name).length;
  return len >= 1 && len <= C.nameMax ? { name, r: x.r, ms: x.ms } : null;
}

/** A challenge, or the reason it can't be opened. */
export function parseChallenge(json: string): Challenge | string {
  let o: unknown;
  try { o = JSON.parse(json); } catch { return DAMAGED; }
  if (isObj(o) && isInt(o.v, 1, CHALLENGE_VERSION - 1)) return 'it was made in an older version of the game';
  if (!isObj(o) || o.v !== CHALLENGE_VERSION || !isInt(o.seed, 0, 4294967295)) return DAMAGED;
  const level = LEVELS.find((l) => l === o.level);
  const validDiff = DIFFICULTIES.includes(o.difficulty as Difficulty) || LEGACY_DIFFS.has(String(o.difficulty));
  const difficulty = validDiff ? normalizeDifficulty(o.difficulty) : undefined;
  if (!level || !difficulty || !Array.isArray(o.rows) || o.rows.length < 1 || o.rows.length > C.maxRows) return DAMAGED;
  const rows = (o.rows as unknown[]).map(parseRow);
  if (rows.some((w) => w === null)) return DAMAGED;
  return { seed: o.seed, level, difficulty, rows: rows as Row[] };
}

const better = (a: Row, b: Row) => stopped(b.r) - stopped(a.r) || a.ms - b.ms; // < 0: a ranks ahead

/** Rows best first: more stopped, then lower ms. Equal on both share a place (1, 1, 3). */
export function ranked(rows: Row[]): { row: Row; index: number; place: number }[] {
  const order = rows.map((row, index) => ({ row, index })).sort((a, b) => better(a.row, b.row) || a.index - b.index);
  return order.map((x) => ({ ...x, place: 1 + order.filter((y) => better(y.row, x.row) < 0).length }));
}

function ordinal(n: number): string {
  const t = n % 100;
  if (t >= 11 && t <= 13) return `${n}th`;
  return `${n}${n % 10 === 1 ? 'st' : n % 10 === 2 ? 'nd' : n % 10 === 3 ? 'rd' : 'th'}`;
}

/** The player's final line; `you` is the player's row index. */
export function resultLine(rows: Row[], you: number): string {
  const me = rows[you]!;
  if (rows.length === 1) return `You stopped ${stopped(me.r)} of ${C.shots}`;
  if (rows.length === 2) {
    const them = rows[1 - you]!, d = better(me, them);
    return `You ${stopped(me.r)} – ${stopped(them.r)} ${shownName(them.name)} · ${d < 0 ? 'You win' : d > 0 ? 'You lose' : 'Tie'}`;
  }
  const place = ranked(rows).find((x) => x.index === you)!.place;
  return `You're ${ordinal(place)} of ${rows.length}`;
}
