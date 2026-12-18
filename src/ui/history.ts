// Shot history in the browser's localStorage. No backend: it stays on this device until cleared.

import type { ShotRecord } from './stats';

const KEY = 'goalie-sim-history';
const MAX = 5000; // oldest records drop off past this
const SESSION_GAP_MS = 30 * 60 * 1000; // a new session starts after 30 minutes without a shot

let cache: ShotRecord[] | null = null;

export function loadHistory(): ShotRecord[] {
  if (cache) return cache;
  try {
    const raw = localStorage.getItem(KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    cache = Array.isArray(parsed) ? (parsed as ShotRecord[]) : [];
  } catch {
    cache = [];
  }
  return cache;
}

/** Session id for a shot finishing at `now`: continues the last session unless 30 minutes have passed. */
export function sessionFor(now: number): string {
  const h = loadHistory();
  const last = h.length > 0 ? h[h.length - 1] : null;
  return last && now - last.t <= SESSION_GAP_MS ? last.session : now.toString(36);
}

export function addRecord(r: ShotRecord): void {
  const h = loadHistory();
  h.push(r);
  if (h.length > MAX) h.splice(0, h.length - MAX);
  save(h);
}

export function clearHistory(): void {
  cache = [];
  save(cache);
}

function save(h: ShotRecord[]): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(h));
  } catch {
    // Storage full or blocked (private mode): keep the in-memory copy for this visit.
  }
}

/** Offer `text` as a file download. */
export function download(name: string, text: string, type: string): void {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
