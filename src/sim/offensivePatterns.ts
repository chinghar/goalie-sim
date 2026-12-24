// Configurable NHL 5-on-5 offensive possession patterns, contextual weight adjustments,
// and dynamic in-possession tactical state transitions. Pure, deterministic, zero per-tick allocations.
import { clamp } from './math';
import { nextFloat, type Rng } from './rng';
import type { PresetId } from './config';

export type OffensivePatternId =
  | 'boardCycle'
  | 'lowToHigh'
  | 'rushTransition'
  | 'halfWallSlot'
  | 'behindNet'
  | 'reboundBroken'
  | 'crossIceLateral'
  | 'extendedReset';

export const OFFENSIVE_PATTERNS: readonly OffensivePatternId[] = [
  'boardCycle',
  'lowToHigh',
  'rushTransition',
  'halfWallSlot',
  'behindNet',
  'reboundBroken',
  'crossIceLateral',
  'extendedReset',
];

/** Default baseline NHL 5-on-5 offensive possession weights (sum = 100). */
export const DEFAULT_PATTERN_WEIGHTS: Readonly<Record<OffensivePatternId, number>> = {
  boardCycle: 25,
  lowToHigh: 20,
  rushTransition: 18,
  halfWallSlot: 12,
  behindNet: 10,
  reboundBroken: 8,
  crossIceLateral: 5,
  extendedReset: 2,
};

export type TeamStrategy = 'balanced' | 'cycle' | 'pointHeavy' | 'rush' | 'protectLead' | 'trailingLate';

export interface OffensiveTendencyContext {
  preset?: PresetId;
  strategy?: TeamStrategy;
  /** True when entering the zone with speed rather than established in-zone possession. */
  zoneEntry?: boolean;
  /** Defensive pressure 0..1 (higher favors resets, point outlets, and cycling). */
  defPressure?: number;
  /** Shift fatigue 0..1 (higher favors point resets and controlled cycling over high-tempo rushes). */
  fatigue?: number;
  /** Optional current puck position to exclude physically impossible patterns. */
  puckX?: number;
  puckY?: number;
  /** Patterns to exclude (e.g. avoid immediate repeat or unsupported in current mode). */
  exclude?: readonly OffensivePatternId[];
}

/**
 * Compute context-adjusted, normalized weights for the 8 NHL offensive patterns.
 * Excludes impossible patterns for the current game state and normalizes the remaining weights to sum to 1.
 */
export function computePatternWeights(
  ctx: OffensiveTendencyContext = {},
  base: Readonly<Record<OffensivePatternId, number>> = DEFAULT_PATTERN_WEIGHTS,
): Record<OffensivePatternId, number> {
  const w: Record<OffensivePatternId, number> = { ...base };

  // Preset bias (free-play / full-game shot focus while still allowing natural variety).
  if (ctx.preset === 'point') {
    w.lowToHigh *= 2.4;
    w.reboundBroken *= 1.4;
    w.rushTransition *= 0.25;
  } else if (ctx.preset === 'oneTimer') {
    w.crossIceLateral *= 3.2;
    w.halfWallSlot *= 1.6;
    w.rushTransition *= 1.4;
  } else if (ctx.preset === 'breakaway') {
    for (const k of OFFENSIVE_PATTERNS) w[k] = k === 'rushTransition' ? 1 : 0;
    return w;
  }

  // Team strategy & score/clock modifiers.
  const strat = ctx.strategy ?? 'balanced';
  if (strat === 'cycle') { w.boardCycle *= 1.5; w.behindNet *= 1.3; w.rushTransition *= 0.7; }
  else if (strat === 'pointHeavy') { w.lowToHigh *= 1.6; w.reboundBroken *= 1.3; }
  else if (strat === 'rush') { w.rushTransition *= 1.6; w.crossIceLateral *= 1.4; w.extendedReset *= 0.5; }
  else if (strat === 'protectLead') { w.boardCycle *= 1.3; w.extendedReset *= 2.2; w.crossIceLateral *= 0.5; }
  else if (strat === 'trailingLate') { w.halfWallSlot *= 1.4; w.crossIceLateral *= 1.8; w.reboundBroken *= 1.5; w.extendedReset *= 0.3; }

  // Defensive pressure & fatigue modifiers.
  const press = clamp(ctx.defPressure ?? 0.4, 0, 1);
  if (press > 0.65) {
    w.lowToHigh *= 1.25;
    w.extendedReset *= 1.6;
    w.crossIceLateral *= 0.75;
  }
  const fat = clamp(ctx.fatigue ?? 0, 0, 1);
  if (fat > 0.5) {
    w.extendedReset *= 1.8;
    w.lowToHigh *= 1.2;
    w.rushTransition *= 0.6;
  }

  // Game-state exclusions (impossible patterns given puck location or entry state).
  if (ctx.zoneEntry === false) w.rushTransition = 0;
  if (ctx.puckX !== undefined) {
    if (ctx.puckX > 65) w.rushTransition = 0; // already deep in offensive zone
    if (ctx.puckX < 55) w.behindNet = 0; // puck near blue line cannot start behind net
  }
  if (ctx.exclude) {
    for (const ex of ctx.exclude) w[ex] = 0;
  }

  let total = 0;
  for (const k of OFFENSIVE_PATTERNS) total += Math.max(0, w[k]);
  if (total <= 1e-6) {
    // Safe fallback if all excluded.
    const fb: Record<OffensivePatternId, number> = {
      boardCycle: 1, lowToHigh: 0, rushTransition: 0, halfWallSlot: 0,
      behindNet: 0, reboundBroken: 0, crossIceLateral: 0, extendedReset: 0,
    };
    return fb;
  }
  for (const k of OFFENSIVE_PATTERNS) w[k] = Math.max(0, w[k]) / total;
  return w;
}

