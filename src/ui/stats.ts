// Shot records and the numbers built from them. Pure functions: no storage, no React.

import type { Analysis, Read, Reason } from '../sim/analysis';
import { DEFAULT_CONFIG, DIFFICULTIES, NET, type Catches, type Difficulty, type PresetId, type PuckMotion, type ShotType, type Traffic } from '../sim/config';
import type { Scenario } from '../sim/scenario';
import type { Outcome, ShotResult } from '../sim/sim';

/** One shot faced, as kept in the browser's history. */
export interface ShotRecord {
  /** Milliseconds since 1970 when the shot finished. */
  t: number;
  session: string;
  /** Mode or drill the shot came from. */
  mode: string;
  preset: PresetId;
  difficulty: Difficulty;
  seed: number;
  scenario: Scenario;
  outcome: Outcome;
  shotType: ShotType;
  traffic: Traffic;
  puckMotion: PuckMotion;
  oneTimer: boolean;
  speedMph: number;
  distanceFt: number;
  angleDeg: number;
  netY: number | null;
  netZ: number | null;
  xg: number;
  /** First reaction in ms (sim time, input lag removed), or null if none. */
  reactionMs: number | null;
  /** Game speed when played (1, 0.5, 0.25). Reaction trends use full-speed shots only. */
  timeScale: number;
  coverage: number;
  angleErr: number;
  depthErr: number;
  anticipation: number;
  read: Read;
  late: boolean;
  reason: Reason | null;
  /** 2: `reason` tells rebounds, tips and the glove key apart. Older records blamed those on the goalie's move. */
  reasonV?: 2;
  rebound: boolean;
}

export function makeRecord(o: {
  t: number; session: string; mode: string; seed: number; scenario: Scenario; result: ShotResult; analysis: Analysis; lagMs: number; timeScale: number;
}): ShotRecord {
  const r = o.result, a = o.analysis;
  const reactionMs = r.reactionTicks === null ? null : Math.max(0, Math.round((r.reactionTicks / 240) * 1000 - o.lagMs * o.timeScale));
  return {
    t: o.t, session: o.session, mode: o.mode, preset: o.scenario.preset, difficulty: o.scenario.difficulty, seed: o.seed, scenario: o.scenario,
    outcome: r.outcome, shotType: r.shotType, traffic: r.traffic, puckMotion: r.puckMotion, oneTimer: r.oneTimer,
    speedMph: r.speedMph, distanceFt: r.distanceFt, angleDeg: r.angleDeg, netY: r.netY, netZ: r.netZ, xg: r.xg,
    reactionMs, timeScale: o.timeScale, coverage: a.coverage, angleErr: a.positioning.angleErr, depthErr: a.positioning.depthErr,
    anticipation: a.anticipation, read: a.read, late: a.late, reason: a.reason, reasonV: 2, rebound: r.rebound,
  };
}

// Net zones: columns glove side / center / blocker side, rows low / middle / high.
export const ZONE_COLS = ['Glove side', 'Center', 'Blocker side'] as const;
export const ZONE_ROWS = ['Low', 'Middle', 'High'] as const;
const COL_EDGE = 1; // ft from center
const ROW_EDGES = [1.2, 2.6] as const; // ft above the ice

/** Zone index row * 3 + col, or null if the shot was not headed inside the opening. Column 0 is the glove side, whichever hand it is on. */
export function zoneOf(y: number | null, z: number | null, catches: Catches = 'L'): number | null {
  if (y === null || z === null || Math.abs(y) >= NET.halfWidth || z >= NET.height || z < 0) return null;
  const side = sideOf(y, catches), col = side === 'glove' ? 0 : side === 'blocker' ? 2 : 1;
  const row = z < ROW_EDGES[0] ? 0 : z < ROW_EDGES[1] ? 1 : 2;
  return row * 3 + col;
}

export type Side = 'glove' | 'blocker' | 'center';
export function sideOf(y: number | null, catches: Catches = 'L'): Side | null {
  if (y === null) return null;
  const toStick = catches === 'R' ? -y : y;
  return toStick < -COL_EDGE ? 'glove' : toStick > COL_EDGE ? 'blocker' : 'center';
}

export type DistanceBand = 'close' | 'mid' | 'far';
export const DISTANCE_LABEL: Record<DistanceBand, string> = { close: 'Under 15 ft', mid: '15 to 30 ft', far: 'Over 30 ft' };
export function distanceBand(ft: number): DistanceBand {
  return ft < 15 ? 'close' : ft <= 30 ? 'mid' : 'far';
}

export const onNet = (r: ShotRecord): boolean => r.outcome === 'save' || r.outcome === 'goal';

export interface Summary {
  shots: number;
  onNet: number;
  saves: number;
  goals: number;
  /** Saves / shots on net, or null with no shots on net. */
  svPct: number | null;
  xg: number;
  /** Goals saved above expected: expected goals minus goals allowed. */
  gsax: number;
  /** Mean first-reaction ms over full-speed shots that had one, or null. */
  reactionMs: number | null;
  anticipation: number | null;
  readPct: number | null;
}

