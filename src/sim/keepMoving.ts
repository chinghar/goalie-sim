// Everyone skates until the shot. A possession (possession.ts) decides who passes, who shoots and where everyone is as the puck
// is released; here its skaters get there by curling through open ice instead of standing on their spots, and each defender
// goes where their check goes. The passes, the shot and everyone's place at it stay the same.
import { RINK, TICK_HZ, type SimConfig } from './config';
import { clamp, dcos, dsin, PI } from './math';
import type { CompiledPlay } from './play';

const STEP = 12; // ticks between the moments looked at when a way is picked
const DIRS = 8;
const BODY = 2.6; // closer than this, two skaters run into each other

/** Parts of a skater's way, in ticks: `free` from the start of play, or `tied` to the puck at both ends. `end`: it ends with the shot. */
interface Part { from: number; to: number; kind: 'free' | 'tied'; end: boolean }

function partsOf(cp: CompiledPlay, i: number): Part[] {
  const R = cp.releaseTick, at = [R]; // the moments this skater must be where the possession has them
  for (let t = 1; t <= R; t++) if ((cp.holder[t] === i) !== (cp.holder[t - 1] === i)) at.push(cp.holder[t] === i ? t : t - 1);
  at.sort((a, b) => a - b);
  const out: Part[] = [];
  let from = 0;
  for (const to of at) {
    if (to - from > 1) out.push({ from, to, kind: out.length || from ? 'tied' : 'free', end: to === R });
    from = Math.max(from, to);
  }
  return out;
}

/** How far off the possession's place a skater is at tick t, on the way that leaves it in direction `dir`, turning `turn`. */
function offset(M: SimConfig['skating']['keepMoving'], p: Part, t: number, dir: number, turn: number, size: number, out: Float64Array): void {
  let along: number, aside = 0;
  const left = (p.to - t) / TICK_HZ;
  if (p.kind === 'free') {
    const w = left * M.turnRadS, u = p.end ? 1 : clamp(left / M.settleS, 0, 1), ease = u * u * (3 - 2 * u);
    along = M.radiusFt * size * dsin(w) * ease;
    aside = M.radiusFt * size * (1 - dcos(w)) * turn * ease;
  } else {
    const len = (p.to - p.from) / TICK_HZ, s = (t - p.from) / (p.to - p.from), shape = p.end ? s * s * (1 - s) * 6.75 : s * s * (1 - s) * (1 - s) * 16;
    along = Math.min(M.tiedFt, len * len * M.tiedGain) * size * shape;
  }
  out[0] = along * dcos(dir) - aside * dsin(dir);
  out[1] = along * dsin(dir) + aside * dcos(dir);
}

