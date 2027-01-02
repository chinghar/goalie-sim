// What everyone does once a shot's result is set: live hockey after a loose puck, a faceoff after a whistle, or a goal
// celebration by the boards and then a faceoff at center. With a next shot to come (`LeadIn`), play then works its way into
// that shot's opening places. Same skating, passing and stick work as 3-on-3 overtime (src/ot/sim.ts), with places for five a side.
// In a full game the player's team also scores the goals planned for this gap at the far net (`sim.ours`), and after the game the winners
// (`sim.won`) celebrate and everyone goes to the bench (`sim.leaving`). It never changes a result, never shoots at the player, and draws from its own random numbers.
import { DT, PUCK, RINK, TICK_HZ, type SimConfig } from './config';
import { createBench, fromBench, stepBench, type Bench, type GoalieSpot, type Joins } from './bench';
import { createFarGoalie, createSolo, farCorner, shootFar, steerFar, stepFarGoalie, stepSolo, type Solo } from './farNet';
import { separateSkaters } from './loosePuck';
import { clamp } from './math';
import type { LeadIn } from './leadIn';
import type { CompiledPlay } from './play';
import { launchPuck, PUCK_REST_Z, type Puck } from './puck';
import { computePassReleaseVelocity, evaluateReceptionQuality, nextDet01, passSpeed, REBOUND_PASS_CFG } from './reboundPass';
import {
  clampPointOutsideBothCreases, clampPointOutsideBothGoals, clampPointToRink, collidePuckOutsideGoal, containPuckInsideGoal, puckInCrease, SKATER_WALL_MARGIN,
} from './rinkBounds';
import type { Sim } from './sim';
import { blendSkaterFacing, stepSkaterVelocity } from './skaterMove';

/** whistle: on the way to a faceoff; drop: the puck is falling to the ice; lead: skating into the next shot's places;
 * rush: the player's team on its way to score at the far net. */
export type PlayOnKind = 'live' | 'whistle' | 'drop' | 'goal' | 'lead' | 'rush' | 'leave' | 'bench';

export interface PlayOn {
  kind: PlayOnKind;
  /** When it all began, and when `kind` last changed. */
  born: number;
  start: number;
  /** Since when the puck is in play again; -1 before that (`dropped`: it has left the glove or the net). */
  liveFrom: number;
  dropped: boolean;
  /** How many of `sim.ours` are done, and the tick of the last one (-1 none). */
  done: number;
  doneTick: number;
  /** The rush: who has the puck or goes for it, whether it has been passed, and the shot: its tick (-1 not yet) and where it goes. */
  rusher: number;
  passed: boolean;
  shotAt: number;
  aimY: number;
  /** The puck is in the far net. */
  inFar: boolean;
  /** The far goalie, once it matters what they do; a shootout attempt; the way to the bench. */
  far: GoalieSpot | null;
  solo: Solo | null;
  bench: Bench | null;
  /** Everyone is where the next shot starts. */
  ready: boolean;
  rng: Uint32Array;
  /** Skater with the puck, or -1. */
  carrier: number;
  /** The team with the puck last: 1 attacks the player's net, -1 the other. */
  side: number;
  passFrom: number;
  passTo: number;
  passTick: number;
  passUntil: number;
  passClosest: number;
  controlFrom: number;
  /** The carrier's plan: carry on, turn back to regroup, or work the puck around the outside. */
  plan: 'carry' | 'regroup' | 'cycle';
  planUntil: number;
  assignTick: number;
  scorer: number;
  /** Where the scorer goes to celebrate, or the faceoff dot. */
  atX: number;
  atY: number;
  puckX: number;
  /** Per skater: x, y wanted; place in the team's order (-1 none); speed; and ticks. */
  tx: Float64Array;
  ty: Float64Array;
  job: Int8Array;
  speed: Float64Array;
  cooldown: Int32Array;
  reactUntil: Int32Array;
  animUntil: Int32Array;
  /** What the goalie watches from a whistle or a goal on. */
  watchX: number;
  watchY: number;
  /** Per skater, for drawing: 1 arms up in celebration, -1 beaten, 0 neither. */
  mood: Float64Array;
}

const GX = RINK.goalLineX;
const MAX_X = RINK.halfLength - 2.5, MAX_Y = RINK.halfWidth - 2.5;
const DOT_X = 69, DOT_Y = 22;
const MAX = 16;
const tmp = new Float64Array(4);
const vel2 = new Float64Array(2);
const before = new Float64Array(MAX * 4);
const spotX = new Float64Array(8), spotY = new Float64Array(8);

const dist = (ax: number, ay: number, bx: number, by: number): number => Math.sqrt((ax - bx) * (ax - bx) + (ay - by) * (ay - by));
const sign = (v: number): number => (v < 0 ? -1 : 1);
const teamDir = (cp: CompiledPlay, i: number): number => (cp.teams[i] === 'att' ? 1 : -1);

function segDist(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
  const u = l2 < 1e-6 ? 0 : clamp(((px - ax) * dx + (py - ay) * dy) / l2, 0, 1);
  return dist(px, py, ax + dx * u, ay + dy * u);
}

export function createPlayOn(cfg: SimConfig, cp: CompiledPlay, kind: PlayOnKind, seed: number, t: number, tempo: number, scorer: number, pos: Float64Array, pk: Puck, cleared: boolean): PlayOn {
  const n = cp.n, C = cfg.skating.playOn;
  const st: PlayOn = {
    kind: n < 2 && kind !== 'goal' ? 'leave' : kind, born: t, start: t, liveFrom: kind === 'live' ? t : -1, dropped: false, ready: false,
    done: 0, doneTick: -1, rusher: -1, passed: false, shotAt: -1, aimY: 0, inFar: false, far: null, solo: null, bench: null, rng: new Uint32Array([(seed ^ 0x51ed270b) >>> 0 || 1]),
    carrier: -1, side: cleared ? -1 : 1, passFrom: -1, passTo: -1, passTick: -1, passUntil: -1, passClosest: 99, controlFrom: 0,
    plan: 'carry', planUntil: 0, assignTick: -1, scorer, atX: 0, atY: 0, puckX: pk.x,
    tx: new Float64Array(n), ty: new Float64Array(n), job: new Int8Array(n).fill(-1), speed: new Float64Array(n),
    cooldown: new Int32Array(n), reactUntil: new Int32Array(n), animUntil: new Int32Array(n), watchX: pos[scorer * 4]!, watchY: pos[scorer * 4 + 1]!, mood: new Float64Array(n),
  };
  const [slow, fast] = C.speedFts, late = kind === 'goal' ? C.moodS : C.reactS;
  for (let i = 0; i < n; i++) {
    st.speed[i] = (slow + (fast - slow) * nextDet01(st.rng)) * cfg.skating.otSpeedScale * tempo;
    st.reactUntil[i] = t + Math.round((late[0] + (late[1] - late[0]) * nextDet01(st.rng)) * TICK_HZ);
  }
  if (kind === 'goal') {
    // The scorer goes to the nearer side boards, up the ice from the net where the goalie sees it.
    const x = pos[scorer * 4]!, y = pos[scorer * 4 + 1]!;
    st.atX = clamp(x - C.celebrateGlideFt, C.celebrateX[0], C.celebrateX[1]);
    st.atY = sign(y) * C.celebrateY;
  } else if (kind === 'whistle') {
    const y = pk.y > 0.5 || pk.y < -0.5 ? pk.y : pos[cp.shooter * 4 + 1]!;
    st.atX = DOT_X;
    st.atY = sign(y) * DOT_Y;
  }
  return st;
}

