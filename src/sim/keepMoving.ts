// How everyone skates until the shot. A possession (possession.ts) decides the puck's story: who has it when, where it is passed
// from, and the shot with everyone's place at it. Here the skaters get reasons for how they get there. Attackers skate routes that
// bring them to their places with speed: the puck carrier attacks, the others find open ice. Each defender has a man: one
// pressures the puck from between it and the net, the others stay goal-side of theirs, the most dangerous first. The shot is the
// same one; only defenders who are not in its way finish somewhere else.
import { DT, RINK, TICK_HZ, type SimConfig } from './config';
import { clamp, datan2, dcos, dsin, TWO_PI } from './math';
import type { CompiledPlay } from './play';
import { clampPointOutsideCrease, clampPointOutsideGoal, clampPointToRink, creaseGap, SKATER_GOAL_MARGIN, SKATER_WALL_MARGIN } from './rinkBounds';

const LEG = 96; // ticks between an attacker's decisions
const LOOK = 24; // ticks between the moments a route is judged at
const STEP = 4; // ticks between a defender's
const STICK = 1.4; // the puck is carried this far ahead
const GX = RINK.goalLineX;
const tmp = new Float64Array(4);

/** One leg of an attacker's route, found from the shot backwards. `turn` in rad/s; the speed changes evenly from `v0` (earlier) to `v1`. */
interface Leg { x: number; y: number; a: number; v0: number; turn: number; cost: number; next: Leg | null }

const len = (x: number, y: number): number => Math.sqrt(x * x + y * y);

/** Face (fx, fy) at `o`, turning there from the face at `was` (-1: at once) by at most `most` radians. */
function turn(tr: Float64Array, o: number, was: number, fx: number, fy: number, most: number): void {
  const l = len(fx, fy);
  if (was < 0) { tr[o + 2] = l > 1e-6 ? fx / l : 1; tr[o + 3] = l > 1e-6 ? fy / l : 0; return; }
  const c = tr[was + 2]!, s = tr[was + 3]!, off = l > 1e-6 ? datan2(c * fy - s * fx, c * fx + s * fy) : 0, a = clamp(off * 0.04, -most, most), ca = dcos(a), sa = dsin(a);
  tr[o + 2] = c * ca - s * sa; tr[o + 3] = c * sa + s * ca;
}

