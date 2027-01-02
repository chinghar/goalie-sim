import { FULL_GAME as G, type Difficulty, type Level, type PresetId, type Traffic } from '../sim/config';
import { dexp } from '../sim/math';
import { PLAY_PRESETS, type PlayPresetId } from '../sim/plays';
import type { PossessionScenario } from '../sim/possession';
import { createRng, nextFloat, type Rng } from '../sim/rng';
import { makeScenario, type Scenario } from '../sim/scenario';
import { getNhlTeam } from './nhlTeams';

// Full-game mode: one seed plans a whole made-up game (shots against, opponent power plays, your team's goals);
// score, period, clock and result come from the plan plus your outcomes. No browser APIs.

export { PLAN_VERSION } from './version';

export type Period = 1 | 2 | 3;
export type GameScenario = Omit<Scenario, 'goalieHeightFt'>;
/** `spare`: only taken if the period is still short of its shots on goal (`shotsFaced`). */
export interface GameShot { k: number; period: Period; t: number; pp: boolean; scenario: GameScenario; seed: number; spare?: true }
export interface TeamGoal { period: Period; t: number }
export interface GamePlan {
  seed: number; level: Level; difficulty: Difficulty;
  homeTeam?: string; awayTeam?: string;
  shots: GameShot[]; goals: TeamGoal[]; pps: { start: number; end: number }[];
}
export type ShotOutcome = 'goal' | 'save' | 'miss';
export interface GameState {
  home: number; away: number; period: Period; clock: number; pp: boolean; shots: number; saves: number;
  next: GameShot | null; newGoals: TeamGoal[]; endOfPeriod: boolean; regulationOver: boolean;
}

type Kind = keyof typeof G.mix | 'powerPlay' | 'shootout';
/** When a period's last regular shot can come, in seconds into it: spare shots come just before and after. All its other shots come before those. */
const LAST = [G.periodS - G.lateS, G.periodS - G.edgeS - 1 - G.spares[1] * G.minGapS] as const;
const SPARES_FROM = LAST[0] - G.spares[0] * G.minGapS;
const PRESETS = new Set<string>(['point', 'slot', 'oneTimer', 'breakaway']);
const u32 = (r: Rng) => Math.floor(nextFloat(r) * 4294967296);
const int = (r: Rng, lo: number, hi: number) => lo + Math.floor(nextFloat(r) * (hi - lo + 1)); // inclusive
function weighted<K extends string>(r: Rng, w: Record<K, number>): K {
  const keys = Object.keys(w) as K[];
  let x = nextFloat(r) * keys.reduce((s, k) => s + w[k], 0);
  for (const k of keys) if ((x -= w[k]) < 0) return k;
  return keys[keys.length - 1]!;
}

const KIND_POSSESSION: Partial<Record<Kind, PossessionScenario>> = {
  twoOnOne: 'twoOnOne',
  crossIce: 'crossCrease',
  wraparound: 'wraparound',
  scramble: 'reboundScramble',
  powerPlay: 'powerPlay5v4',
};

const FULL_GAME_5V5_POOL: Record<'point' | 'slot' | 'oneTimer', readonly PossessionScenario[]> = {
  point: ['pointShot', 'deflectedShot', 'reboundScramble', 'sustainedPressure'],
  oneTimer: ['crossCrease', 'sustainedPressure', 'pointShot'],
  slot: ['standardZone', 'crossCrease', 'pointShot', 'reboundScramble', 'deflectedShot', 'wraparound', 'sustainedPressure'],
};

function scenarioFor(kind: Kind, traffic: Traffic | null, level: Level, difficulty: Difficulty, shotSeed?: number): GameScenario {
  const isPreset = PRESETS.has(kind);
  const preset: PresetId = isPreset ? (kind as PresetId) : 'slot';
  const { goalieHeightFt: _h, ...base } = makeScenario(preset, difficulty);
  let possession: PossessionScenario | null = KIND_POSSESSION[kind] ?? null;
  if (!possession && isPreset && shotSeed !== undefined) {
    if (preset === 'breakaway') {
      possession = 'breakaway';
    } else {
      const pool = FULL_GAME_5V5_POOL[preset];
      possession = pool[Math.floor(nextFloat(createRng(shotSeed ^ 0x51a7)) * pool.length)]!;
    }
  }
  return { ...base, level, traffic, ai5v5: isPreset, possession, keepMoving: true, play: isPreset ? null : PLAY_PRESETS[kind as PlayPresetId] };
}

/** Times of one period's shots: `c` whole seconds, sorted, at least minGapS apart, the last one late in the period. */
function periodTimes(r: Rng, c: number, start: number): number[] {
  const span = SPARES_FROM - G.edgeS - G.minGapS * (c - 1);
  return [...Array.from({ length: c - 1 }, () => Math.floor(nextFloat(r) * span)).sort((a, b) => a - b).map((u, i) => start + G.edgeS + u + G.minGapS * i),
    start + int(r, LAST[0], LAST[1])];
}