/** Give a team's skaters its places, most important first: each goes to the nearest free one, and whoever had it is preferred. */
function assign(st: PlayOn, cp: CompiledPlay, pos: Float64Array, dir: number, spots: number, t: number, first: number): void {
  for (let i = 0; i < cp.n; i++) if (teamDir(cp, i) === dir && i !== st.carrier && i !== st.passTo) before[i] = 0; else before[i] = 1;
  if (first >= 0) { before[first] = 1; st.job[first] = 0; }
  for (let k = first >= 0 ? 1 : 0; k < spots; k++) {
    let best = -1, bestD = 1e9;
    for (let i = 0; i < cp.n; i++) {
      if (before[i] !== 0) continue;
      const d = dist(pos[i * 4]!, pos[i * 4 + 1]!, spotX[k]!, spotY[k]!) - (st.job[i] === k ? 5 : 0) + (k === 0 && t < st.cooldown[i]! ? 14 : 0);
      if (d < bestD) { bestD = d; best = i; }
    }
    if (best < 0) return;
    before[best] = 1;
    st.job[best] = k;
  }
}

/** Where skater `i` can meet the loose puck soonest, into spot 0. Returns how long that takes, seconds. */
function meet(pos: Float64Array, pk: Puck, i: number, speed: number, drag: number): number {
  const x = pos[i * 4]!, y = pos[i * 4 + 1]!;
  let px = pk.x, py = pk.y, vx = pk.vx, vy = pk.vy, s = 0;
  for (; s < 3; s += 0.15) {
    if (dist(x, y, px, py) - 2 <= speed * s) break;
    px += vx * 0.15; py += vy * 0.15;
    if (px > MAX_X || px < -MAX_X) { px = clamp(px, -MAX_X, MAX_X); vx *= -0.4; }
    if (py > MAX_Y || py < -MAX_Y) { py = clamp(py, -MAX_Y, MAX_Y); vy *= -0.4; }
    vx *= 1 - drag * 0.15; vy *= 1 - drag * 0.15;
  }
  spotX[0] = clamp(px, -MAX_X + 1, MAX_X - 1);
  spotY[0] = clamp(py, -MAX_Y + 1, MAX_Y - 1);
  return s < 3 ? s : 3 + dist(x, y, px, py) / speed;
}

function place(k: number, x: number, y: number): void {
  spotX[k] = clamp(x, -GX + 8, GX - 8);
  spotY[k] = clamp(y, -MAX_Y + 4, MAX_Y - 4);
}

/** The five (or six) places of the team attacking toward `dir`, apart from the puck carrier at (x, y). */
function attackSpots(dir: number, x: number, y: number): number {
  const s = sign(y);
  place(0, x - dir * 10, y - s * 13); // close outlet, toward the middle
  place(1, x + dir * 14, -s * 22);    // far wing, ahead
  place(2, x - dir * 25, s * 13);     // high support
  place(3, x - dir * 34, -s * 11);    // last one back
  place(4, x + dir * 17, s * 4);      // sixth attacker, toward the net
  return 5;
}

/** Places against a carrier at (x, y) going toward `dir`. */
function defendSpots(dir: number, x: number, y: number): number {
  const s = sign(y), a = x * dir;
  place(0, x + dir * 2.1, y * 0.92);                       // on the carrier
  place(1, dir * Math.min(GX - 17, a + 20), y * 0.3);      // the slot
  place(2, dir * Math.min(GX - 13, a + 17), -s * 15);      // the far wing's lane
  place(3, dir * Math.min(GX - 10, a + 28), s * 7);        // in front of the net
  place(4, x + dir * 6, y - s * 11);                       // second one in, takes the close pass
  place(5, dir * Math.min(GX - 28, a + 8), -s * 6);
  return 6;
}

/** Places of the team attacking toward `dir` while nobody has the puck. */
function looseSpots(dir: number, x: number, y: number): number {
  const s = sign(y), own = -dir * GX;
  place(1, x - dir * 9, y - s * 9);
  place(2, x + dir * 12, -s * 18);
  place(3, (x + own) * 0.5, y * 0.35 + s * 5);
  place(4, x * 0.4 + own * 0.6, -s * 9);
  place(5, x - dir * 16, -s * 4);
  return 6;
}

/** Faceoff places for the team attacking toward `dir` around the dot. */
function faceoffSpots(dir: number, dx: number, dy: number): number {
  if (dx === 0) { // center ice
    place(0, -dir * 3, 0); place(1, -dir * 2.6, -17); place(2, -dir * 2.6, 17); place(3, -dir * 20, -10); place(4, -dir * 20, 10); place(5, -dir * 12, 0);
    return 6;
  }
  const s = sign(dy), wide = (MAX_Y - DOT_Y - 1.5) * s;
  place(0, dx - dir * 3, dy);
  place(1, dx - dir * 2.6, dy - s * 16.5);
  spotX[2] = dx - dir * 2.6; spotY[2] = dy + wide;
  if (dir > 0) { place(3, dx - 20, dy + s * 4); place(4, dx - 21, -s * 5); place(5, dx - 14, dy - s * 24); }
  else { place(3, dx + 9, dy - s * 7); place(4, GX - 9.5, -s * 5.5); place(5, dx + 1, -s * 8); }
  return 6;
}

function follow(st: PlayOn, cp: CompiledPlay, dir: number): void {
  for (let i = 0; i < cp.n; i++) {
    if (teamDir(cp, i) !== dir || i === st.carrier || i === st.passTo || st.job[i]! < 0) continue;
    st.tx[i] = spotX[st.job[i]!]!;
    st.ty[i] = spotY[st.job[i]!]!;
  }
}

function setTargets(cfg: SimConfig, cp: CompiledPlay, pos: Float64Array, pk: Puck, st: PlayOn, t: number): void {
  const again = t >= st.assignTick;
  if (again) st.assignTick = t + Math.round(cfg.skating.playOn.assignS * TICK_HZ);
  const has = st.carrier >= 0 ? st.carrier : st.passTo, drag = cfg.skating.playOn.looseDrag;
  if (has < 0) {
    for (let dir = 1; dir >= -1; dir -= 2) {
      // Whoever can get to the puck first goes for it; the others take places around where it will be.
      let who = st.kind === 'rush' && dir < 0 ? st.rusher : -1; // on a rush it is always the same skater
      if (who >= 0) st.job[who] = 0;
      else if (again) {
        let best = 1e9;
        for (let i = 0; i < cp.n; i++) {
          if (teamDir(cp, i) !== dir) continue;
          const s = meet(pos, pk, i, st.speed[i]!, drag) + (t < st.cooldown[i]! ? 0.8 : 0) - (st.job[i] === 0 ? 0.2 : 0);
          if (s < best) { best = s; who = i; }
        }
      } else for (let i = 0; i < cp.n; i++) if (teamDir(cp, i) === dir && st.job[i] === 0) who = i;
      if (who < 0) continue;
      meet(pos, pk, who, st.speed[who]!, drag);
      const k = looseSpots(dir, spotX[0]!, spotY[0]!);
      if (again) assign(st, cp, pos, dir, k, t, who);
      follow(st, cp, dir);
    }
    return;
  }
  const dir = teamDir(cp, has), o = has * 4, x = pos[o]!, y = pos[o + 1]!, s = sign(y);
  if (st.carrier < 0) { // skate onto the pass
    st.tx[has] = clamp(pk.x + pk.vx * 0.25, -MAX_X + 2, MAX_X - 2);
    st.ty[has] = clamp(pk.y + pk.vy * 0.25, -MAX_Y + 2, MAX_Y - 2);
  } else if (st.plan === 'regroup') {
    st.tx[has] = clamp(x - dir * 24, -65, 65);
    st.ty[has] = -s * 18;
  } else if (st.plan === 'cycle') { // up the boards and around, never at the net
    st.tx[has] = dir * 48;
    st.ty[has] = s * 31;
  } else {
    // Into open ice toward the circles, away from whoever is close.
    let tx = x + dir * 24, ty = s * (y * s > 16 ? 14 : 10);
    for (let d = 0; d < cp.n; d++) {
      if (teamDir(cp, d) === dir) continue;
      const ex = x - pos[d * 4]!, ey = y - pos[d * 4 + 1]!, e = Math.sqrt(ex * ex + ey * ey);
      if (e < 11 && e > 0.1) { const w = (11 - e) / 11 / e; tx += ex * w * 7; ty += ey * w * 9; }
    }
    st.tx[has] = clamp(tx, -GX + 14, GX - 14);
    st.ty[has] = clamp(ty, -MAX_Y + 4, MAX_Y - 4);
  }
  let k = attackSpots(dir, x, y);
  if (again) assign(st, cp, pos, dir, k, t, -1);
  follow(st, cp, dir);
  k = defendSpots(dir, x, y);
  if (again) assign(st, cp, pos, -dir, k, t, -1);
  follow(st, cp, -dir);
}