/** Sample an initial offensive pattern from the context-adjusted NHL weights. */
export function pickOffensivePattern(
  rng: Rng,
  ctx: OffensiveTendencyContext = {},
  base: Readonly<Record<OffensivePatternId, number>> = DEFAULT_PATTERN_WEIGHTS,
): OffensivePatternId {
  const w = computePatternWeights(ctx, base);
  let r = nextFloat(rng);
  for (const k of OFFENSIVE_PATTERNS) {
    r -= w[k];
    if (r <= 0) return k;
  }
  return 'boardCycle';
}

export interface PatternTransitionInput {
  current: OffensivePatternId;
  carrierX: number;
  carrierY: number;
  carrierRole: string;
  carrierCrowd: number;
  slotCongestion: number;
  lowCollapse: number;
  weakSideOpen: boolean;
  elapsedS: number;
  passCount: number;
  t: number;
  commitUntil: number;
}

/**
 * Evaluate organic in-possession tactical transitions driven by defensive response and puck location.
 * Uses a minimum commitment window (`commitUntil`) to prevent frame-to-frame oscillation.
 */
export function evaluatePatternTransition(inp: PatternTransitionInput): { next: OffensivePatternId; reason: string } | null {
  if (inp.t < inp.commitUntil) return null;
  const { current, carrierX, carrierY, carrierRole, carrierCrowd, slotCongestion, lowCollapse, weakSideOpen, elapsedS } = inp;
  const absY = carrierY < 0 ? -carrierY : carrierY;
  const atPoint = carrierRole === 'LD' || carrierRole === 'RD' || carrierX < 57;
  const onBoards = absY > 19;
  const behindGoal = carrierX > 87.5;

  if (current === 'rushTransition') {
    if (elapsedS > 1.45 && onBoards) return { next: 'halfWallSlot', reason: 'rush->halfWall' };
    if (elapsedS > 1.75 && carrierCrowd >= 1) return { next: 'boardCycle', reason: 'rush->cycle' };
    return null;
  }
  if (current === 'boardCycle') {
    if (behindGoal && carrierCrowd <= 1) return { next: 'behindNet', reason: 'cycle->behindNet' };
    if (atPoint || lowCollapse >= 2) return { next: 'lowToHigh', reason: 'cycle->lowToHigh' };
    if (weakSideOpen && carrierX > 66 && carrierX < 84) return { next: 'crossIceLateral', reason: 'cycle->crossIce' };
    return null;
  }
  if (current === 'lowToHigh') {
    if (weakSideOpen && atPoint) return { next: 'crossIceLateral', reason: 'point->crossIce' };
    if (carrierX > 76 && onBoards) return { next: 'boardCycle', reason: 'point->cycle' };
    return null;
  }
  if (current === 'halfWallSlot') {
    if (slotCongestion >= 2 && lowCollapse >= 2) return { next: 'lowToHigh', reason: 'wall->lowToHigh' };
    if (behindGoal) return { next: 'behindNet', reason: 'wall->behindNet' };
    if (carrierCrowd >= 2 && onBoards) return { next: 'boardCycle', reason: 'wall->cycle' };
    return null;
  }
  if (current === 'behindNet') {
    if (carrierX < 82 && absY < 16) return { next: 'halfWallSlot', reason: 'behindNet->slot' };
    if (atPoint) return { next: 'lowToHigh', reason: 'behindNet->point' };
    return null;
  }
  if (current === 'crossIceLateral') {
    if (slotCongestion >= 2 && carrierCrowd >= 2) return { next: 'extendedReset', reason: 'crossIce->reset' };
    return null;
  }
  if (current === 'extendedReset') {
    if (atPoint) return { next: 'lowToHigh', reason: 'reset->lowToHigh' };
    if (onBoards) return { next: 'boardCycle', reason: 'reset->cycle' };
    return { next: 'halfWallSlot', reason: 'reset->halfWall' };
  }
  return null;
}

/** Dev-only session pattern frequency tracker for tuning and ?debugAI=1 inspection. */
const observedCounts: Record<OffensivePatternId, number> = {
  boardCycle: 0, lowToHigh: 0, rushTransition: 0, halfWallSlot: 0,
  behindNet: 0, reboundBroken: 0, crossIceLateral: 0, extendedReset: 0,
};

export function recordObservedPattern(p: OffensivePatternId): void {
  observedCounts[p]++;
}

export function getObservedPatternCounts(): Readonly<Record<OffensivePatternId, number>> {
  return observedCounts;
}
