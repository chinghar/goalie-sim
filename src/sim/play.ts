// Scripted plays: skaters on timed paths, passes, dekes, fakes, defenders with jobs, and one shot.
// A play compiles (once, from the seed) into per-tick tracks up to the release; the sim reads them.
import { DT, RINK, TICK_HZ, type ShotType, type SimConfig } from './config';
import { clamp } from './math';
import { nextFloat, range, type Rng } from './rng';
import { followSkate, GAIT_FIELDS, newSkate, setMoving, writeGait } from './skate';

export type Team = 'att' | 'def';
/** What a defender does: follow its path, block the shot, cover the passing lane, or stand in front of the net. */
export type DefenderJob = 'path' | 'block' | 'lane' | 'netFront';
export const DEFENDER_JOBS: readonly DefenderJob[] = ['path', 'block', 'lane', 'netFront'];
/** Where a shooter likes to shoot, from the goalie's view: glove is the goalie's left (-y). */
export type Tendency = 'mixed' | 'gloveHigh' | 'blockerHigh' | 'low' | 'fiveHole' | 'farSide';
export const TENDENCIES: readonly Tendency[] = ['mixed', 'gloveHigh', 'blockerHigh', 'low', 'fiveHole', 'farSide'];

/** Position (sim feet) at a time (seconds from the play start). */
export interface Waypoint { x: number; y: number; t: number }

export interface PlaySkater {
  id: string;
  team: Team;
  hand?: 'L' | 'R' | null;
  /** At least one waypoint, times ascending. The skater holds at the last one. */
  path: Waypoint[];
  /** Defenders only. Default 'path'. Other jobs skate from the first waypoint to a spot found from the play. */
  job?: DefenderJob;
  /** Attackers only: goes to a loose puck after a save and shoots it. */
  rebound?: boolean;
}

export type PlayEvent =
  | { kind: 'pass'; t: number; from: string; to: string }
  /** The carrier pulls the puck sideways by dy (ft across the ice). Happens with probability `chance` (default 1). */
  | { kind: 'deke'; t: number; by: string; dy: number; chance?: number }
  /** A shot fake: the shooter starts a windup and stops. */
  | { kind: 'fake'; t: number; by: string; chance?: number }
  /** The shot. With passTo, it is a pass-or-shoot choice: pass with probability passChance (less if the lane is covered). */
  | { kind: 'shot'; t: number; by: string; passTo?: string | null; passChance?: number };

export interface Play {
  name: string;
  /** Who has the puck at the start. */
  carrier: string;
  skaters: PlaySkater[];
  /** Exactly one 'shot' event. Other events are moved before it. */
  events: PlayEvent[];
  shooter: { skill: number; tendency: Tendency };
  /** Randomization ranges: each waypoint moves up to `pos` ft, each event up to `time` s, from the seed. */
  random: { pos: number; time: number };
}

export interface CompiledPlay {
  n: number;
  ids: string[];
  teams: Team[];
  hands: ('L' | 'R')[];
  rebound: boolean[];
  shooter: number;
  releaseTick: number;
  /** Per tick (0..releaseTick) and skater: x, y, face cos, face sin at index (tick * n + i) * 4. */
  track: Float64Array;
  /** Per tick and skater: how the legs made that movement (writeGait in skate.ts), at index (tick * n + i) * GAIT_FIELDS. */
  gait: Float32Array;
  /** Puck x, y per tick (0..releaseTick). */
  puck: Float64Array;
  /** Skater holding the puck per tick, -1 while a pass slides. */
  holder: Int8Array;
  passes: { tick: number; who: number }[];
  /** The shooter's fake windups, in ticks. */
  fakes: { t0: number; t1: number }[];
  oneTimer: boolean;
  /** Pass-or-shoot: whether the play passed (null if the shot had no choice) and whether a defender covered the lane. */
  passed: boolean | null;
  covered: boolean;
  type: ShotType;
  release: { x: number; y: number };
  /** Optional NHL possession scenario tag (e.g. 'twoOnOne', 'crossCrease', 'wraparound'). */
  scenario?: string;
  /** Optional shot style tag (e.g. 'quickRelease', 'point', 'highSlot', 'sharpAngle', 'wraparound'). */
  shotStyle?: string;
  /** Optional possession outcome hint if disrupted before a clean shot (e.g. 'intercepted'). */
  intercepted?: boolean;
  /** Optional forced traffic hint from the possession scenario (e.g. 'deflection', 'screen'). */
  trafficHint?: 'screen' | 'tip' | 'deflection';
  /** Optional target height bias (e.g. low pad rebound shot in a scramble scenario). */
  lowReboundBias?: boolean;
  /** Optional NHL offensive pattern telemetry for dev debug overlay (?debugAI=1). */
  initialPattern?: string;
  finalPattern?: string;
  patternTransitions?: number;
  lastDecision?: string;
}