/** A bouncing or stolen puck takes everyone a moment to read. */
function react(st: PlayOn, cp: CompiledPlay, t: number): void {
  st.assignTick = t;
  for (let i = 0; i < cp.n; i++) if (i !== st.carrier) {
    const until = t + Math.round((0.05 + 0.08 * nextDet01(st.rng)) * TICK_HZ);
    if (until > st.reactUntil[i]!) st.reactUntil[i] = until;
  }
}

function loose(st: PlayOn, cp: CompiledPlay, t: number): void {
  st.carrier = st.passTo = st.passFrom = -1;
  react(st, cp, t);
}

function take(cfg: SimConfig, st: PlayOn, cp: CompiledPlay, pos: Float64Array, i: number, t: number, settleS: number): void {
  st.carrier = i;
  st.passTo = st.passFrom = -1;
  st.side = teamDir(cp, i);
  st.controlFrom = t + Math.round(settleS * TICK_HZ);
  const C = cfg.skating.playOn, back = st.side < 0 && pos[i * 4]! < C.regroupX;
  st.plan = back ? 'regroup' : 'carry';
  st.planUntil = st.controlFrom + (back ? Math.round(C.regroupS * TICK_HZ) : 0);
  react(st, cp, t);
}

/** The carrier passes, carries on, turns back or works it around. Never a shot: the result is already set. */
function decide(cfg: SimConfig, cp: CompiledPlay, pos: Float64Array, pk: Puck, st: PlayOn, t: number): number {
  const c = st.carrier, o = c * 4, dir = teamDir(cp, c), x = pos[o]!, y = pos[o + 1]!, C = cfg.skating.playOn;
  const deep = x * dir > C.turnAwayX;
  if (deep) st.plan = 'cycle';
  if (t < st.planUntil) return 0;
  let press = 99;
  for (let d = 0; d < cp.n; d++) if (teamDir(cp, d) !== dir) press = Math.min(press, dist(x, y, pos[d * 4]!, pos[d * 4 + 1]!));
  let mate = -1, best = 1.5;
  for (let m = 0; m < cp.n; m++) {
    if (m === c || teamDir(cp, m) !== dir || t < st.cooldown[m]!) continue;
    const mx = pos[m * 4]!, my = pos[m * 4 + 1]!, d = dist(x, y, mx, my);
    if (d < 9 || d > 70) continue;
    // Never across the front of a net, so no pass can end up in one.
    if (segDist(GX, 0, pk.x, pk.y, mx, my) < C.netClearFt || segDist(-GX, 0, pk.x, pk.y, mx, my) < C.netClearFt) continue;
    let lane = 99, open = 99;
    for (let q = 0; q < cp.n; q++) {
      if (teamDir(cp, q) === dir) continue;
      lane = Math.min(lane, segDist(pos[q * 4]!, pos[q * 4 + 1]!, x, y, mx, my));
      open = Math.min(open, dist(mx, my, pos[q * 4]!, pos[q * 4 + 1]!));
    }
    if (lane < 2.3) continue;
    const ahead = (mx - x) * dir;
    let score = Math.min(12, lane) * 0.9 + Math.min(12, open) * 0.85 + clamp(ahead * 0.2, -3, 6);
    if (ahead < -4 && (press < 7.5 || deep)) score += 5.5;
    if (score > best) { best = score; mate = m; }
  }
  const roll = nextDet01(st.rng), pressed = press < 7.5;
  if (mate >= 0 && roll < (pressed || deep ? 0.55 : best > 11 ? 0.42 : 0)) {
    const mx = pos[mate * 4]!, my = pos[mate * 4 + 1]!, d = dist(pk.x, pk.y, mx, my);
    const face = (pos[o + 2]! * (mx - pk.x) + pos[o + 3]! * (my - pk.y)) / (d || 1);
    computePassReleaseVelocity(pk.x, pk.y, mx, my, (st.tx[mate]! - mx) * 0.6, (st.ty[mate]! - my) * 0.6, passSpeed(d, false), press, face, y * my < -12, st.rng, vel2);
    launchPuck(pk, vel2[0]!, vel2[1]!, 0);
    st.carrier = -1;
    st.passFrom = c;
    st.passTo = mate;
    st.passTick = t;
    st.passUntil = t + Math.round(1.6 * TICK_HZ);
    st.passClosest = d;
    st.cooldown[c] = t + Math.round(0.55 * TICK_HZ);
    st.animUntil[c] = t + Math.round(cfg.skating.shotAnimSeconds * TICK_HZ);
    st.assignTick = t;
    return 0.45;
  }
  if (!deep) st.plan = pressed && roll > 0.72 ? 'regroup' : 'carry';
  st.planUntil = t + Math.round((pressed ? 0.35 : 0.45) * TICK_HZ);
  return 0;
}

