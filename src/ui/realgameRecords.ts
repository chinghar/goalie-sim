import type { InputFrame } from '../sim/input';
import type { Outcome } from '../realgames/segment';

/** One attempt at a segment. */
export interface Run { mine: Outcome[]; logs: InputFrame[][]; done: boolean; device: string; heightFt: number }
/** The player's attempts at one segment and mode, kept in this browser only. `started` is the turn begun but not finished. */
export interface SegRecord { first: Run | null; best: Run | null; current: Run | null; started: number | null }

const KEY = 'goalie-sim-realgames';
const empty = (): SegRecord => ({ first: null, best: null, current: null, started: null });

function loadAll(): Record<string, SegRecord> {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '{}') as unknown;
    return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, SegRecord>) : {};
  } catch {
    return {};
  }
}

/** Records saved this visit: the source of truth when storage is blocked or full. */
const cache = new Map<string, SegRecord>();
export const clearSegCache = (): void => cache.clear();

/** Record for key `${segmentId}|${mode}`; corrupt or blocked storage gives an empty record. */
export function loadSeg(key: string): SegRecord {
  const c = cache.get(key);
  if (c) return c;
  const r = loadAll()[key];
  return r && typeof r === 'object' ? { ...empty(), ...r } : empty();
}

/** Keys sit in the blob oldest-save first (a save moves its key to the end); a full quota drops the older half and retries once. */
export function saveSeg(key: string, r: SegRecord): void {
  cache.set(key, r);
  const all = loadAll();
  delete all[key];
  all[key] = r;
  const write = (): void => localStorage.setItem(KEY, JSON.stringify(all));
  try {
    write();
  } catch {
    try {
      const old = Object.keys(all).filter((k) => k !== key);
      for (const k of old.slice(0, Math.max(1, Math.ceil(old.length / 2)))) delete all[k];
      write();
    } catch {
      // Storage blocked: the run lasts for this visit only.
    }
  }
}

/** A run left mid-way (reload or leaving) is discarded: no penalty. */
export function settleAbandoned(r: SegRecord): SegRecord {
  return r.started === null ? r : { ...r, current: null, started: null };
}

/** Closes the current run: it is the first if none, the best if it scores higher. Only the best keeps its input logs. */
export function finishRun(r: SegRecord, run: Run, score: (m: Outcome[]) => number): SegRecord {
  return {
    first: r.first ?? { ...run, logs: [] },
    best: !r.best || score(run.mine) > score(r.best.mine) ? run : r.best,
    current: null,
    started: null,
  };
}