export function summarize(rs: readonly ShotRecord[]): Summary {
  let on = 0, saves = 0, goals = 0, xg = 0, rSum = 0, rN = 0, aSum = 0, readOk = 0, readN = 0;
  for (const r of rs) {
    if (r.outcome === 'save') { saves++; on++; }
    else if (r.outcome === 'goal') { goals++; on++; }
    xg += r.xg;
    if (r.reactionMs !== null && r.timeScale === 1) { rSum += r.reactionMs; rN++; }
    aSum += r.anticipation;
    if (r.read !== 'none') { readN++; if (r.read === 'correct') readOk++; }
  }
  return {
    shots: rs.length, onNet: on, saves, goals,
    svPct: on > 0 ? saves / on : null,
    xg, gsax: xg - goals,
    reactionMs: rN > 0 ? rSum / rN : null,
    anticipation: rs.length > 0 ? aSum / rs.length : null,
    readPct: readN > 0 ? readOk / readN : null,
  };
}

/** Summaries keyed by `key(record)`; records with a null key are left out. Keys keep first-seen order. */
export function groupBy<K extends string | number>(rs: readonly ShotRecord[], key: (r: ShotRecord) => K | null): Map<K, Summary> {
  const groups = new Map<K, ShotRecord[]>();
  for (const r of rs) {
    const k = key(r);
    if (k === null) continue;
    const g = groups.get(k);
    if (g) g.push(r); else groups.set(k, [r]);
  }
  const out = new Map<K, Summary>();
  for (const [k, g] of groups) out.set(k, summarize(g));
  return out;
}

/** Why the latest goals went in, most common first. Older records, with less exact reasons, are left out. */
export function goalReasons(rs: readonly ShotRecord[], latest = 50): [Reason, number][] {
  const by = new Map<Reason, number>();
  for (const r of rs.filter((x) => x.reason !== null && x.reasonV === 2).slice(-latest)) by.set(r.reason!, (by.get(r.reason!) ?? 0) + 1);
  return [...by].sort((a, b) => b[1] - a[1]);
}

export interface LevelOffer { from: Difficulty; to: Difficulty; saves: number; harder: boolean }

/**
 * Another difficulty to offer after the latest shot, or null. It looks at the free play shots since the difficulty last
 * changed, and only when a full set of shots on net has just ended, so it asks once per set.
 */
export function levelOffer(rs: readonly ShotRecord[]): LevelOffer | null {
  const last = rs[rs.length - 1], L = DEFAULT_CONFIG.levelOffer;
  if (!last || last.mode !== 'free' || !onNet(last)) return null;
  const run: ShotRecord[] = [];
  for (let i = rs.length - 1; i >= 0; i--) {
    if (rs[i].mode !== 'free') continue;
    if (rs[i].difficulty !== last.difficulty) break;
    if (onNet(rs[i])) run.push(rs[i]);
  }
  if (run.length % L.every !== 0) return null;
  const saves = run.slice(0, L.every).filter((r) => r.outcome === 'save').length;
  const step = saves <= L.easier ? -1 : saves >= L.harder ? 1 : 0;
  const to = DIFFICULTIES[DIFFICULTIES.indexOf(last.difficulty) + step];
  return step === 0 || !to ? null : { from: last.difficulty, to, saves, harder: step > 0 };
}

export interface SessionSummary extends Summary {
  id: string;
  start: number;
}

/** Sessions in time order, oldest first. */
export function sessions(rs: readonly ShotRecord[]): SessionSummary[] {
  const by = new Map<string, ShotRecord[]>();
  for (const r of rs) {
    const g = by.get(r.session);
    if (g) g.push(r); else by.set(r.session, [r]);
  }
  return [...by.entries()]
    .map(([id, g]) => ({ id, start: Math.min(...g.map((r) => r.t)), ...summarize(g) }))
    .sort((a, b) => a.start - b.start);
}

const CSV_FIELDS = [
  't', 'session', 'mode', 'preset', 'difficulty', 'seed', 'outcome', 'shotType', 'traffic', 'puckMotion', 'oneTimer', 'speedMph',
  'distanceFt', 'angleDeg', 'netY', 'netZ', 'xg', 'reactionMs', 'timeScale', 'coverage', 'angleErr', 'depthErr', 'anticipation',
  'read', 'late', 'reason', 'rebound',
] as const satisfies readonly (keyof ShotRecord)[];

export function toCSV(rs: readonly ShotRecord[]): string {
  const cell = (v: unknown): string => {
    if (v === null || v === undefined) return '';
    const s = typeof v === 'number' ? String(Math.round(v * 1000) / 1000) : String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const lines = [CSV_FIELDS.join(',')];
  for (const r of rs) lines.push(CSV_FIELDS.map((f) => (f === 't' ? new Date(r.t).toISOString() : cell(r[f]))).join(','));
  return lines.join('\n') + '\n';
}