/** The puck: carried, passed, picked off, bobbled or picked up. Returns how loud a stick touched it (0 none). */
/** `only`: nobody else may take it (-1 anyone may). */
function stepPuck(cfg: SimConfig, cp: CompiledPlay, pos: Float64Array, vel: Float64Array, pk: Puck, st: PlayOn, t: number, mayTouch: boolean, only: number): number {
  const c = st.carrier, C = REBOUND_PASS_CFG;
  if (c >= 0) {
    // Onto the blade quickly, but never in one jump.
    bladeOf(pos, c, tmp);
    const bx = tmp[0]! - pk.x, by = tmp[1]! - pk.y;
    const d = Math.sqrt(bx * bx + by * by), most = cfg.skating.playOn.gatherFts * DT, k = d > most ? most / d : 1;
    pk.x += bx * k; pk.y += by * k;
    if (clampPointOutsideBothGoals(pk.x, pk.y, tmp, 0.3)) { pk.x = tmp[0]!; pk.y = tmp[1]!; }
    pk.z = Math.max(PUCK_REST_Z, pk.z - 8 * DT);
    pk.vx = vel[c * 2]!; pk.vy = vel[c * 2 + 1]!; pk.vz = 0; pk.onIce = pk.z <= PUCK_REST_Z;
    for (let i = 0; i < cp.n && st.kind === 'live'; i++) {
      if (teamDir(cp, i) === teamDir(cp, c) || t < st.cooldown[i]!) continue;
      if (dist(pk.x, pk.y, pos[i * 4]!, pos[i * 4 + 1]!) < 1.85) { // stripped
        launchPuck(pk, pos[i * 4 + 2]! * 22 + (nextDet01(st.rng) - 0.5) * 12, pos[i * 4 + 3]! * 22 + (nextDet01(st.rng) - 0.5) * 12, 0.5);
        st.cooldown[c] = t + Math.round(0.55 * TICK_HZ);
        st.cooldown[i] = t + Math.round(0.22 * TICK_HZ);
        loose(st, cp, t);
        return 0.6;
      }
    }
    return st.kind === 'live' && t >= st.controlFrom ? decide(cfg, cp, pos, pk, st, t) : 0;
  }
  const speed = Math.sqrt(pk.vx * pk.vx + pk.vy * pk.vy);
  if (st.passTo >= 0) {
    const d = dist(pk.x, pk.y, pos[st.passTo * 4]!, pos[st.passTo * 4 + 1]!);
    if (d < st.passClosest) st.passClosest = d;
    if (t > st.passUntil || (t > st.passTick + 16 && st.passClosest < 8.5 && d > st.passClosest + 0.85 && d > C.reachStretchFt)) loose(st, cp, t);
  }
  if (!mayTouch || pk.z > 0.7 || speed > 72) return 0;
  for (let i = 0; i < cp.n; i++) {
    if (t < st.cooldown[i]! || i === st.passFrom || (only >= 0 && i !== only)) continue;
    const o = i * 4, dx = pk.x - pos[o]!, dy = pk.y - pos[o + 1]!, d = Math.sqrt(dx * dx + dy * dy);
    const mine = i === st.passTo, theirs = st.passTo >= 0 && teamDir(cp, i) !== teamDir(cp, st.passTo);
    if (d > (theirs ? C.defInterceptReachFt : 3.15) || (st.passTo >= 0 && !mine && !theirs)) continue;
    if (theirs && t < st.passTick + 8) continue;
    if (theirs && d >= 1.85) { // a stick on it
      launchPuck(pk, -pk.vx * 0.3 + pos[o + 2]! * 14, -pk.vy * 0.3 + pos[o + 3]! * 14, 1);
      st.cooldown[i] = t + Math.round(0.35 * TICK_HZ);
      loose(st, cp, t);
      return 0.4;
    }
    let settle = 0.14;
    if (mine) {
      const vx = vel[i * 2]!, vy = vel[i * 2 + 1]!, v = Math.sqrt(vx * vx + vy * vy);
      const q = evaluateReceptionQuality(d, speed, (pos[o + 2]! * dx + pos[o + 3]! * dy) / (d || 1), v, v > 6 && dx * vx + dy * vy < -0.5, st.rng);
      if (q === 'failedControl') {
        launchPuck(pk, pk.vx * -0.25 + pos[o + 2]! * 10, pk.vy * -0.25 + (pk.y >= 0 ? -12 : 12), 1.2);
        st.cooldown[i] = t + Math.round(0.35 * TICK_HZ);
        loose(st, cp, t);
        return 0.35;
      }
      settle = q === 'imperfect' ? 0.3 : 0.08;
    }
    take(cfg, st, cp, pos, i, t, settle);
    return 0.35;
  }
  return 0;
}

/** Where a teammate skating in to celebrate stops: beside the scorer, on the side they came from. */
export function huddleSpot(x: number, y: number, scorerX: number, scorerY: number, gapFt: number, out: Float64Array): number {
  const dx = x - scorerX, dy = y - scorerY, d = Math.sqrt(dx * dx + dy * dy) || 1;
  out[0] = scorerX + (dx / d) * gapFt;
  out[1] = scorerY + (dy / d) * gapFt;
  return d;
}

/** Arms go up on the way in, all the way up in the group. */
export const cheerFor = (distFt: number): number => clamp(1.15 - distFt / 40, 0.35, 1);

/** Around the net and the crease instead of straight at them. */
function skirt(st: PlayOn, i: number, x: number, y: number): void {
  const e = sign(x), ax = x * e, tx = st.tx[i]! * e, ty = st.ty[i]!;
  if (ax < GX - 14 || tx < GX - 20 && ax < GX - 7) return;
  const s = y > 1 || y < -1 ? sign(y) : sign(ty);
  if (ax > GX - 1 && tx > GX - 1 && ty * y < 0 && y * s < 9) { st.tx[i] = e * (GX + 7); if (ax < GX + 5) st.ty[i] = s * 5.5; } // behind the net
  else if ((ax < GX) !== (tx < GX) && y * s < 7.5) { st.tx[i] = e * GX; st.ty[i] = s * 8.5; }
  else if (ax < GX && tx < GX && ty * y < 0 && segDist(GX, 0, ax, y, tx, ty) < 7) { st.tx[i] = e * (GX - 9); st.ty[i] = 0; }
}

function enter(st: PlayOn, kind: PlayOnKind, t: number): void {
  st.kind = kind;
  st.start = st.assignTick = t;
}

/** Everyone to a faceoff at (x, y). */
function callFaceoff(cfg: SimConfig, st: PlayOn, t: number, x: number, y: number): void {
  enter(st, 'whistle', t);
  st.atX = x; st.atY = y;
  const [a, b] = cfg.skating.playOn.reactS;
  for (let i = 0; i < st.speed.length; i++) st.reactUntil[i] = t + Math.round((a + (b - a) * nextDet01(st.rng)) * TICK_HZ);
}

/** Back from the bench: a new period, with a faceoff at center. */
export function openPeriod(cfg: SimConfig, st: PlayOn, pos: Float64Array, t: number): void {
  st.bench = null; st.far = null;
  for (let o = 1; o < pos.length; o += 4) pos[o] = Math.min(pos[o]!, MAX_Y);
  callFaceoff(cfg, st, t, 0, 0);
  st.carrier = st.passTo = st.passFrom = -1;
}

/** The puck has reached the ice: one center wins it back to a teammate, and play is live. */
function winDraw(cp: CompiledPlay, pos: Float64Array, pk: Puck, st: PlayOn, t: number): void {
  const dir = nextDet01(st.rng) < 0.5 ? 1 : -1;
  let from = -1, to = -1;
  for (let i = 0; i < cp.n; i++) {
    if (st.job[i] === 0) st.cooldown[i] = t + Math.round(0.8 * TICK_HZ);
    if (teamDir(cp, i) !== dir) continue;
    if (st.job[i] === 0) from = i; else if (to < 0 || st.job[i]! > st.job[to]!) to = i;
  }
  enter(st, 'live', t);
  st.liveFrom = t;
  st.side = dir;
  if (to < 0) return;
  const dx = pos[to * 4]! - pk.x, dy = pos[to * 4 + 1]! - pk.y, d = Math.sqrt(dx * dx + dy * dy) || 1;
  launchPuck(pk, dx / d * 30, dy / d * 30, 0);
  st.passFrom = from; st.passTo = to; st.passTick = t; st.passClosest = d;
  st.passUntil = t + Math.round(1.6 * TICK_HZ);
  if (from >= 0) st.animUntil[from] = t + 60;
}

/** Start working toward the next shot, or the far net: the puck goes to skater `h`. */
function giveTo(st: PlayOn, kind: 'lead' | 'rush', h: number, pos: Float64Array, vel: Float64Array, pk: Puck, t: number): number {
  enter(st, kind, t);
  if (st.carrier === h || st.passTo === h) return 0;
  const from = st.carrier, away = dist(pk.x, pk.y, pos[h * 4]!, pos[h * 4 + 1]!), ahead = away / passSpeed(away, false);
  const hx = clamp(pos[h * 4]! + vel[h * 2]! * ahead, -MAX_X + 4, MAX_X - 4), hy = clamp(pos[h * 4 + 1]! + vel[h * 2 + 1]! * ahead, -MAX_Y + 4, MAX_Y - 4), d = dist(pk.x, pk.y, hx, hy);
  st.carrier = st.passTo = st.passFrom = -1;
  if (from < 0) return 0;
  st.cooldown[from] = t + Math.round(0.55 * TICK_HZ);
  if (segDist(GX, 0, pk.x, pk.y, hx, hy) < 9 || segDist(-GX, 0, pk.x, pk.y, hx, hy) < 9) return 0; // left where it is: they come and get it
  const v = passSpeed(d, false) / (d || 1);
  launchPuck(pk, (hx - pk.x) * v, (hy - pk.y) * v, 0);
  st.passFrom = from; st.passTo = h; st.passTick = t; st.passClosest = d;
  st.passUntil = t + Math.round(2.4 * TICK_HZ);
  return 0.45;
}