export function planGame(
  seed: number,
  level: Level,
  difficulty: Difficulty,
  matchup?: { home?: string; away?: string },
): GamePlan {
  const r = createRng(seed);
  const seeds = createRng(seed ^ 0x9e3779b9);
  const homeInfo = getNhlTeam(matchup?.home);
  const awayInfo = getNhlTeam(matchup?.away);
  const baseN = int(r, G.shots[0], G.shots[1]);
  const n = awayInfo
    ? Math.max(G.shots[0] - 2, Math.min(G.shots[1] + 3, Math.round(baseN * awayInfo.offense)))
    : baseN;
  const counts = [0, 1, 2].map((p) => Math.floor(n / 3) + (p < n % 3 ? 1 : 0));
  for (let m = 0; m < G.periodMoves; m++) {
    const from = int(r, 0, 2), to = int(r, 0, 2);
    if (from !== to && Math.abs(counts[from]! - 1 - n / 3) <= G.periodSpread && Math.abs(counts[to]! + 1 - n / 3) <= G.periodSpread) { counts[from]!--; counts[to]!++; }
  }
  const times = counts.flatMap((c, p) => periodTimes(r, c, p * G.periodS)); // the shots that always come
  const periodOf = (t: number) => (Math.floor(t / G.periodS) + 1) as Period;

  // Power plays: each starts at or just before a shot whose next shot is in the same period and within the window.
  const pps: { start: number; end: number }[] = [];
  const free = (s: number, e: number) => pps.every((w) => e <= w.start || s >= w.end);
  for (let tries = 0; pps.length < G.pps && tries < 200; tries++) {
    const i = int(r, 0, times.length - 2);
    const pStart = (periodOf(times[i]!) - 1) * G.periodS;
    if (times[i + 1]! >= pStart + SPARES_FROM) continue; // the period's last shot stays late
    const start = Math.max(pStart, Math.min(times[i]! - int(r, 0, 10), pStart + SPARES_FROM - G.ppS));
    const end = start + G.ppS;
    if (!free(start, end) || times[i]! < start) continue;
    // Pull the next shot into the window if it falls outside (it only moves earlier, so spacing to the one after holds).
    // A shot already inside another power play stays put (moving it would empty that one).
    if (times[i + 1]! >= end && !free(times[i + 1]!, times[i + 1]! + 1)) continue;
    if (times[i + 1]! >= end) times[i + 1] = Math.max(times[i]! + G.minGapS, end - 1 - int(r, 0, 30));
    if (times[i + 1]! >= end) continue;
    pps.push({ start, end });
  }
  pps.sort((a, b) => a.start - b.start);

  const slots: { t: number; spare?: true }[] = times.map((t) => ({ t }));
  const lasts = counts.map((_, p) => Math.max(...times.filter((t) => periodOf(t) === p + 1)));
  lasts.forEach((last, p) => {
    for (let i = 0; i < G.spares[0]; i++) slots.push({ t: p * G.periodS + SPARES_FROM + i * G.minGapS, spare: true });
    for (let i = 1; i <= G.spares[1]; i++) slots.push({ t: last + i * G.minGapS, spare: true });
  });
  slots.sort((a, b) => a.t - b.t);

  const kinds: Kind[] = [];
  const runOk = (k: Kind) => kinds.length < G.maxRun || kinds.slice(-G.maxRun).some((x) => x !== k);
  const shots: GameShot[] = slots.map(({ t, ...extra }, k) => {
    const pp = pps.some((w) => t >= w.start && t < w.end);
    let kind: Kind = 'slot', traffic: Traffic | null = null;
    for (let tries = 0; tries < 20; tries++) {
      if (pp && nextFloat(r) < G.ppPlayChance) { kind = 'powerPlay'; traffic = null; }
      else if (pp) { kind = (['point', 'slot', 'oneTimer'] as const)[int(r, 0, 2)]!; traffic = nextFloat(r) < 0.5 ? 'screen' : 'tip'; }
      else { kind = weighted(r, G.mix); traffic = PRESETS.has(kind) ? weighted(r, G.traffic) : null; }
      if (runOk(kind)) break;
    }
    kinds.push(kind);
    const shotSeed = u32(seeds);
    const period = periodOf(t);
    const baseScen = scenarioFor(kind, traffic, level, difficulty, shotSeed);
    // Late 3rd period empty-net pressure (final 2 minutes, non-PK, non-scripted play) for authentic NHL closing siege.
    const lateEmptyNet = t === lasts[2] && !pp && !baseScen.play && nextFloat(r) < G.emptyNetChance;
    const scenario: GameScenario = lateEmptyNet
      ? { ...baseScen, ai5v5: true, possession: 'emptyNet6v5', traffic: 'screen' }
      : pp && !baseScen.play
        ? { ...baseScen, possession: 'powerPlay5v4' }
        : baseScen;
    return { k, period, t, pp, scenario, seed: shotSeed, ...extra };
  });

  // Your team's goals: Poisson count (inverse transform), at whole seconds after the first shot, never on a shot,
  // and never two between the same two shots: they would be shown one after the other while you wait.
  const goalsMean = homeInfo ? G.teamGoalsMean * homeInfo.scoring : G.teamGoalsMean;
  const l = dexp(-goalsMean);
  let count = 0;
  for (let prob = l, cum = l, x = nextFloat(r); x > cum && count < G.teamGoalsCap; ) { count++; prob *= goalsMean / count; cum += prob; }
  const first = slots[0]!.t, taken = new Set(slots.map((s) => s.t)), waits = new Set<string>();
  const goals = Array.from({ length: count }, () => {
    for (;;) {
      const t = first + 1 + Math.floor(nextFloat(r) * (3 * G.periodS - 1 - first));
      const wait = `${periodOf(t)} ${slots.filter((s) => !s.spare && s.t < t).length}`;
      if (taken.has(t) || waits.has(wait)) continue;
      waits.add(wait);
      return t;
    }
  }).sort((a, b) => a - b).map((t) => ({ period: periodOf(t), t }));

  return { seed, level, difficulty, homeTeam: homeInfo?.abbr, awayTeam: awayInfo?.abbr, shots, goals, pps };
}