// ---------------------------------------------------------------------------------------------
// Validation: plays arrive from share links and imported files.

export const PLAY_LIMITS = { skaters: 10, waypoints: 24, events: 24, seconds: 20, idLength: 8, nameLength: 60 } as const;
const L = PLAY_LIMITS;

function num(v: unknown, lo: number, hi: number): v is number {
  return typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi;
}
function str(v: unknown, max: number): v is string {
  return typeof v === 'string' && v.length > 0 && v.length <= max;
}

/** Check untrusted data. Returns the play (copied, with only known fields) or an error message. */
export function validatePlay(raw: unknown): Play | string {
  if (!raw || typeof raw !== 'object') return 'not an object';
  const p = raw as Record<string, unknown>;
  const name = typeof p.name === 'string' ? p.name.slice(0, L.nameLength) : 'Play';
  if (!Array.isArray(p.skaters) || p.skaters.length < 1 || p.skaters.length > L.skaters) return `1 to ${L.skaters} skaters`;
  const skaters: PlaySkater[] = [];
  const ids = new Set<string>();
  for (const s of p.skaters as unknown[]) {
    if (!s || typeof s !== 'object') return 'bad skater';
    const k = s as Record<string, unknown>;
    if (!str(k.id, L.idLength) || ids.has(k.id)) return 'skater ids must be unique, 1-8 characters';
    if (k.team !== 'att' && k.team !== 'def') return `skater ${k.id}: team must be att or def`;
    if (!Array.isArray(k.path) || k.path.length < 1 || k.path.length > L.waypoints) return `skater ${k.id}: 1 to ${L.waypoints} waypoints`;
    const path: Waypoint[] = [];
    let last = -1;
    for (const w of k.path as unknown[]) {
      const q = (w ?? {}) as Record<string, unknown>;
      if (!num(q.x, -RINK.halfLength, RINK.halfLength) || !num(q.y, -RINK.halfWidth, RINK.halfWidth) || !num(q.t, 0, L.seconds)) return `skater ${k.id}: waypoint out of range`;
      if (q.t < last) return `skater ${k.id}: waypoint times must go up`;
      last = q.t;
      path.push({ x: q.x, y: q.y, t: q.t });
    }
    const hand = k.hand === 'L' || k.hand === 'R' ? k.hand : null;
    const job = DEFENDER_JOBS.includes(k.job as DefenderJob) ? (k.job as DefenderJob) : 'path';
    ids.add(k.id);
    skaters.push(k.team === 'def' ? { id: k.id, team: 'def', hand, path, job } : { id: k.id, team: 'att', hand, path, rebound: k.rebound === true });
  }
  const att = (id: unknown) => typeof id === 'string' && skaters.some((s) => s.id === id && s.team === 'att');
  if (!att(p.carrier)) return 'carrier must be an attacker';
  if (!Array.isArray(p.events) || p.events.length < 1 || p.events.length > L.events) return `1 to ${L.events} events`;
  const events: PlayEvent[] = [];
  for (const e of p.events as unknown[]) {
    const v = (e ?? {}) as Record<string, unknown>;
    if (!num(v.t, 0, L.seconds)) return 'event time out of range';
    const chance = num(v.chance, 0, 1) ? v.chance : undefined;
    if (v.kind === 'pass' && att(v.from) && att(v.to) && v.from !== v.to) events.push({ kind: 'pass', t: v.t, from: v.from as string, to: v.to as string });
    else if (v.kind === 'deke' && att(v.by) && num(v.dy, -8, 8)) events.push({ kind: 'deke', t: v.t, by: v.by as string, dy: v.dy, chance });
    else if (v.kind === 'fake' && att(v.by)) events.push({ kind: 'fake', t: v.t, by: v.by as string, chance });
    else if (v.kind === 'shot' && att(v.by)) {
      const passTo = att(v.passTo) && v.passTo !== v.by ? (v.passTo as string) : null;
      events.push({ kind: 'shot', t: v.t, by: v.by as string, passTo, passChance: num(v.passChance, 0, 1) ? v.passChance : 0.5 });
    } else return `bad ${typeof v.kind === 'string' ? v.kind : ''} event`;
  }
  if (events.filter((e) => e.kind === 'shot').length !== 1) return 'exactly one shot event';
  const sh = (p.shooter ?? {}) as Record<string, unknown>;
  const rd = (p.random ?? {}) as Record<string, unknown>;
  return {
    name,
    carrier: p.carrier as string,
    skaters,
    events,
    shooter: {
      skill: num(sh.skill, 1, 5) ? Math.round(sh.skill) : 3,
      tendency: TENDENCIES.includes(sh.tendency as Tendency) ? (sh.tendency as Tendency) : 'mixed',
    },
    random: { pos: num(rd.pos, 0, 10) ? rd.pos : 0, time: num(rd.time, 0, 2) ? rd.time : 0 },
  };
}