/** Where skater `i` carries the puck. */
function bladeOf(pos: Float64Array, i: number, out: Float64Array): void {
  const o = i * 4, hand = i % 2 === 0 ? 0.65 : -0.65, fc = pos[o + 2]!, fs = pos[o + 3]!;
  out[0] = clamp(pos[o]! + fc * 1.52 + fs * hand, -MAX_X + 0.5, MAX_X - 0.5);
  out[1] = clamp(pos[o + 1]! + fs * 1.52 - fc * hand, -MAX_Y + 0.5, MAX_Y - 0.5);
}

/** A cut to everyone on their way into the next shot's places: `h` has the puck, and what went before is over. */
export function openLead(st: PlayOn, pk: Puck, pos: Float64Array, h: number, t: number): void {
  enter(st, 'lead', t);
  st.liveFrom = t;
  st.dropped = true;
  st.inFar = st.ready = false;
  st.bench = null; st.far = null;
  st.carrier = h; st.side = 1;
  st.passTo = st.passFrom = st.shotAt = -1;
  st.mood.fill(0); st.animUntil.fill(0); st.reactUntil.fill(0);
  launchPuck(pk, 0, 0, 0);
  bladeOf(pos, h, tmp);
  pk.x = st.puckX = st.watchX = tmp[0]!;
  pk.y = st.watchY = tmp[1]!;
  pk.z = PUCK_REST_Z; pk.onIce = true;
}

/** Tick by tick along the way into the next shot's places, so they get there as it starts. Returns how loud a stick touched the puck. */
function followPath(cfg: SimConfig, cp: CompiledPlay, lead: LeadIn, st: PlayOn, pk: Puck, pos: Float64Array, vel: Float64Array, t: number): number {
  const n = cp.n, path = lead.path!, ticks = lead.readyFrom - lead.resumeAt, left = clamp(lead.readyFrom - t - 1, 0, ticks), a = left * n * 2;
  const next = (Math.max(1, left) - 1) * n * 2, here = Math.max(1, left) * n * 2;
  if (!lead.off) { // wherever they are and however fast they go, they join it smoothly
    lead.off = new Float64Array(n * 4);
    for (let i = 0; i < n; i++) for (let c = 0; c < 2; c++) {
      lead.off[i * 4 + c] = pos[i * 4 + c]! - path[a + i * 2 + c]!;
      lead.off[i * 4 + 2 + c] = vel[i * 2 + c]! - (path[next + i * 2 + c]! - path[here + i * 2 + c]!) * TICK_HZ;
    }
  }
  const u = 1 - left / ticks, w = 1 - u * u * (3 - 2 * u), run = (ticks - left) * DT * (1 - u) * (1 - u), turned = left < cfg.skating.playOn.leadInTurnS * TICK_HZ / 2;
  for (let i = 0; i < n; i++) {
    const o = i * 4;
    if (lead.from[i]! < 0) { // off to the penalty box, in their own time
      const dx = lead.at[o]! - pos[o]!, dy = lead.at[o + 1]! - pos[o + 1]!, d = Math.sqrt(dx * dx + dy * dy), go = d > 0.1 ? Math.min(d, cfg.skating.bench.fts * DT) / d : 0;
      pos[o] = pos[o]! + dx * go; pos[o + 1] = pos[o + 1]! + dy * go;
      vel[i * 2] = dx * go * TICK_HZ; vel[i * 2 + 1] = dy * go * TICK_HZ;
      if (go > 0) { blendSkaterFacing(pos[o + 2]!, pos[o + 3]!, dx, dy, cfg.skating.faceBlend, vel2); pos[o + 2] = vel2[0]!; pos[o + 3] = vel2[1]!; }
      continue;
    }
    const dx = path[a + i * 2]! + lead.off[o]! * w + lead.off[o + 2]! * run - pos[o]!, dy = path[a + i * 2 + 1]! + lead.off[o + 1]! * w + lead.off[o + 3]! * run - pos[o + 1]!;
    const d = Math.sqrt(dx * dx + dy * dy), most = cfg.skating.playOn.leadMostFts * DT, go = d > most ? most / d : 1; // catches up a little later rather than faster than anyone skates
    let nx = pos[o]! + dx * go, ny = pos[o + 1]! + dy * go;
    if (clampPointOutsideBothGoals(nx, ny, tmp)) { nx = tmp[0]!; ny = tmp[1]!; } // round the net, never through it
    vel[i * 2] = (nx - pos[o]!) * TICK_HZ; vel[i * 2 + 1] = (ny - pos[o + 1]!) * TICK_HZ;
    pos[o] = nx; pos[o + 1] = ny;
    // Attackers look where they go until they are nearly there; the others watch the puck.
    const ahead = !turned && teamDir(cp, i) > 0, fc = turned ? lead.at[o + 2]! : ahead ? vel[i * 2]! : pk.x - pos[o]!, fs = turned ? lead.at[o + 3]! : ahead ? vel[i * 2 + 1]! : pk.y - pos[o + 1]!;
    blendSkaterFacing(pos[o + 2]!, pos[o + 3]!, fc, fs, cfg.skating.faceBlend, vel2);
    pos[o + 2] = vel2[0]!; pos[o + 3] = vel2[1]!;
  }
  if (lead.passer < 0 || left > lead.passAt) return 0;
  const h = lead.holder;
  if (left === lead.passAt) { st.carrier = -1; st.animUntil[lead.passer] = t + 60; return 0.45; }
  if (left < lead.passEnd) return 0;
  bladeOf(pos, h, tmp);
  const share = 1 / (left - lead.passEnd + 1), to = (lead.passEnd * n + h) * 2; // to where that stick will be
  const dx = (tmp[0]! - pos[h * 4]! + path[to]! - pk.x) * share, dy = (tmp[1]! - pos[h * 4 + 1]! + path[to + 1]! - pk.y) * share;
  pk.x += dx; pk.y += dy; pk.vx = pk.vy = 0; // moved here, not by its flight
  if (left > lead.passEnd) return 0;
  st.carrier = h;
  return 0.35;
}

/** The player's team goes to score: whoever has the puck, or gets to it first. */
function startRush(cfg: SimConfig, cp: CompiledPlay, st: PlayOn, pos: Float64Array, vel: Float64Array, pk: Puck, t: number): number {
  let h = st.carrier >= 0 && teamDir(cp, st.carrier) < 0 ? st.carrier : -1, best = 1e9;
  for (let i = 0; i < cp.n && (h < 0 || h !== st.carrier); i++) {
    if (teamDir(cp, i) > 0) continue;
    const s = meet(pos, pk, i, st.speed[i]!, cfg.skating.playOn.looseDrag);
    if (s < best) { best = s; h = i; }
  }
  st.far ??= createFarGoalie(pk);
  st.rusher = h; st.passed = false; st.shotAt = -1;
  return giveTo(st, 'rush', h, pos, vel, pk, t);
}

