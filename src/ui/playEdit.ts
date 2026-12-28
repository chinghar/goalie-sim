// Editing helpers for plays: share links, mirror, remix, adding and removing skaters, saved plays.
import { SHOT_TYPES, PUCK_MOTIONS, type PuckMotion, type ShotType } from '../sim/config';
import type { ShotSetup } from './store';
import { PLAY_LIMITS, validatePlay, type Play, type PlayEvent, type Team } from '../sim/play';

/** Shot fields that travel with a shared play (the rest of the shot setup stays the viewer's own). */
export interface SharedShot {
  shotType: ShotType | null;
  speedMph: number | null;
  target: { y: number; z: number } | null;
  puckMotion: PuckMotion | null;
}
export interface Shared {
  play: Play;
  shot: SharedShot;
  seed: number | null;
}

const MAX_HASH = 20000;

export function toBase64Url(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function fromBase64Url(s: string): string {
  const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/'));
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}

/** URL hash (without '#') for a play and its shot fields. */
export function encodeShare(s: Shared): string {
  return 's=' + toBase64Url(JSON.stringify({ v: 1, play: s.play, shot: s.shot, seed: s.seed }));
}

/** Play-only iframe snippet for a shared scenario URL. */
export function embedSnippet(url: string): string {
  const src = url.replace(/&/g, '&amp;').replace(/"/g, '&quot;');
  return `<iframe src="${src}" width="800" height="500" style="border:0" allowfullscreen loading="lazy" title="Goalie Sim"></iframe>`;
}

const finite = (v: unknown, lo: number, hi: number): v is number => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi;

/** Read a share hash. Returns null when the hash holds no share, or an error message when it is broken. */
export function decodeShare(hash: string): Shared | string | null {
  const h = hash.startsWith('#') ? hash.slice(1) : hash;
  if (!h.startsWith('s=')) return null;
  if (h.length > MAX_HASH) return 'the link is too long';
  let raw: unknown;
  try { raw = JSON.parse(fromBase64Url(h.slice(2))); } catch { return 'the link is damaged'; }
  if (!raw || typeof raw !== 'object' || (raw as { v?: unknown }).v !== 1) return 'unknown link version';
  const r = raw as { play?: unknown; shot?: Record<string, unknown>; seed?: unknown };
  const play = validatePlay(r.play);
  if (typeof play === 'string') return `the play is invalid: ${play}`;
  const sh = r.shot ?? {};
  const t = sh.target as { y?: unknown; z?: unknown } | null | undefined;
  return {
    play,
    shot: {
      shotType: SHOT_TYPES.includes(sh.shotType as ShotType) ? (sh.shotType as ShotType) : null,
      speedMph: finite(sh.speedMph, 20, 120) ? sh.speedMph : null,
      target: t && finite(t.y, -4, 4) && finite(t.z, 0, 5) ? { y: t.y, z: t.z } : null,
      puckMotion: PUCK_MOTIONS.includes(sh.puckMotion as PuckMotion) ? (sh.puckMotion as PuckMotion) : null,
    },
    seed: finite(r.seed, 0, 4294967295) ? Math.floor(r.seed) : null,
  };
}

/** Flip the play across the ice (y to -y). */
export function mirrorPlay(p: Play): Play {
  const q = structuredClone(p);
  for (const s of q.skaters) for (const w of s.path) w.y = w.y === 0 ? 0 : -w.y;
  for (const e of q.events) if (e.kind === 'deke') e.dy = -e.dy;
  if (q.shooter.tendency === 'gloveHigh') q.shooter.tendency = 'blockerHigh';
  else if (q.shooter.tendency === 'blockerHigh') q.shooter.tendency = 'gloveHigh';
  return q;
}

const round1 = (v: number) => Math.round(v * 10) / 10;

/**
 * A variation of the play: waypoints move up to `pos` ft and events up to `time` s (at least 2 ft and 0.15 s),
 * and half the time it is mirrored. `rand` returns 0..1.
 */
export function remixPlay(p: Play, rand: () => number): Play {
  const pos = Math.max(2, p.random.pos), time = Math.max(0.15, p.random.time);
  let q = structuredClone(p);
  for (const s of q.skaters) {
    for (const w of s.path) {
      w.x = round1(Math.min(97, Math.max(-97, w.x + (rand() * 2 - 1) * pos)));
      w.y = round1(Math.min(40, Math.max(-40, w.y + (rand() * 2 - 1) * pos)));
    }
  }
  for (const e of q.events) e.t = round1(Math.max(0, e.t + (rand() * 2 - 1) * time));
  if (rand() < 0.5) q = mirrorPlay(q);
  q.name = p.name.endsWith(' (remix)') ? p.name : `${p.name} (remix)`.slice(0, PLAY_LIMITS.nameLength);
  return q;
}

function nextId(p: Play, team: Team): string {
  const prefix = team === 'att' ? 'A' : 'D';
  for (let i = 1; ; i++) if (!p.skaters.some((s) => s.id === `${prefix}${i}`)) return `${prefix}${i}`;
}

/** Add a skater (attackers near the slot, defenders in front of the net). Null when the play is full. */
export function addSkater(p: Play, team: Team): Play | null {
  if (p.skaters.length >= PLAY_LIMITS.skaters) return null;
  const q = structuredClone(p);
  const k = q.skaters.filter((s) => s.team === team).length;
  const y = (k % 2 ? 1 : -1) * (6 + 4 * k);
  q.skaters.push(team === 'att'
    ? { id: nextId(q, 'att'), team: 'att', path: [{ x: 66, y, t: 0 }] }
    : { id: nextId(q, 'def'), team: 'def', job: 'path', path: [{ x: 78, y: y / 2, t: 0 }] });
  return q;
}

/** Remove a skater and the events that name it. Null if that would leave no attacker. */
export function removeSkater(p: Play, id: string): Play | null {
  const q = structuredClone(p);
  const gone = q.skaters.find((s) => s.id === id);
  if (!gone) return q;
  q.skaters = q.skaters.filter((s) => s.id !== id);
  const att = q.skaters.filter((s) => s.team === 'att');
  if (att.length === 0) return null;
  const first = att[0]!.id;
  if (q.carrier === id) q.carrier = first;
  q.events = q.events.flatMap((e): PlayEvent[] => {
    if (e.kind === 'pass') return e.from === id || e.to === id ? [] : [e];
    if (e.kind === 'shot') {
      const by = e.by === id ? first : e.by;
      return [{ ...e, by, passTo: e.passTo === id || e.passTo === by ? null : e.passTo }];
    }
    return e.by === id ? [] : [e];
  });
  return q;
}

export interface Grab { id: string; /** Waypoint, or -1 for the skater itself. */ k: number; x: number; y: number }

/** What a finger at (x, y) is after: the nearest thing within `reach` ft. The selected skater wins a close call. */
export function nearestGrab(grabs: readonly Grab[], x: number, y: number, reach: number, sel: string | null): Grab | null {
  let best: Grab | null = null, bestD = reach;
  for (const g of grabs) {
    const d = Math.hypot(g.x - x, g.y - y);
    if (d > reach) continue;
    const score = g.id === sel ? d * 0.6 : d;
    if (!best || score < bestD) { best = g; bestD = score; }
  }
  return best;
}

/** One step back: the play as it was, and the shot setup if the edit changed that too. */
export interface PlayStep { play: Play; setup?: ShotSetup }
export interface PlayHistory { past: PlayStep[]; future: PlayStep[] }
const MAX_STEPS = 100;

export function pushStep(h: PlayHistory, before: PlayStep): PlayHistory {
  return { past: [...h.past.slice(1 - MAX_STEPS), before], future: [] };
}

/** An empty play: one attacker who skates in and shoots. */
export function blankPlay(): Play {
  return {
    name: 'New play',
    carrier: 'A1',
    skaters: [{ id: 'A1', team: 'att', path: [{ x: 50, y: -10, t: 0 }, { x: 70, y: -6, t: 1.5 }] }],
    events: [{ kind: 'shot', t: 1.6, by: 'A1' }],
    shooter: { skill: 3, tendency: 'mixed' },
    random: { pos: 0, time: 0 },
  };
}

// Saved plays, on this device only.
const SAVED_KEY = 'goalie-sim-plays';
const MAX_SAVED = 50;

export function loadSaved(): Play[] {
  try {
    const raw = JSON.parse(localStorage.getItem(SAVED_KEY) ?? '[]') as unknown;
    if (!Array.isArray(raw)) return [];
    return raw.map((r) => validatePlay(r)).filter((v): v is Play => typeof v !== 'string');
  } catch {
    return [];
  }
}

/** Save under the play's name (replacing one with the same name). Returns false if storage failed. */
export function savePlay(p: Play): boolean {
  const list = loadSaved().filter((s) => s.name !== p.name);
  list.unshift(p);
  try {
    localStorage.setItem(SAVED_KEY, JSON.stringify(list.slice(0, MAX_SAVED)));
    return true;
  } catch {
    return false;
  }
}

export function deleteSaved(name: string): void {
  try {
    localStorage.setItem(SAVED_KEY, JSON.stringify(loadSaved().filter((s) => s.name !== name)));
  } catch { /* storage unavailable: nothing to delete */ }
}