// ---------------------------------------------------------------------------------------------
// Compile.

function pathAt(path: Waypoint[], t: number, out: Float64Array): void {
  const first = path[0]!;
  if (t <= first.t) { out[0] = first.x; out[1] = first.y; return; }
  for (let k = 1; k < path.length; k++) {
    const b = path[k]!;
    if (t <= b.t) {
      const a = path[k - 1]!;
      const f = b.t > a.t ? (t - a.t) / (b.t - a.t) : 1;
      out[0] = a.x + (b.x - a.x) * f; out[1] = a.y + (b.y - a.y) * f;
      return;
    }
  }
  const l = path[path.length - 1]!;
  out[0] = l.x; out[1] = l.y;
}

/** Turn the facing at `prev` toward (dx, dy) by fraction k and write it at o. */
function turnToward(track: Float64Array, o: number, prev: number, dx: number, dy: number, k: number): void {
  const l = Math.sqrt(dx * dx + dy * dy);
  let fc = track[prev + 2]!, fs = track[prev + 3]!;
  if (l > 1e-9) {
    fc += (dx / l - fc) * k; fs += (dy / l - fs) * k;
    const m = Math.sqrt(fc * fc + fs * fs);
    if (m > 1e-9) { fc /= m; fs /= m; } else { fc = dx / l; fs = dy / l; }
  }
  track[o + 2] = fc; track[o + 3] = fs;
}

/** Distance from (px, py) to the segment a-b. */
export function segDist(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax, dy = by - ay;
  const l2 = dx * dx + dy * dy;
  const f = l2 > 0 ? clamp(((px - ax) * dx + (py - ay) * dy) / l2, 0, 1) : 0;
  const ex = ax + dx * f - px, ey = ay + dy * f - py;
  return Math.sqrt(ex * ex + ey * ey);
}

/** Move (x, y) toward (tx, ty) by at most `step`. */
function approach(x: number, y: number, tx: number, ty: number, step: number, out: Float64Array): void {
  const dx = tx - x, dy = ty - y;
  const l = Math.sqrt(dx * dx + dy * dy);
  if (l <= step) { out[0] = tx; out[1] = ty; return; }
  out[0] = x + (dx / l) * step; out[1] = y + (dy / l) * step;
}