/** The puck carrier of a rush: up the ice, one pass to a teammate, and the shot. */
function rush(cfg: SimConfig, cp: CompiledPlay, st: PlayOn, pos: Float64Array, pk: Puck, t: number): number {
  const h = st.rusher, x = pos[h * 4]!, y = pos[h * 4 + 1]!, O = cfg.skating.ours, long = (t - st.start) * DT > O.mostS;
  if (st.carrier !== h) return 0;
  st.tx[h] = st.passed ? -GX + O.slotFt : -GX + 40;
  st.ty[h] = st.passed ? clamp(y * 0.6, -9, 9) : sign(y) * O.laneY;
  if (t < st.controlFrom) return 0;
  if (!st.passed && x < O.passX) {
    let mate = -1, best = 0;
    for (let m = 0; m < cp.n; m++) {
      const mx = pos[m * 4]!, my = pos[m * 4 + 1]!, d = dist(x, y, mx, my);
      if (m === h || teamDir(cp, m) > 0 || mx > x + 6 || d < 9 || d > 48 || segDist(-GX, 0, pk.x, pk.y, mx, my) < cfg.skating.playOn.netClearFt) continue;
      if (d > best) { best = d; mate = m; }
    }
    st.passed = mate >= 0 || x < -GX + 45;
    if (mate >= 0) {
      const mx = pos[mate * 4]!, my = pos[mate * 4 + 1]!, d = dist(pk.x, pk.y, mx, my), v = passSpeed(d, false), s = d / v;
      const ax = clamp(mx + (st.tx[mate]! - mx) * 0.5 * s, -GX + 9, 0) - pk.x, ay = my + (st.ty[mate]! - my) * 0.5 * s - pk.y, l = Math.sqrt(ax * ax + ay * ay) || 1;
      launchPuck(pk, ax / l * v, ay / l * v, 0);
      st.carrier = -1; st.passFrom = h; st.passTo = st.rusher = mate; st.passTick = t; st.passClosest = d;
      st.passUntil = t + Math.round(1.6 * TICK_HZ);
      st.cooldown[h] = t + Math.round(0.55 * TICK_HZ);
      st.animUntil[h] = t + Math.round(cfg.skating.shotAnimSeconds * TICK_HZ);
      return 0.45;
    }
  }
  if (!(long && x < 0) && !(st.passed && x < -GX + O.shootFt && x > -GX + 6 && y > -O.shootY && y < O.shootY && t >= st.controlFrom + O.settleS * TICK_HZ)) return 0;
  st.carrier = st.passTo = st.passFrom = -1;
  st.shotAt = t;
  st.aimY = farCorner(pk);
  st.animUntil[h] = t + Math.round(cfg.skating.shotAnimSeconds * TICK_HZ);
  shootFar(cfg, pk, -GX, st.aimY, 1.2 + 1.8 * nextDet01(st.rng));
  return 0.9;
}

/** The player's team has scored: the same celebration as after a goal against, at that end. */
function scoreFar(cfg: SimConfig, st: PlayOn, pos: Float64Array, t: number): void {
  const C = cfg.skating.playOn, h = st.rusher;
  enter(st, 'goal', t);
  st.done++; st.doneTick = t;
  st.inFar = true;
  st.liveFrom = -1;
  st.scorer = h;
  st.atX = -clamp(-pos[h * 4]! - C.celebrateGlideFt, C.celebrateX[0], C.celebrateX[1]);
  st.atY = sign(pos[h * 4 + 1]!) * C.celebrateY;
  st.shotAt = -1;
  for (let i = 0; i < st.speed.length; i++) st.reactUntil[i] = t + Math.round((C.moodS[0] + (C.moodS[1] - C.moodS[0]) * nextDet01(st.rng)) * TICK_HZ);
}

/** A shootout: the player's team's skater comes over the boards and goes in alone. */
function soloTick(cfg: SimConfig, st: PlayOn, pk: Puck, ours: Sim['ours'], t: number): number {
  if (st.solo ? st.solo.over && t - st.doneTick > cfg.skating.ours.holdS * 2 * TICK_HZ && ours.length > st.done : (t - st.born) * DT >= cfg.skating.ours.soloAfterS) {
    st.far ??= createFarGoalie(pk);
    st.solo = createSolo(cfg, pk, t);
    st.dropped = true; st.inFar = false; st.liveFrom = t;
  }
  if (!st.solo) return 0;
  const goal = ours[st.solo.over ? st.done - 1 : st.done] === 'goal', was = st.solo.shotAt;
  if (stepSolo(cfg, st.solo, pk, goal, t)) { st.done++; st.doneTick = t; st.inFar = goal; }
  stepFarGoalie(st.far!, pk, st.solo.shotAt >= 0 && !(st.solo.over && goal));
  return was < 0 && st.solo.shotAt >= 0 ? 0.9 : 0;
}

/**
 * One tick for every skater and the puck after the result. `vel` is each skater's vx, vy. `mayTouch`: the shot's details are
 * final, so a stick may take the puck. Returns how loud a stick touched the puck (0 none).
 */