/** The shots that came, one for each outcome, and the next one. A spare shot only comes if its period is going to be short of shots on goal. */
export function shotsFaced(plan: GamePlan, outcomes: readonly ShotOutcome[]): { faced: GameShot[]; next: GameShot | null } {
  const faced: GameShot[] = [], onGoal = [0, 0, 0, 0], toCome = [0, 0, 0, 0];
  for (const s of plan.shots) if (!s.spare) toCome[s.period]!++;
  for (const s of plan.shots) {
    if (s.spare && onGoal[s.period]! + toCome[s.period]! >= G.minOnGoal) continue;
    if (faced.length === outcomes.length) return { faced, next: s };
    if (!s.spare) toCome[s.period]!--;
    if (outcomes[faced.length] !== 'miss') onGoal[s.period]!++;
    faced.push(s);
  }
  return { faced, next: null };
}

export function gameState(plan: GamePlan, outcomes: readonly ShotOutcome[]): GameState {
  const { faced, next } = shotsFaced(plan, outcomes), prev = faced[faced.length - 1] ?? null;
  const cut = next ? next.t : Infinity, from = prev ? prev.t : -Infinity;
  const saves = outcomes.filter((o) => o === 'save').length, away = outcomes.filter((o) => o === 'goal').length;
  const period = next ? next.period : 3;
  return {
    home: plan.goals.filter((g) => g.t < cut).length, away, period, clock: next ? period * G.periodS - next.t : 0, pp: next?.pp ?? false,
    shots: saves + away, saves, next, newGoals: plan.goals.filter((g) => g.t > from && g.t < cut),
    endOfPeriod: !!(prev && next && next.period > prev.period), regulationOver: next === null,
  };
}

/** Shootout round `round` (from 0): the AWAY attempt you face, and whether HOME's attempt scores. */
export function shootoutShot(plan: GamePlan, round: number): { scenario: GameScenario; seed: number; homeScores: boolean } {
  const r = createRng((plan.seed ^ Math.imul(round + 1, 0x85ebca6b)) >>> 0);
  return { scenario: scenarioFor('shootout', null, plan.level, plan.difficulty), seed: u32(r), homeScores: nextFloat(r) < G.homeShootoutChance };
}

/** The shootout's winner once it cannot change (AWAY shoots first each round; after 3 rounds, sudden death by full rounds). */
export function shootoutDone(theirs: readonly boolean[], mine: readonly boolean[]): 'home' | 'away' | null {
  const rounds = Math.max(G.shootoutRounds, theirs.length);
  const a = theirs.filter(Boolean).length, h = mine.filter(Boolean).length;
  if (a > h + rounds - mine.length) return 'away';
  if (h > a + rounds - theirs.length) return 'home';
  return null;
}

/** Save percentage as hockey shows it: '.917', '1.000', or '—' before any shot on goal. */
export function savePct(saves: number, shots: number): string {
  if (!shots) return '—';
  if (saves === shots) return '1.000';
  return `.${String(Math.min(999, Math.round((saves / shots) * 1000))).padStart(3, '0')}`;
}