/** Round off the corners of a scripted path: nobody changes speed or direction from one tick to the next. */
function soften(tr: Float64Array, n: number, i: number, ticks: number, half: number): void {
  const sum = new Float64Array(ticks + 1);
  for (let pass = 0; pass < 2; pass++) for (let c = 0; c < 2; c++) {
    let s = 0;
    for (let t = 0; t < ticks; t++) { s += tr[(t * n + i) * 4 + c]!; sum[t + 1] = s; }
    for (let t = 0; t < ticks; t++) {
      const h = Math.min(half, t, ticks - 1 - t); // the ends stay where they are
      tr[(t * n + i) * 4 + c] = (sum[t + h + 1]! - sum[t - h]!) / (2 * h + 1);
    }
  }
}

interface Slide { x0: number; y0: number; t0: number; t1: number; to: number }

/**
 * Compile a validated play. Draws from `rng` in a fixed order: per skater (hand, then x and y per waypoint),
 * per event (time, chance), then the shot type and the block jitter.
 */
export function compilePlay(cfg: SimConfig, play: Play, rng: Rng, typeOverride: ShotType | null): CompiledPlay {
  const P = cfg.play;
  const gx = RINK.goalLineX;
  const n = play.skaters.length;
  const index = new Map(play.skaters.map((s, i) => [s.id, i] as const));
  const ix = (id: string) => index.get(id) ?? -1;

  // 1. Random draws.
  const hands = play.skaters.map((s) => { const u = nextFloat(rng); return s.hand ?? (u < 0.6 ? 'L' : 'R'); });
  const rp = play.random.pos, rt = play.random.time;
  const paths = play.skaters.map((s) => s.path.map((w) => ({
    x: clamp(w.x + range(rng, -rp, rp), -RINK.halfLength + 2, RINK.halfLength - 2),
    y: clamp(w.y + range(rng, -rp, rp), -RINK.halfWidth + 2, RINK.halfWidth - 2),
    t: w.t,
  })));
  const drawn = play.events.map((e) => ({ e, t: Math.max(0, e.t + range(rng, -rt, rt)), u: nextFloat(rng) }));
  const rType = nextFloat(rng);
  const rBlock = nextFloat(rng) * 2 - 1;

  const shotD = drawn.find((d) => d.e.kind === 'shot')!;
  const shotEv = shotD.e as Extract<PlayEvent, { kind: 'shot' }>;
  shotD.t = Math.max(shotD.t, P.minShotSeconds);
  const evs = drawn.filter((d) => d !== shotD).map((d) => ({ ...d, t: Math.min(d.t, shotD.t - 0.05) }));
  evs.push(shotD);
  evs.sort((a, b) => a.t - b.t);
  const shotTick = Math.round(shotD.t * TICK_HZ);
  const H = shotTick + Math.round(3 * TICK_HZ); // room for a pass made at the shot to arrive
  const tr = new Float64Array((H + 1) * n * 4);
  const tmp = new Float64Array(2);
  const at = (tick: number, i: number) => (tick * n + i) * 4;
  const byIdx = ix(shotEv.by), toIdx = shotEv.passTo ? ix(shotEv.passTo) : -1;

  const softTicks = Math.round(cfg.skating.softSeconds * TICK_HZ);
  // 2. Attackers: positions from the path, facing their heading (or the net when slow or about to shoot).
  const windupFrom = shotTick - Math.round(0.6 * TICK_HZ);
  for (let i = 0; i < n; i++) {
    if (play.skaters[i]!.team !== 'att') continue;
    for (let t = 0; t <= H; t++) {
      pathAt(paths[i]!, t * DT, tmp);
      tr[at(t, i)] = tmp[0]!; tr[at(t, i) + 1] = tmp[1]!;
    }
    soften(tr, n, i, H + 1, softTicks);
    for (let t = 0; t <= H; t++) {
      const o = at(t, i);
      if (t === 0) {
        const dx = gx - tr[o]!, dy = -tr[o + 1]!, l = Math.sqrt(dx * dx + dy * dy) || 1;
        tr[o + 2] = dx / l; tr[o + 3] = dy / l;
        continue;
      }
      const p = at(t - 1, i);
      const vx = (tr[o]! - tr[p]!) / DT, vy = (tr[o + 1]! - tr[p + 1]!) / DT;
      const shooting = (i === byIdx || i === toIdx) && t >= windupFrom;
      if (!shooting && vx * vx + vy * vy > P.movingSpeed * P.movingSpeed) turnToward(tr, o, p, vx, vy, P.turn);
      else turnToward(tr, o, p, gx - tr[o]!, -tr[o + 1]!, P.turn);
    }
  }

  const def = play.skaters.map((s, i) => (s.team === 'def' ? i : -1)).filter((i) => i >= 0);
  const job = (i: number) => play.skaters[i]!.job ?? 'path';
  const moveDefender = (i: number, target: [number, number] | null) => {
    const start = paths[i]![0]!;
    for (let t = 0; t <= H; t++) {
      const o = at(t, i);
      if (!target) { pathAt(paths[i]!, t * DT, tmp); tr[o] = tmp[0]!; tr[o + 1] = tmp[1]!; continue; }
      if (t === 0) { tr[o] = start.x; tr[o + 1] = start.y; continue; }
      const p = at(t - 1, i);
      approach(tr[p]!, tr[p + 1]!, target[0], target[1], P.defenderSpeed * DT, tmp);
      tr[o] = tmp[0]!; tr[o + 1] = tmp[1]!;
    }
    soften(tr, n, i, H + 1, softTicks);
  };

  // 3. Lane defenders cover the pass-or-shoot lane, else the last pass before the shot.
  let lane: { a: number; b: number; tick: number } | null = null;
  if (toIdx >= 0) lane = { a: byIdx, b: toIdx, tick: shotTick };
  else for (const d of evs) if (d.e.kind === 'pass') lane = { a: ix(d.e.from), b: ix(d.e.to), tick: Math.round(d.t * TICK_HZ) };
  for (const i of def) {
    if (job(i) === 'lane' && lane) {
      const s0 = paths[i]![0]!;
      const a = at(lane.tick, lane.a), b = at(lane.tick, lane.b);
      const ax = tr[a]!, ay = tr[a + 1]!, dx = tr[b]! - ax, dy = tr[b + 1]! - ay, l2 = dx * dx + dy * dy || 1;
      // The point on the lane closest to where the defender starts, kept off the ends.
      const f = clamp(((s0.x - ax) * dx + (s0.y - ay) * dy) / l2, 0.3, 0.7);
      moveDefender(i, [ax + dx * f, ay + dy * f]);
    } else if (job(i) === 'path' || job(i) === 'lane') moveDefender(i, null);
  }

  // 4. Pass or shoot.
  let passed: boolean | null = null, covered = false;
  if (toIdx >= 0) {
    const a = at(shotTick, byIdx), b = at(shotTick, toIdx);
    for (const i of def) {
      if (job(i) !== 'lane') continue;
      const o = at(shotTick, i);
      if (segDist(tr[o]!, tr[o + 1]!, tr[a]!, tr[a + 1]!, tr[b]!, tr[b + 1]!) < P.laneRadius) covered = true;
    }
    passed = shotD.u < (shotEv.passChance ?? 0.5) * (covered ? P.coveredPassFactor : 1);
  }
  const shooter0 = passed ? toIdx : byIdx;
  const expectOneTimer = passed === true || evs.some((d) => d.e.kind === 'pass' && d.e.to === shotEv.by && shotD.t - d.t < 1.0);
  // Shot type pool: one-timers are slap/snap/wrist; from far out (shooter > 35 ft away at the shot) no backhands.
  const so = at(shotTick, shooter0), sdx = gx - tr[so]!, sdy = tr[so + 1]!;
  const far = sdx * sdx + sdy * sdy > 35 * 35;
  const pool: readonly ShotType[] = expectOneTimer || far ? ['slap', 'snap', 'wrist'] : ['wrist', 'snap', 'backhand'];
  const type = typeOverride ?? pool[Math.floor(rType * pool.length)]!;

  // 5. Puck: carried ahead of the holder's skates on the forehand (backhand for a backhand shooter), or sliding.
  const cf = cfg.shooter.carryForward, cl = cfg.shooter.carryLateral;
  const side = (i: number) => (hands[i] === 'R' ? 1 : -1) * (i === shooter0 && type === 'backhand' ? -1 : 1);
  const carry = (i: number, t: number, out: Float64Array) => {
    const o = at(Math.min(t, H), i);
    const fc = tr[o + 2]!, fs = tr[o + 3]!, ps = side(i);
    out[0] = tr[o]! + fc * cf + fs * ps * cl;
    out[1] = tr[o + 1]! + fs * cf - fc * ps * cl;
  };
  const puck = new Float64Array((H + 1) * 2);
  const holder = new Int8Array(H + 1);
  const passes: { tick: number; who: number }[] = [];
  const fakes: { t0: number; t1: number }[] = [];
  let hold = ix(play.carrier);
  let slide: Slide | null = null;
  let deke = { who: -1, t0: 0, t1: 0, dy: 0, base: 0 };
  let shooter = shooter0, release = -1, oneTimer = false, lastArrival = -1;
  const placeSlide = (s: Slide, t: number) => {
    const f = (t - s.t0) / (s.t1 - s.t0);
    carry(s.to, s.t1, tmp);
    puck[t * 2] = s.x0 + (tmp[0]! - s.x0) * f;
    puck[t * 2 + 1] = s.y0 + (tmp[1]! - s.y0) * f;
  };
  const startSlide = (t: number, to: number): Slide => {
    const x0 = puck[t * 2]!, y0 = puck[t * 2 + 1]!;
    let ta = t + 1;
    for (let k = 0; k < 5; k++) {
      carry(to, ta, tmp);
      const dx = tmp[0]! - x0, dy = tmp[1]! - y0;
      ta = Math.min(H, t + Math.max(1, Math.round((Math.sqrt(dx * dx + dy * dy) / P.passSpeed) * TICK_HZ)));
    }
    passes.push({ tick: t, who: hold });
    hold = -1;
    return { x0, y0, t0: t, t1: ta, to };
  };
  let e = 0;
  for (let t = 0; t <= H && release < 0; t++) {
    if (slide && t >= slide.t1) { hold = slide.to; lastArrival = slide.t1; slide = null; deke.who = -1; }
    if (slide) placeSlide(slide, t);
    else {
      carry(hold, t, tmp);
      let off = 0;
      if (deke.who === hold) {
        const f = clamp((t - deke.t0) / Math.max(1, deke.t1 - deke.t0), 0, 1);
        off = deke.base + deke.dy * f * f * (3 - 2 * f);
      }
      puck[t * 2] = tmp[0]!;
      puck[t * 2 + 1] = clamp(tmp[1]! + off, -RINK.halfWidth + 1, RINK.halfWidth - 1);
    }
    holder[t] = hold;
    while (e < evs.length && Math.round(evs[e]!.t * TICK_HZ) <= t) {
      const d = evs[e++]!, v = d.e;
      if (v.kind === 'pass') {
        if (hold >= 0 && hold === ix(v.from)) slide = startSlide(t, ix(v.to));
      } else if (v.kind === 'deke') {
        if (hold >= 0 && hold === ix(v.by) && d.u < (v.chance ?? 1)) {
          const cur = deke.who === hold ? deke.base + deke.dy : 0;
          deke = { who: hold, t0: t, t1: t + Math.round(P.dekeSeconds * TICK_HZ), dy: v.dy, base: cur };
        }
      } else if (v.kind === 'fake') {
        if (ix(v.by) === shooter0 && d.u < (v.chance ?? 1)) fakes.push({ t0: t, t1: t + Math.round(P.fakeSeconds * TICK_HZ) });
      } else {
        if (passed && hold >= 0) slide = startSlide(t, toIdx);
        if (slide) { shooter = slide.to; release = slide.t1; oneTimer = true; }
        else {
          shooter = hold >= 0 ? hold : shooter0;
          release = t;
          oneTimer = lastArrival >= 0 && t - lastArrival <= P.oneTimerWindow * TICK_HZ;
        }
        break;
      }
    }
  }
  if (release < 0) release = H;
  // A pass still sliding at the shot event slides on until it reaches the shooter.
  const s = slide as Slide | null;
  if (s) {
    for (let t = s.t0 + 1; t <= release; t++) { placeSlide(s, t); holder[t] = -1; }
    holder[release] = s.to;
  }
  // The release point must be in front of the goal line.
  if (puck[release * 2]! > gx - 1) puck[release * 2] = gx - 1;
  const rx = puck[release * 2]!, ry = puck[release * 2 + 1]!;

  // 6. Blockers and net-front defenders skate toward spots on the shot line; every defender faces the puck.
  const nx = gx - rx, ny = -ry, nl = Math.sqrt(nx * nx + ny * ny) || 1;
  for (const i of def) {
    if (job(i) === 'block') {
      const d = Math.min(P.blockDist, nl * 0.6);
      const j = rBlock * P.blockJitter;
      moveDefender(i, [rx + (nx / nl) * d - (ny / nl) * j, ry + (ny / nl) * d + (nx / nl) * j]);
    } else if (job(i) === 'netFront') {
      const fx = gx - P.netFrontDist;
      const f = nx > 1e-6 ? clamp((fx - rx) / nx, 0, 1) : 1;
      moveDefender(i, [fx, ry + ny * f + (ry > 0 ? -1 : 1) * P.netFrontOffset]);
    }
    for (let t = 0; t <= H; t++) {
      const o = at(t, i);
      const pt = Math.min(t, release);
      const dx = puck[pt * 2]! - tr[o]!, dy = puck[pt * 2 + 1]! - tr[o + 1]!;
      if (t === 0) {
        const l = Math.sqrt(dx * dx + dy * dy) || 1;
        tr[o + 2] = dx / l; tr[o + 3] = dy / l;
      } else turnToward(tr, o, at(t - 1, i), dx, dy, P.turn);
    }
  }

  // 7. The legs under those paths.
  const gait = new Float32Array((release + 1) * n * GAIT_FIELDS);
  for (let i = 0; i < n; i++) {
    const o0 = at(0, i), o1 = at(Math.min(1, H), i), sk = newSkate(i, tr[o0 + 2]!, tr[o0 + 3]!);
    setMoving(sk, (tr[o1]! - tr[o0]!) / DT, (tr[o1 + 1]! - tr[o0 + 1]!) / DT);
    writeGait(sk, gait, i * GAIT_FIELDS);
    for (let t = 1; t <= release; t++) {
      const o = at(t, i), p = at(t - 1, i);
      followSkate(sk, (tr[o]! - tr[p]!) / DT, (tr[o + 1]! - tr[p + 1]!) / DT, tr[o + 2]!, tr[o + 3]!, cfg.skating);
      writeGait(sk, gait, (t * n + i) * GAIT_FIELDS);
    }
  }

  return {
    n,
    ids: play.skaters.map((k) => k.id),
    teams: play.skaters.map((k) => k.team),
    hands,
    rebound: play.skaters.map((k) => k.team === 'att' && k.rebound === true),
    shooter,
    releaseTick: release,
    track: tr.slice(0, (release + 1) * n * 4),
    gait,
    puck: puck.slice(0, (release + 1) * 2),
    holder: holder.slice(0, release + 1),
    passes: passes.filter((p) => p.tick <= release),
    fakes: fakes.filter((f) => f.t1 < release),
    oneTimer,
    passed,
    covered,
    type,
    release: { x: rx, y: ry },
  };
}

/** Whether a skater other than the shooter (or a rebound shooter) stands near the net end of the shot line at the release. */
export function screened(cfg: SimConfig, cp: CompiledPlay): boolean {
  const o0 = cp.releaseTick * cp.n * 4;
  const gx = RINK.goalLineX, rx = cp.release.x, ry = cp.release.y;
  const ax = rx + (gx - rx) * 0.3, ay = ry * 0.7;
  for (let i = 0; i < cp.n; i++) {
    if (i === cp.shooter || cp.rebound[i]) continue;
    const x = cp.track[o0 + i * 4]!, y = cp.track[o0 + i * 4 + 1]!;
    if (x < gx && segDist(x, y, ax, ay, gx, 0) < cfg.play.screenLineDist) return true;
  }
  return false;
}