export function stepPlayOn(cfg: SimConfig, cp: CompiledPlay, pos: Float64Array, vel: Float64Array, pk: Puck, st: PlayOn, t: number, mayTouch: boolean, sim: Pick<Sim, 'lead' | 'ours' | 'leaving' | 'won' | 'endless' | 'goalie'>): number {
  const n = cp.n, sk = cfg.skating, C = sk.playOn, lead: LeadIn | null = sim.lead, due = sim.ours.length > st.done;
  const left = lead || due || sim.endless ? 1 : clamp((C.seconds - (t - Math.max(st.born, st.doneTick)) * DT) / C.settleS, 0, 1);
  let loud = 0;
  if (sim.leaving && st.kind !== 'bench' && (st.kind !== 'goal' || t - st.start >= C.celebrateS * TICK_HZ || (sim.won && teamDir(cp, st.scorer) !== sim.won))) { // a goal is celebrated first, but not by the losers
    enter(st, 'bench', t);
    st.carrier = st.passTo = st.passFrom = -1;
    st.far ??= createFarGoalie(pk);
    const more: Joins[] = st.solo ? [{ ...st.solo, team: -1 }] : [];
    if (n < 2 && sim.won) { // a shootout: the winners come off the bench
      const there = sim.won > 0 ? n : more.length;
      more.push(...fromBench(cfg, sim.won, there, sk.bench.mates - there));
    }
    st.solo = null;
    st.bench = createBench(cfg, n, pos, vel, st.mood, (i) => teamDir(cp, i), sim.goalie, st.far, sim.won, more);
  }
  if (st.inFar) containPuckInsideGoal(pk, -1);
  if (st.bench) {
    stepBench(cfg, st.bench);
    for (let k = 0; k < n * 4; k++) pos[k] = st.bench.pos[k]!;
    for (let k = 0; k < n * 2; k++) vel[k] = st.bench.vel[k]!;
    for (let i = 0; i < n; i++) st.mood[i] = st.bench.mood[i]!;
    const see = 1 - C.watchEase * DT, seeX = sim.won > 0 ? sk.bench.meetX : 0; // the goalie looks up the ice, at whoever celebrates there
    st.watchX = seeX + (st.watchX - seeX) * see; st.watchY *= see;
    return 0;
  }
  if (n < 2 && (due || st.solo)) loud = soloTick(cfg, st, pk, sim.ours, t);
  if (st.kind === 'goal' && t - st.start >= C.celebrateS * TICK_HZ) {
    if (n < 2) enter(st, 'leave', t); else callFaceoff(cfg, st, t, 0, 0);
  } else if (st.kind === 'drop' && t - st.start >= C.dropS * TICK_HZ) { winDraw(cp, pos, pk, st, t); loud = 0.5; }
  else if (st.kind === 'live' && due && mayTouch) {
    const over = (t - st.liveFrom) * DT - sk.ours.afterS;
    if (over > sk.ours.waitS || (over > 0 && st.carrier >= 0 && teamDir(cp, st.carrier) < 0)) loud = startRush(cfg, cp, st, pos, vel, pk, t);
  } else if (st.kind === 'live' && lead && mayTouch) {
    // Once the attackers have the puck; if that takes too long, the other team gives it away, and in the end whoever opens the shot fetches it.
    const over = (t - st.liveFrom) * DT - (st.liveFrom === st.born ? C.leadAfterS : C.leadAfterDrawS);
    if (over > 0 && (over > 2 * C.leadWaitS || (st.carrier >= 0 && (teamDir(cp, st.carrier) > 0 || over > C.leadWaitS)))) loud = giveTo(st, 'lead', lead.holder, pos, vel, pk, t);
  }
  const since = (t - st.start) * DT;
  if (st.kind === 'rush' && st.shotAt >= 0) {
    if (steerFar(pk, -GX - PUCK.radius, st.aimY)) scoreFar(cfg, st, pos, t);
    st.puckX = pk.x;
  } else if (st.kind === 'live' || (st.kind === 'lead' && (st.carrier >= 0 || t < lead!.resumeAt)) || st.kind === 'rush') {
    loud = Math.max(loud, stepPuck(cfg, cp, pos, vel, pk, st, t, mayTouch && left === 1, st.kind === 'lead' ? lead!.holder : st.kind === 'rush' ? st.rusher : -1));
    if (st.carrier < 0) {
      // Nothing goes in after the result: whatever reaches a goal mouth comes back out, as off the goalie.
      const far = GX - C.farGoalieOutFt, line = GX - PUCK.radius, y = pk.y, m = sign(pk.x);
      if (m < 0 && y > -4 && y < 4 && pk.x < -far && st.puckX >= -far) { pk.x = -far; pk.vx *= -0.3; }
      if (y > -3.4 && y < 3.4 && pk.x * m > line && st.puckX * m <= line) { pk.x = line * m; pk.vx *= -0.3; }
      collidePuckOutsideGoal(pk, st.puckX, y, pk.z, -1);
      if (mayTouch && st.passTo < 0) { pk.vx *= 1 - C.looseDrag * DT; pk.vy *= 1 - C.looseDrag * DT; }
    }
    st.puckX = pk.x;
    if (st.kind !== 'lead') {
      setTargets(cfg, cp, pos, pk, st, t);
      if (st.kind === 'rush') loud = Math.max(loud, rush(cfg, cp, st, pos, pk, t));
    } else {
      const h = lead!.holder, path = lead!.path, last = path ? path.length - n * 2 : 0, hx = path ? path[last + h * 2]! : lead!.at[h * 4]!;
      const hy = path ? path[last + h * 2 + 1]! : lead!.at[h * 4 + 1]!, out = pk.x < RINK.blueLineX, away = clamp((dist(pk.x, pk.y, hx, hy) - 10) / 12, 0, 1);
      for (let i = 0; i < n; i++) { // up the ice together: everyone keeps the place from the puck they will have, defenders between it and the net
        const x = path ? path[last + i * 2]! : lead!.at[i * 4]!, y = path ? path[last + i * 2 + 1]! : lead!.at[i * 4 + 1]!, def = teamDir(cp, i) < 0;
        const by = !def || !path || lead!.from[i]! < 0 ? 0 : clamp(pk.x - hx, -GX - x + 12, 20) * away;
        st.tx[i] = def ? x + by : i === h || pk.x > hx - 30 ? x : Math.min(x, pk.x + C.leadAheadFt, out ? RINK.blueLineX - 1 : GX); // onside
        st.ty[i] = clamp(y + (by ? (pk.y - hy) * 0.7 * away : 0), -MAX_Y + 2, MAX_Y - 2);
      }
      if (path && st.carrier === h) { // and the nearest of them steps up to whoever has it
        const x = pos[h * 4]!, y = pos[h * 4 + 1]!, e = dist(x, y, GX, 0) || 1, sx = x + (GX - x) / e * C.leadPressFt, sy = y - y / e * C.leadPressFt;
        let k = -1, best = C.leadStepUpFt[0] as number;
        for (let i = 0; i < n; i++) {
          const d = dist(st.tx[i]!, st.ty[i]!, sx, sy);
          if (teamDir(cp, i) < 0 && lead!.from[i]! >= 0 && d < best) { best = d; k = i; }
        }
        if (k >= 0) { const go = Math.min(1, C.leadStepUpFt[1] / (best || 1)); st.tx[k] = st.tx[k]! + (sx - st.tx[k]!) * go; st.ty[k] = st.ty[k]! + (sy - st.ty[k]!) * go; }
      }
      if (st.carrier !== h) { meet(pos, pk, h, st.speed[h]!, C.looseDrag); st.tx[h] = spotX[0]!; st.ty[h] = spotY[0]!; }
    }
  } else if (st.kind === 'whistle' && t >= st.assignTick) {
    st.assignTick = 1e9; // one place each, for good
    for (let dir = 1; dir >= -1; dir -= 2) { assign(st, cp, pos, dir, faceoffSpots(dir, st.atX, st.atY), t, -1); follow(st, cp, dir); }
  }
  if (st.kind === 'whistle' && st.assignTick === 1e9) {
    let far = 0;
    for (let i = 0; i < n; i++) far = Math.max(far, dist(pos[i * 4]!, pos[i * 4 + 1]!, st.tx[i]!, st.ty[i]!));
    if (mayTouch && since >= C.faceoffS && (far < 3 || since >= C.faceoffMostS)) {
      enter(st, 'drop', t);
      st.dropped = true;
      st.inFar = false;
      launchPuck(pk, 0, 0, 0);
      pk.x = st.puckX = st.atX; pk.y = st.atY; pk.z = C.dropFt; pk.onIce = false;
    }
  }
  let there = st.kind === 'lead' && st.carrier === lead!.holder;
  // The goalie looks at the celebration, then the dot, then the puck.
  const seen = 1 - C.watchEase * DT, eyeX = st.liveFrom >= 0 ? pk.x : st.kind === 'goal' ? pos[st.scorer * 4]! : st.atX, eyeY = st.liveFrom >= 0 ? pk.y : st.kind === 'goal' ? pos[st.scorer * 4 + 1]! : st.atY;
  st.watchX = eyeX + (st.watchX - eyeX) * seen; st.watchY = eyeY + (st.watchY - eyeY) * seen;
  if (st.far && n > 1) stepFarGoalie(st.far, pk, st.shotAt >= 0);
  if (st.kind === 'lead' && t >= lead!.resumeAt) {
    loud = Math.max(loud, followPath(cfg, cp, lead!, st, pk, pos, vel, t));
    if (t + 1 >= lead!.readyFrom) st.ready = true;
    return loud;
  }
  const party = st.kind === 'goal', partyDir = teamDir(cp, st.scorer);
  const so = st.scorer * 4;
  before.set(pos);
  const way = st.kind === 'lead' ? lead!.path : null, first = way ? way.length - n * 2 : 0, wayS = first / (n * 2) * DT, reach = C.leadCatchFts * wayS * (1 + clamp((since - C.leadPatienceS) * 0.15, 0, C.leadPatience));
  let furthest = 1;
  for (let i = 0; i < n && way; i++) if (lead!.from[i]! >= 0) furthest = Math.max(furthest, dist(pos[i * 4]!, pos[i * 4 + 1]!, st.tx[i]!, st.ty[i]!));
  for (let i = 0; i < n; i++) {
    const o = i * 4, v = i * 2, x = before[o]!, y = before[o + 1]!, dir = teamDir(cp, i);
    let cap = st.speed[i]!, arrive = 3.2, urgent = false, face = 0, near = 5.2, mood = 0; // face: 0 (lookX, lookY), 1 the way they go
    let lookX = pk.x, lookY = pk.y;
    if (st.kind === 'live' || st.kind === 'rush') {
      urgent = i === st.carrier || i === st.passTo || st.job[i] === 0;
      if (urgent) arrive = 1.2;
      if (i === st.carrier) { cap *= sk.carrierSpeedFactor; lookX = st.tx[i]!; lookY = st.ty[i]!; }
      else if (dist(x, y, pk.x, pk.y) > 16) face = 1;
    } else if (st.kind === 'whistle' || st.kind === 'drop') {
      // Whoever has further to go hurries, so everyone is there when the puck is dropped.
      const d = dist(x, y, st.tx[i]!, st.ty[i]!);
      cap = clamp((d + 5) / Math.max(0.5, C.faceoffS - 0.6 - since), C.lineupFts, C.lineupMostFts); arrive = 7; near = 3;
      if (d > 6) face = 1; else { lookX = st.atX + dir * 6; lookY = y; }
    } else if (st.kind === 'lead') {
      const d = dist(x, y, st.tx[i]!, st.ty[i]!), v2 = vel[v]! * vel[v]! + vel[v + 1]! * vel[v + 1]!;
      urgent = i === lead!.holder && st.carrier !== i;
      if (urgent) arrive = 1.2; else arrive = 8;
      if (urgent || lead!.from[i]! >= 0) there &&= way ? dist(x, y, way[first + v]!, way[first + v + 1]!) + wayS * C.leadTurnShare * dist(vel[v]!, vel[v + 1]!, (way[first - n * 2 + v]! - way[first + v]!) * TICK_HZ, (way[first - n * 2 + v + 1]! - way[first + v + 1]!) * TICK_HZ) < reach : d < 1.2 && v2 < 6; // no speeding to catch up
      if (way && !urgent && dir > 0) cap = Math.max(i === lead!.holder ? C.leadPaceFts : 8, cap * Math.min(1, d / furthest + 0.1)); // all there at about the same time
      near = clamp(d * 0.6, 0.5, 5.2); // the next shot may start with two of them close together
      if (d > 7 && !urgent) face = 1; else if (!urgent) { lookX = x + lead!.at[i * 4 + 2]! * 9; lookY = y + lead!.at[i * 4 + 3]! * 9; }
    } else if (st.kind === 'leave') {
      st.tx[i] = C.leaveX; st.ty[i] = due || st.solo ? RINK.halfWidth - 5 : y * 0.75; cap = C.leaveFts; arrive = 9; face = 1;
    } else if (dir === partyDir && party) {
      near = 2.4;
      if (i === st.scorer) {
        st.tx[i] = st.atX; st.ty[i] = st.atY; cap = C.scorerFts; arrive = 12; mood = 1;
        // Turns to whoever is closest.
        let d = 1e9;
        for (let m = 0; m < n; m++) if (m !== i && teamDir(cp, m) === dir) {
          const e = dist(x, y, before[m * 4]!, before[m * 4 + 1]!);
          if (e < d) { d = e; lookX = before[m * 4]!; lookY = before[m * 4 + 1]!; }
        }
        if (d > 14 || dist(x, y, st.atX, st.atY) > 9) face = 1;
      } else {
        const d = huddleSpot(x, y, before[so]!, before[so + 1]!, C.huddleFt, tmp);
        st.tx[i] = tmp[0]!; st.ty[i] = tmp[1]!; arrive = 5; urgent = d > 12; mood = cheerFor(d); if (urgent) cap *= C.huddleRush;
        lookX = before[so]!; lookY = before[so + 1]!;
      }
    } else {
      // The beaten team glides to a crawl, away to the other side.
      const s = i % 3 - 1;
      st.tx[i] = C.leaveX; st.ty[i] = -sign(st.atY) * (14 + s * 9);
      cap = C.beatenFts; arrive = 9; face = 1; mood = -1;
    }
    skirt(st, i, x, y);
    const toX = st.tx[i]! - x, toY = st.ty[i]! - y, toD = Math.sqrt(toX * toX + toY * toY);
    let wx = 0, wy = 0;
    if (t < st.reactUntil[i]!) { wx = vel[v]! * 0.9; wy = vel[v + 1]! * 0.9; }
    else if (toD > 0.2) {
      const go = (toD < arrive ? cap * (toD / arrive) : cap) / toD;
      wx = toX * go; wy = toY * go;
      if (way && !urgent && toD < arrive) { // early for the way in: circles instead of standing there
        const turn = C.leadCircleFts * (1 - toD / arrive) / toD * (toX * vel[v + 1]! - toY * vel[v]! < 0 ? -1 : 1);
        wx -= toY * turn; wy += toX * turn;
      }
    }
    for (let j = 0; j < n; j++) {
      if (j === i) continue;
      const ex = x - before[j * 4]!, ey = y - before[j * 4 + 1]!, e = Math.sqrt(ex * ex + ey * ey);
      const same = teamDir(cp, j) === dir;
      // The beaten team gives the celebration a wide berth.
      const room = same ? near : party ? C.partyRoomFt : urgent ? 2.6 : Math.min(near, 3.4);
      if (e < room && e > 0.05) { const push = ((room - e) / room) * (same ? 10 : 6.5) / e; wx += ex * push; wy += ey * push; }
    }
    cap = Math.max(cap, Math.sqrt(vel[v]! * vel[v]! + vel[v + 1]! * vel[v + 1]!)); // faster than that already: brakes, never snaps to it
    // `left` runs out at the end of play: everyone eases to a stop.
    stepSkaterVelocity(vel[v]!, vel[v + 1]!, wx * left, wy * left, cap, urgent, false, sk, vel2);
    vel[v] = vel2[0]!; vel[v + 1] = vel2[1]!;
    let nx = clamp(x + vel[v]! * DT, -MAX_X, MAX_X), ny = clamp(y + vel[v + 1]! * DT, -MAX_Y, MAX_Y);
    for (let k = 0; k < 3; k++) {
      if (k === 1 && (i === st.carrier || (urgent && st.kind !== 'goal')) && puckInCrease(sign(pk.x) * pk.x, pk.y)) continue; // in for the puck
      const hit = k === 0 ? clampPointToRink(nx, ny, SKATER_WALL_MARGIN, tmp)
        : k === 1 ? clampPointOutsideBothCreases(nx, ny, x, y, sk.creaseRoomFt, sk.creaseLeaveRate * DT, tmp)
          : clampPointOutsideBothGoals(nx, ny, tmp);
      if (!hit) continue;
      nx = tmp[0]!; ny = tmp[1]!;
      const vn = vel[v]! * tmp[2]! + vel[v + 1]! * tmp[3]!;
      if (vn < 0) { vel[v] = vel[v]! - vn * tmp[2]!; vel[v + 1] = vel[v + 1]! - vn * tmp[3]!; }
    }
    pos[o] = nx; pos[o + 1] = ny;
    const vx = vel[v]!, vy = vel[v + 1]!, fast = vx * vx + vy * vy > 9;
    if (face === 0 || (face === 1 && fast)) {
      blendSkaterFacing(pos[o + 2]!, pos[o + 3]!, face === 1 ? vx : lookX - nx, face === 1 ? vy : lookY - ny, sk.faceBlend, vel2);
      pos[o + 2] = vel2[0]!; pos[o + 3] = vel2[1]!;
    }
    if (t >= st.reactUntil[i]! || i === st.scorer) st.mood[i] = st.mood[i]! + clamp(mood - st.mood[i]!, -C.moodRate * DT, C.moodRate * DT);
  }
  if (st.kind === 'lead' && (there || since > C.leadMostS) && t + 1 >= lead!.readyFrom) st.ready = true;
  separateSkaters(cfg, pos, before, n);
  for (let o = 0; o < n * 4; o += 4) { // a bump on top of a full stride still moves nobody in a jump
    const d = dist(pos[o]!, pos[o + 1]!, before[o]!, before[o + 1]!);
    if (d > C.maxStepFt) {
      pos[o] = before[o]! + (pos[o]! - before[o]!) * C.maxStepFt / d;
      pos[o + 1] = before[o + 1]! + (pos[o + 1]! - before[o + 1]!) * C.maxStepFt / d;
    }
  }
  return loud;
}