export function keepMoving(cfg: SimConfig, cp: CompiledPlay): void {
  const M = cfg.skating.keepMoving, n = cp.n, R = cp.releaseTick, tr = cp.track, tmp = new Float64Array(2);
  const looks = Math.floor(R / STEP) + 1, way = new Float64Array(looks * 2);
  const X = (t: number, i: number) => tr[(t * n + i) * 4]!, Y = (t: number, i: number) => tr[(t * n + i) * 4 + 1]!;
  const picked: { dir: number; turn: number; size: number }[] = [];
  // Attackers first, so that defenders can follow them.
  const order = Array.from({ length: n }, (_, i) => i).sort((a, b) => +(cp.teams[a] === 'def') - +(cp.teams[b] === 'def') || a - b);
  const base = tr.slice();
  const pick = (i: number, others: readonly number[]): void => {
    const parts = partsOf(cp, i), def = cp.teams[i] === 'def';
    let mark = -1, near = Infinity;
    if (def) for (let j = 0; j < n; j++) {
      if (cp.teams[j] === 'def') continue;
      const o = (R * n + i) * 4, q = (R * n + j) * 4, d = (base[o]! - base[q]!) * (base[o]! - base[q]!) + (base[o + 1]! - base[q + 1]!) * (base[o + 1]! - base[q + 1]!);
      if (d < near) { near = d; mark = j; }
    }
    const cost = (dir: number, turn: number, size: number): number => {
      let c = 0;
      for (let k = 0; k < looks; k++) {
        const t = k * STEP, part = parts.find((p) => t >= p.from && t < p.to);
        tmp[0] = tmp[1] = 0;
        if (part && size) offset(M, part, t, dir, turn, size, tmp);
        const x = way[k * 2] = X(t, i) + tmp[0]!, y = way[k * 2 + 1] = Y(t, i) + tmp[1]!;
        if (k) {
          const dx = x - way[k * 2 - 2]!, dy = y - way[k * 2 - 1]!, v = (Math.sqrt(dx * dx + dy * dy) * TICK_HZ) / STEP;
          c += v < M.slowFts ? (M.slowFts - v) / M.slowFts : v > M.fastFts ? (v - M.fastFts) / 4 : 0;
        }
        const gx = RINK.goalLineX - x;
        if (size && Math.abs(tmp[0]!) + Math.abs(tmp[1]!) > 0.3 && (x < M.onsideX || x > RINK.halfLength - 4 || y > RINK.halfWidth - 4 || y < 4 - RINK.halfWidth
          || (gx > -6 && gx < 8 && y > -6.5 && y < 6.5))) c += 20;
        for (const j of others) {
          if (j === i) continue;
          const ex = x - X(t, j), ey = y - Y(t, j), d = Math.sqrt(ex * ex + ey * ey);
          if (d < M.roomFt) c += (M.roomFt - d) * 2 + (d < BODY ? 20 : 0);
        }
      }
      return c;
    };
    let best = { dir: 0, turn: 1, size: 0 }, least = cost(0, 1, 0);
    const m = picked[mark];
    for (const size of def ? [0.8, 0.5, 0.3] : [1, 0.7, 0.4]) for (let d = 0; d < DIRS; d++) for (const turn of [1, -1]) {
      const dir = (d * 2 * PI) / DIRS, off = m?.size ? 1 - dcos(dir - m.dir) + (turn === m.turn ? 0 : 0.5) : 0; // the way their check goes
      const c = cost(dir, turn, size) + off * M.followCost;
      if (c < least) { least = c; best = { dir, turn, size }; }
    }
    picked[i] = best;
    if (!best.size) return;
    for (const p of parts) for (let t = p.from; t < p.to; t++) {
      offset(M, p, t, best.dir, best.turn, best.size, tmp);
      const o = (t * n + i) * 4;
      tr[o] = tr[o]! + tmp[0]!;
      tr[o + 1] = tr[o + 1]! + tmp[1]!;
      if (cp.holder[t] === i) { cp.puck[t * 2] = cp.puck[t * 2]! + tmp[0]!; cp.puck[t * 2 + 1] = cp.puck[t * 2 + 1]! + tmp[1]!; }
    }
  };
  order.forEach((i, k) => pick(i, order.slice(0, k)));
  const undo = (i: number): void => {
    for (let t = 0; t <= R; t++) {
      const o = (t * n + i) * 4;
      if (cp.holder[t] === i) { cp.puck[t * 2] = cp.puck[t * 2]! - tr[o]! + base[o]!; cp.puck[t * 2 + 1] = cp.puck[t * 2 + 1]! - tr[o + 1]! + base[o + 1]!; }
      tr[o] = base[o]!;
      tr[o + 1] = base[o + 1]!;
    }
    picked[i]!.size = 0;
  };
  const bumped = (i: number, room: number): number => {
    for (let t = 0; t <= R; t += 4) for (const j of order) {
      const dx = X(t, i) - X(t, j), dy = Y(t, i) - Y(t, j);
      if (j !== i && dx * dx + dy * dy < room * room) return j;
    }
    return -1;
  };
  // Whoever still runs into someone picks again, now that everyone's way is known. If there is no way around, both go the possession's way, where nobody collides.
  for (const i of order) if (bumped(i, BODY) >= 0) { undo(i); pick(i, order); }
  for (let again = true; again; ) {
    again = false;
    for (const i of order) {
      const j = bumped(i, cfg.skating.minBodySep - 0.1);
      if (j < 0 || (!picked[i]!.size && !picked[j]!.size)) continue;
      undo(i);
      undo(j);
      again = true;
    }
  }
}