/** How far a point is from the segment a-b. */
function off(x: number, y: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax, dy = by - ay, u = clamp(((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy + 1e-9), 0, 1);
  return len(x - ax - dx * u, y - ay - dy * u);
}

export function keepMoving(cfg: SimConfig, cp: CompiledPlay): void {
  const n = cp.n, R = cp.releaseTick, tr = cp.track, base = tr.slice(), rush = cp.scenario === 'twoOnOne' || cp.scenario === 'threeOnTwo' || cp.scenario === 'breakaway';
  const atts = Array.from({ length: n }, (_, i) => i).filter((i) => cp.teams[i] === 'att'), defs = Array.from({ length: n }, (_, i) => i).filter((i) => cp.teams[i] === 'def');
  const X = (t: number, i: number) => tr[(t * n + i) * 4]!, Y = (t: number, i: number) => tr[(t * n + i) * 4 + 1]!;
  // Passes: from `gives` at tick `from` to `takes` at tick `to`.
  const passes: { gives: number; takes: number; from: number; to: number }[] = [];
  for (let t = 1; t <= R; t++) if (cp.holder[t] === -1 && cp.holder[t - 1]! >= 0) {
    let to = t;
    while (to < R && cp.holder[to] === -1) to++;
    passes.push({ gives: cp.holder[t - 1]!, takes: cp.holder[to]! >= 0 ? cp.holder[to]! : cp.shooter, from: t - 1, to });
  }
  // The shooter's route first, then whoever had the puck before, then the rest from the net out.
  const planned: number[] = [], order = [cp.shooter];
  for (let k = passes.length - 1; k >= 0; k--) if (!order.includes(passes[k]!.gives)) order.push(passes[k]!.gives);
  const far = (i: number) => len(GX - base[(R * n + i) * 4]!, base[(R * n + i) * 4 + 1]!);
  for (const i of atts.filter((k) => !order.includes(k)).sort((a, b) => far(a) - far(b) || a - b)) order.push(i);
  for (const i of order) { attack(cfg, cp, base, passes, planned, rush, i); planned.push(i); }

  const end = R * n * 4;
  // Faces: where they go, with an eye on the puck; at the end as the shot has them.
  const puckAt = (t: number, out: Float64Array): void => {
    const h = cp.holder[t]!;
    if (h >= 0) { const o = (t * n + h) * 4; out[0] = tr[o]! + tr[o + 2]! * STICK; out[1] = tr[o + 1]! + tr[o + 3]! * STICK; return; }
    const p = passes.find((q) => t > q.from && t <= q.to)!;
    out[0] = cp.puck[p.from * 2]!; out[1] = cp.puck[p.from * 2 + 1]!;
  };
  for (let t = 0; t <= R; t++) {
    puckAt(Math.max(0, t - 1), tmp);
    const px = tmp[0]!, py = tmp[1]!;
    for (const i of atts) {
      const o = (t * n + i) * 4, a = Math.min(t + 1, R), b = Math.max(a - 2, 0), vx = (X(a, i) - X(b, i)) * TICK_HZ / 2, vy = (Y(a, i) - Y(b, i)) * TICK_HZ / 2, v = len(vx, vy) + 1e-6;
      const dx = px - X(t, i), dy = py - Y(t, i), d = len(dx, dy) + 1e-6, mine = cp.holder[t] === i, takes = passes.some((p) => p.takes === i && t >= p.from - 24 && t <= p.to);
      const eye = mine ? 0 : takes ? 2 : 0.6;
      const fx = vx / v + (dx / d) * eye, fy = vy / v + (dy / d) * eye;
      const late = R - t < 0.5 * TICK_HZ; // squares up for the shot
      turn(tr, o, t ? o - n * 4 : -1, late ? base[end + i * 4 + 2]! : fx, late ? base[end + i * 4 + 3]! : fy, cfg.skating.sense.turnRadS * DT);
    }
  }
  for (const i of atts) { // what is left to turn, over the same time
    const o = end + i * 4, c = tr[o + 2]! * base[o + 2]! + tr[o + 3]! * base[o + 3]!, s = tr[o + 2]! * base[o + 3]! - tr[o + 3]! * base[o + 2]!, rest = datan2(s, c);
    for (let t = Math.max(0, R - TICK_HZ / 2); t <= R; t++) {
      const u = clamp(1 - (R - t) / (TICK_HZ / 2), 0, 1), a = rest * u * u * (3 - 2 * u), q = (t * n + i) * 4, fx = tr[q + 2]!, fy = tr[q + 3]!, ca = dcos(a), sa = dsin(a);
      tr[q + 2] = fx * ca - fy * sa; tr[q + 3] = fx * sa + fy * ca;
    }
  }
  for (let t = 0; t < R; t++) if (cp.holder[t]! >= 0) { puckAt(t, tmp); cp.puck[t * 2] = tmp[0]!; cp.puck[t * 2 + 1] = tmp[1]!; }
  for (const p of passes) {
    const ax = cp.puck[p.from * 2]!, ay = cp.puck[p.from * 2 + 1]!, bx = cp.puck[p.to * 2]!, by = cp.puck[p.to * 2 + 1]!;
    for (let t = p.from + 1; t < p.to; t++) { const u = (t - p.from) / (p.to - p.from); cp.puck[t * 2] = ax + (bx - ax) * u; cp.puck[t * 2 + 1] = ay + (by - ay) * u; }
  }
  defend(cfg, cp, base, passes, rush, atts, defs);
}

/** Attacker `i`'s route: many are tried, leg by leg back from the shot, and the one that makes most sense is skated. */
function attack(cfg: SimConfig, cp: CompiledPlay, base: Float64Array, passes: readonly { gives: number; takes: number; from: number; to: number }[], planned: readonly number[], rush: boolean, i: number): void {
  const S = cfg.skating.sense, n = cp.n, R = cp.releaseTick, tr = cp.track, end = (R * n + i) * 4, wrap = cp.scenario === 'wraparound' && i === cp.shooter;
  const has = (t: number) => cp.holder[t] === i;
  const judge = (x: number, y: number, a: number, v: number, t: number): number => {
    const o = (t * n + i) * 4, mine = has(t), bx = base[o]!, by = base[o + 1]!, fromNet = len(GX - x, y);
    let c = 0;
    if (x < (rush ? -60 : S.onsideX)) c += 20;
    if (clampPointToRink(x, y, SKATER_WALL_MARGIN + 1, tmp)) c += 8;
    if (!wrap && (creaseGap(x, y) < 0.8 && x < GX + 2)) c += 8;
    if (clampPointOutsideGoal(x, y, SKATER_GOAL_MARGIN + 0.2, tmp)) c += 20;
    const stray = len(x - bx, y - by);
    c += Math.max(0, stray - (wrap ? 2 : mine ? 10 : 7)) * (wrap ? 0.3 : 0.07);
    if (mine) {
      c += v < S.carryFts ? ((S.carryFts - v) / S.carryFts) * 1.2 : 0;
      if (!wrap && fromNet > 14 && bx < 84) c += (1 - ((GX - 4 - x) * dcos(a) - y * dsin(a)) / fromNet) * (fromNet > 30 ? 0.3 : 0.2);
    } else c += fromNet < 18 ? (v > 13 ? (v - 13) * 0.05 : 0) : v < S.supportFts ? ((S.supportFts - v) / S.supportFts) * 0.6 : 0;
    for (const j of planned) {
      const q = (t * n + j) * 4, d = len(x - tr[q]!, y - tr[q + 1]!);
      if (d < S.spaceFt) c += (S.spaceFt - d) * 0.12 + (d < 3.4 ? 6 : 0);
    }
    if (rush && planned.length && x > RINK.blueLineX) { // onside: not over the line before the puck
      const h = cp.holder[t]!, q = (t * n + (h >= 0 ? h : planned[0]!)) * 4;
      if (planned.includes(h >= 0 ? h : planned[0]!) && tr[q]! < RINK.blueLineX) c += 3;
    }
    for (const p of passes) {
      if (t > p.from - LOOK / 2 && t <= p.from + LOOK / 2 && p.gives === i) c += Math.max(0, stray - 3) * 0.5 + pace(p, x, y, p.takes, p.to);
      if (t > p.to - LOOK / 2 && t <= p.to + LOOK / 2 && p.takes === i) c += Math.max(0, stray - 9) * 0.2 + pace(p, x, y, p.gives, p.from);
    }
    return c;
  };
  /** A pass no slower or faster than a real one. */
  const pace = (p: { from: number; to: number }, x: number, y: number, j: number, t: number): number => {
    if (!planned.includes(j)) return 0;
    const q = (t * n + j) * 4, v = len(x - tr[q]!, y - tr[q + 1]!) / ((p.to - p.from) * DT);
    return v < S.passFts[0] ? (S.passFts[0] - v) * 0.15 : v > S.passFts[1] ? (v - S.passFts[1]) * 0.2 : 0;
  };
  const shoots = i === cp.shooter, netA = datan2(-base[end + 1]!, GX - base[end]!);
  let beam: Leg[] = [];
  for (let k = 0; k < 12; k++) for (const v0 of shoots ? [5, 9] : [5, 10, 15]) {
    const a = (k * TWO_PI) / 12 + netA, aim = shoots && !wrap ? (1 - dcos(a - netA)) * S.squareUp : 0;
    beam.push({ x: base[end]!, y: base[end + 1]!, a, v0, turn: 0, cost: aim, next: null });
  }
  for (let t = R; t > 0; t -= LEG) {
    const more: Leg[] = [], ticks = Math.min(LEG, t);
    for (const s of beam) for (const v0 of S.speeds) for (const turn of S.turns) {
      if (v0 - s.v0 > 12 || s.v0 - v0 > 12 || Math.abs(turn) * v0 > S.gripFts2) continue;
      let x = s.x, y = s.y, a = s.a, cost = s.cost + (turn * turn + (turn - s.turn) * (turn - s.turn) * 0.5) * 0.03;
      for (let k = LOOK; k <= ticks; k += LOOK) {
        const v = s.v0 + ((v0 - s.v0) * (k - LOOK / 2)) / ticks;
        a -= (turn * LOOK * DT) / 2;
        x -= v * dcos(a) * LOOK * DT; y -= v * dsin(a) * LOOK * DT;
        a -= (turn * LOOK * DT) / 2;
        cost += judge(x, y, a, v, t - k);
      }
      more.push({ x, y, a, v0, turn, cost, next: s });
    }
    more.sort((p, q) => p.cost - q.cost);
    beam = [];
    for (const m of more) {
      if (beam.length === S.routes) break;
      if (!beam.some((b) => len(b.x - m.x, b.y - m.y) < 1.5 && dcos(b.a - m.a) > 0.9)) beam.push(m);
    }
  }
  // Skated from the shot back, tick by tick.
  const legs: Leg[] = [];
  for (let s: Leg | null = beam[0]!; s; s = s.next) legs.unshift(s);
  let x = legs[0]!.x, y = legs[0]!.y, a = legs[0]!.a, t = R;
  for (let k = 1; k < legs.length; k++) {
    const g = legs[k]!, was = legs[k - 1]!.v0, ticks = Math.min(LEG, t);
    for (let m = 1; m <= ticks; m++) {
      const v = was + ((g.v0 - was) * (m - 0.5)) / ticks;
      a -= (g.turn * DT) / 2;
      x -= v * dcos(a) * DT; y -= v * dsin(a) * DT;
      a -= (g.turn * DT) / 2;
      const o = ((t - m) * n + i) * 4;
      tr[o] = x; tr[o + 1] = y;
      if (clampPointToRink(x, y, SKATER_WALL_MARGIN, tmp)) { tr[o] = tmp[0]!; tr[o + 1] = tmp[1]!; }
    }
    t -= ticks;
  }
}

/** Where skater `i` would go through skater `j`, they go round instead. */
function around(tr: Float64Array, n: number, R: number, i: number, j: number, room: number): void {
  const W = 84; // ticks it takes, before and after
  const gap = (t: number): number => len(tr[(t * n + i) * 4]! - tr[(t * n + j) * 4]!, tr[(t * n + i) * 4 + 1]! - tr[(t * n + j) * 4 + 1]!);
  for (let t = 6; t < R - 6; t += 6) {
    const e = gap(t);
    if (e > room - 0.3 || gap(t - 6) < e || gap(t + 6) < e) continue;
    const at = (q: number, c: number): number => tr[(q * n + i) * 4 + c]! - tr[(q * n + j) * 4 + c]!;
    let nx = -(at(t + 6, 1) - at(t - 6, 1)), ny = at(t + 6, 0) - at(t - 6, 0);
    const l = len(nx, ny);
    if (l < 0.02) { nx = at(t, 0) + 1e-3; ny = at(t, 1); } else { nx /= l; ny /= l; }
    const k = len(nx, ny), side = nx * at(t, 0) + ny * at(t, 1) < 0 ? -1 : 1, by = ((room - e) * side * Math.min(1, (R - t) / 40)) / k; // less so close to the shot: there is no time
    for (let q = Math.max(1, t - W); q < Math.min(R, t + W); q++) {
      const u = q < t ? (q - Math.max(0, t - W)) / (t - Math.max(0, t - W)) : (Math.min(R, t + W) - q) / (Math.min(R, t + W) - t), w = u * u * (3 - 2 * u), o = (q * n + i) * 4;
      const x = tr[o]! + nx * by * w, y = tr[o + 1]! + ny * by * w;
      if (clampPointToRink(x, y, SKATER_WALL_MARGIN, tmp) || clampPointOutsideGoal(x, y, SKATER_GOAL_MARGIN, tmp)) continue;
      tr[o] = x; tr[o + 1] = y;
    }
  }
}

/** The defenders: each goes with their man, between him and the net, and the puck carrier is never left alone. */
function defend(cfg: SimConfig, cp: CompiledPlay, base: Float64Array, passes: readonly { gives: number; takes: number; from: number; to: number }[], rush: boolean, atts: readonly number[], defs: readonly number[]): void {
  const S = cfg.skating.sense, n = cp.n, R = cp.releaseTick, tr = cp.track, D = defs.length, man = new Int8Array(D).fill(-1);
  const p = new Float64Array(D * 4), spot = new Float64Array(2), rel = (R * n + cp.shooter) * 4, sx = base[rel]!, sy = base[rel + 1]!;
  // Whoever is in the shot's way stays there: they screen it or block it.
  const inWay = defs.map((i) => off(base[(R * n + i) * 4]!, base[(R * n + i) * 4 + 1]!, sx, sy, GX, 0) < S.laneFt + 0.6);
  // Where that is: as far from the shot's line as it was, but along it, clear of everyone who is there too.
  const taken: number[] = atts.flatMap((j) => [base[(R * n + j) * 4]!, base[(R * n + j) * 4 + 1]!]), post = new Float64Array(D * 2), lx = GX - sx, ly = -sy, ll = len(lx, ly) + 1e-6;
  const settle = (x: number, y: number): void => { // here, or the nearest step up or down the line that is free
    const crease = Math.min(0, creaseGap(x, y)) - 0.01;
    spot[0] = x; spot[1] = y;
    for (let m = 0; m < 24; m++) {
      const by = ((m + 1) >> 1) * (m % 2 ? -0.4 : 0.4), px = x + (lx / ll) * by, py = y + (ly / ll) * by;
      let free = creaseGap(px, py) > crease;
      for (let q = 0; q < taken.length; q += 2) free &&= len(px - taken[q]!, py - taken[q + 1]!) > 2.1;
      if (free) { spot[0] = px; spot[1] = py; break; }
    }
    taken.push(spot[0]!, spot[1]!);
  };
  for (let k = 0; k < D; k++) if (inWay[k]) { settle(base[(R * n + defs[k]!) * 4]!, base[(R * n + defs[k]!) * 4 + 1]!); post.set(spot, k * 2); }
  const vel = (t: number, j: number, c: number): number => {
    const b = Math.min(R, t + 12), a = Math.max(0, b - 24);
    return ((tr[(b * n + j) * 4 + c]! - tr[(a * n + j) * 4 + c]!) * TICK_HZ) / (b - a);
  };
  /** Who has the puck, or is about to. */
  const puckMan = (t: number): number => {
    const h = cp.holder[t]!;
    return h >= 0 ? h : passes.find((q) => t > q.from && t <= q.to)?.takes ?? cp.shooter;
  };
  /** Where to be against attacker `j`: goal-side, closer the nearer he is to the net and when he has the puck. */
  const against = (t: number, j: number, holder: number): void => {
    const ahead = Math.min(R, t + Math.round(S.readS * TICK_HZ)), o = (ahead * n + j) * 4, x = tr[o]!, y = tr[o + 1]!;
    const behind = x > GX - 3, gx = behind ? GX - 5 : GX - 1, gy = behind ? (y < 0 ? -4.5 : 4.5) : y * 0.06;
    let ux = gx - x, uy = gy - y;
    const d = len(ux, uy) + 1e-6, has = j === holder;
    ux /= d; uy /= d;
    let gap = has ? clamp(S.pressFt[0] + (d - 15) * 0.1, S.pressFt[0], S.pressFt[1]) : clamp(S.coverFt[0] + (d - 12) * 0.16, S.coverFt[0], S.coverFt[1]);
    if (!has) { // and on the side the puck is
      const q = t * 2, px = cp.puck[q]! - x, py = cp.puck[q + 1]! - y, e = len(px, py) + 1e-6;
      ux += (px / e) * 0.45; uy += (py / e) * 0.45;
      const l = len(ux, uy) + 1e-6;
      ux /= l; uy /= l;
      if (d > 38 && e > 30) gap += (d - 38) * 0.5; // far from the play: help in the middle
    }
    spot[0] = x + ux * Math.min(gap, d * 0.6); spot[1] = y + uy * Math.min(gap, d * 0.6);
  };
  const pick = (t: number, holder: number, at: (k: number, c: 0 | 1) => number): void => {
    const was = man.slice();
    man.fill(-1);
    const threat = (j: number) => (j === holder ? -99 : len(GX - tr[(t * n + j) * 4]!, tr[(t * n + j) * 4 + 1]!));
    for (const j of atts.slice().sort((a, b) => threat(a) - threat(b) || a - b)) {
      against(t, j, holder);
      let best = -1, least = 1e9;
      for (let k = 0; k < D; k++) {
        if (man[k]! >= 0) continue;
        const back = tr[(t * n + j) * 4]! - at(k, 0); // beaten already: someone goal-side takes him
        const c = len(at(k, 0) - spot[0]!, at(k, 1) - spot[1]!) - (was[k] === j ? S.keepManFt : 0) + clamp(back * 2, 0, 24);
        if (c < least) { least = c; best = k; }
      }
      if (best >= 0) man[best] = j;
    }
  };
  let holder = puckMan(0);
  pick(0, holder, (k, c) => base[defs[k]! * 4 + c]!);
  for (let k = 0; k < D; k++) {
    const i = defs[k]!, j = man[k]!;
    against(0, j, holder);
    p[k * 4] = rush ? base[i * 4]! : spot[0]!; p[k * 4 + 1] = rush ? base[i * 4 + 1]! : spot[1]!;
    p[k * 4 + 2] = vel(0, j, 0); p[k * 4 + 3] = vel(0, j, 1);
  }
  for (let m = 0; m < 30; m++) for (let k = 0; k < D; k++) { // a place of their own, on the ice
    const o = k * 4;
    let x = p[o]!, y = p[o + 1]!;
    const from = (qx: number, qy: number): void => {
      const ex = x - qx, ey = y - qy, e = len(ex, ey);
      if (e < S.bodyFt + 0.5) { const by = (S.bodyFt + 0.5 - e) / 2; x += e > 0.05 ? (ex / e) * by : by; y += e > 0.05 ? (ey / e) * by : 0; }
    };
    for (const j of atts) from(tr[j * 4]!, tr[j * 4 + 1]!);
    for (let e = 0; e < D; e++) if (e !== k) from(p[e * 4]!, p[e * 4 + 1]!);
    if (clampPointToRink(x, y, SKATER_WALL_MARGIN, tmp)) { x = tmp[0]!; y = tmp[1]!; }
    if (clampPointOutsideCrease(x, y, x, y, cfg.skating.creaseRoomFt, 50, tmp)) { x = tmp[0]!; y = tmp[1]!; }
    if (clampPointOutsideGoal(x, y, SKATER_GOAL_MARGIN, tmp)) { x = tmp[0]!; y = tmp[1]!; }
    p[o] = x; p[o + 1] = y;
  }
  const put = (t: number): void => {
    for (let k = 0; k < D; k++) { const o = (t * n + defs[k]!) * 4; tr[o] = p[k * 4]!; tr[o + 1] = p[k * 4 + 1]!; }
  };
  put(0);
  const was = new Float64Array(D * 2), stands = new Int8Array(D).fill(-1); // whose place in the shot's way each takes: the nearest goes
  const block = Math.max(0, R - Math.round(S.blockS * TICK_HZ));
  let sent = false;
  for (let t = 0; t < R; ) {
    if (!sent && t >= block) {
      sent = true;
      for (let m = 0; m < D; m++) {
        if (!inWay[m]) continue;
        let best = -1, least = 1e9;
        for (let k = 0; k < D; k++) { const e = len(p[k * 4]! - post[m * 2]!, p[k * 4 + 1]! - post[m * 2 + 1]!) + (man[k] === cp.shooter ? S.keepManFt : 0); if (stands[k]! < 0 && e < least) { least = e; best = k; } }
        stands[best] = m;
      }
    }
    const ticks = Math.min(STEP, R - t), dt = ticks * DT, to = t + ticks, now = puckMan(Math.max(0, t - Math.round(S.reactS * TICK_HZ)));
    if (now !== holder || t % 60 === 0) { holder = now; pick(t, holder, (k, c) => p[k * 4 + c]!); }
    for (let k = 0; k < D; k++) { was[k * 2] = p[k * 4]!; was[k * 2 + 1] = p[k * 4 + 1]!; }
    for (let k = 0; k < D; k++) {
      const o = k * 4, j = man[k]!, x = was[k * 2]!, y = was[k * 2 + 1]!;
      against(t, j, holder);
      const sway = t * DT * S.jockey[1] + k * 2.4;
      spot[0] = spot[0]! + dcos(sway) * S.jockey[0]; spot[1] = spot[1]! + dsin(sway) * S.jockey[0]; // feet never stop, even beside a man who waits
      if (j === holder) { // two on one: take the pass away and leave the goalie the shot
        for (const m of atts) {
          if (m === j) continue;
          const mx = tr[(t * n + m) * 4]!, my = tr[(t * n + m) * 4 + 1]!, free = defs.every((_, e) => e === k || len(was[e * 2]! - mx, was[e * 2 + 1]! - my) > 13 || was[e * 2]! < mx);
          if (rush && free && mx > tr[(t * n + j) * 4]! - 12) { spot[0] = Math.min(Math.max(spot[0]!, mx) + 1, GX - 11); spot[1] = spot[1]! * 0.62 + my * 0.38; break; }
        }
      }
      if (x > GX - 1 && spot[0]! < GX - 1 && y * y < 64) { spot[0] = GX - 4; spot[1] = y < 0 ? -8.5 : 8.5; } // out from beside the net, not through it
      else if (x > GX - 1 && spot[0]! > GX - 1 && y * spot[1]! < 0 && x < GX + 6) { spot[0] = GX + 8; spot[1] = y; } // or round behind it
      let wx = (spot[0]! - x) * S.closeRate + vel(t, j, 0) - dsin(sway) * S.jockey[0] * S.jockey[1], wy = (spot[1]! - y) * S.closeRate + vel(t, j, 1) + dcos(sway) * S.jockey[0] * S.jockey[1];
      const push = (ax: number, ay: number, bx: number, by: number, room: number): void => { // beside a puck's line, not on it
        const e = off(x, y, ax, ay, bx, by);
        if (e >= room) return;
        let nx = -(by - ay), ny = bx - ax;
        const l = len(nx, ny) + 1e-6, side = (x - ax) * nx + (y - ay) * ny;
        nx /= l; ny /= l;
        const s = (side > 0 || (side === 0 && ay > 0) ? 1 : -1) * (room - e) * 16;
        wx += nx * s; wy += ny * s;
      };
      if (stands[k]! < 0 && R - t < S.clearS * TICK_HZ) push(sx, sy, GX, 0, S.laneFt + 1.2);
      for (const q of passes) if (t > q.from - 0.35 * TICK_HZ && t < q.to) push(cp.puck[Math.max(t, q.from) * 2]!, cp.puck[Math.max(t, q.from) * 2 + 1]!, cp.puck[q.to * 2]!, cp.puck[q.to * 2 + 1]!, 2.6);
      const near = (ex: number, ey: number, room: number): void => {
        const e = len(ex, ey);
        if (e < room && e > 0.05) { wx += (ex / e) * (room - e) * 14; wy += (ey / e) * (room - e) * 14; }
      };
      for (let e = 0; e < D; e++) if (e !== k) near(x - was[e * 2]!, y - was[e * 2 + 1]!, 5);
      for (const m of atts) near(x - tr[(to * n + m) * 4]!, y - tr[(to * n + m) * 4 + 1]!, 3.4);
      if (stands[k]! >= 0) { // in time to stand in the shot's way
        const o2 = stands[k]! * 2, ex = post[o2]! - x, ey = post[o2 + 1]! - y, leftS = (R - t) * DT, u = clamp((len(ex, ey) / 8 + 0.6 - leftS) * 3, 0, 1);
        wx += (ex / Math.max(leftS, 0.12) - wx) * u; wy += (ey / Math.max(leftS, 0.12) - wy) * u;
      }
      const w = len(wx, wy);
      if (w > S.chaseFts) { wx *= S.chaseFts / w; wy *= S.chaseFts / w; }
      let ax = (wx - p[o + 2]!) * 9, ay = (wy - p[o + 3]!) * 9;
      const a = len(ax, ay);
      if (a > S.gripFts2) { ax *= S.gripFts2 / a; ay *= S.gripFts2 / a; }
      p[o + 2] = p[o + 2]! + ax * dt; p[o + 3] = p[o + 3]! + ay * dt;
      let nx = x + p[o + 2]! * dt, ny = y + p[o + 3]! * dt;
      if (clampPointToRink(nx, ny, SKATER_WALL_MARGIN, tmp)) { nx = tmp[0]!; ny = tmp[1]!; }
if (clampPointOutsideCrease(nx, ny, x, y, cfg.skating.creaseRoomFt, 0.1, tmp)) { nx = tmp[0]!; ny = tmp[1]!; }
      const apart = (qx: number, qy: number): void => { // shoulder to shoulder, never through
        const ex = nx - qx, ey = ny - qy, e = len(ex, ey);
        if (e < S.bodyFt && e > 0.05) { nx += (ex / e) * (S.bodyFt - e); ny += (ey / e) * (S.bodyFt - e); }
      };
      for (let round = 0; round < 3; round++) {
        for (let e = 0; e < D; e++) if (e !== k) apart(p[e * 4]!, p[e * 4 + 1]!);
        for (const m of atts) apart(tr[(to * n + m) * 4]!, tr[(to * n + m) * 4 + 1]!);
      }
      if (clampPointOutsideGoal(nx, ny, SKATER_GOAL_MARGIN, tmp)) { nx = tmp[0]!; ny = tmp[1]!; }
      const far = len(nx - x, ny - y), most = (S.chaseFts + 5) * dt; // a bump moves nobody in a jump
      if (far > most) { nx = x + ((nx - x) * most) / far; ny = y + ((ny - y) * most) / far; }
      p[o] = nx; p[o + 1] = ny;
      p[o + 2] = (nx - x) / dt; p[o + 3] = (ny - y) / dt;
    }
    put(to);
    for (let m = 1; m < ticks; m++) for (let k = 0; k < D; k++) {
      const o = ((t + m) * n + defs[k]!) * 4;
      for (let c = 0; c < 2; c++) tr[o + c] = was[k * 2 + c]! + ((p[k * 4 + c]! - was[k * 2 + c]!) * m) / ticks;
    }
    t = to;
  }
  for (let k = 0; k < D; k++) { // into the shot's way, for those who are, and out of it for the others
    const i = defs[k]!, o = (R * n + i) * 4, x = tr[o]!, y = tr[o + 1]!, at = Math.max(0, stands[k]!) * 2;
    let ex = post[at]! - x, ey = post[at + 1]! - y;
    if (stands[k]! < 0) {
      const room = Math.max(0, S.laneFt + 0.7 - off(x, y, sx, sy, GX, 0)), nx = sy, ny = GX - sx, l = len(nx, ny), s = ((x - sx) * nx + (y - sy) * ny > 0 ? 1 : -1) * room;
      settle(x + (nx / l) * s, y + (ny / l) * s);
      ex = spot[0]! - x; ey = spot[1]! - y;
    }
    const from = Math.max(0, R - Math.round(clamp(len(ex, ey) / 7, 0.3, 4) * TICK_HZ));
    for (let t = from; t <= R; t++) { const u = (t - from) / (R - from), w = u * u * (3 - 2 * u), q = (t * n + i) * 4; tr[q] = tr[q]! + ex * w; tr[q + 1] = tr[q + 1]! + ey * w; }
  }
  for (let round = 0; round < 10; round++) for (const i of defs) for (let j = 0; j < n; j++) if (j !== i) around(tr, n, R, i, j, S.bodyFt);
  for (let t = 1; t < R; t++) for (let round = 0; round < 3; round++) for (const i of defs) for (let j = 0; j < n; j++) { // and what is left of it
    const o = (t * n + i) * 4, q = (t * n + j) * 4, ex = tr[o]! - tr[q]!, ey = tr[o + 1]! - tr[q + 1]!, e = len(ex, ey);
    if (j === i || e > 2 || e < 0.05) continue;
    const x = tr[o]! + (ex / e) * (2 - e), y = tr[o + 1]! + (ey / e) * (2 - e);
    if (!clampPointToRink(x, y, SKATER_WALL_MARGIN, tmp) && !clampPointOutsideGoal(x, y, SKATER_GOAL_MARGIN, tmp)) { tr[o] = x; tr[o + 1] = y; }
  }
  for (const i of defs) for (let t = 0; t <= R; t++) { // eyes on the puck, and some on where they go
    const o = (t * n + i) * 4, dx = cp.puck[t * 2]! - tr[o]!, dy = cp.puck[t * 2 + 1]! - tr[o + 1]!, d = len(dx, dy) + 1e-6, a = Math.min(t + 4, R), b = Math.max(a - 8, 0);
    const vx = ((tr[(a * n + i) * 4]! - tr[(b * n + i) * 4]!) * TICK_HZ) / (a - b), vy = ((tr[(a * n + i) * 4 + 1]! - tr[(b * n + i) * 4 + 1]!) * TICK_HZ) / (a - b);
    turn(tr, o, t ? o - n * 4 : -1, dx / d + vx * 0.02, dy / d + vy * 0.02, S.turnRadS * DT);
  }
}
