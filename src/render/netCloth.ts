import { NET, PUCK, RINK, TICK_HZ } from '../sim/config';
import { LOOK } from './look';

/**
 * The goal netting as cloth, drawn only: it reads the puck and never changes it (`src/sim` keeps its own hard boundary).
 * One net moves at a time, the one that was scored on. Net axes are Three's, from the middle of the goal line:
 * X into the net, Y up, Z across. Everything advances one simulation tick per `step`, so replays repeat it exactly.
 */
const { halfWidth: HW, height: H, depth: D, shelfDepth: SD } = NET;
const N = 14; // cells along each side of a panel
const ROWS = N + 1, WRAP = 3 * N + 1; // side, back and other side are one sheet, joined at the seams that have no pipe
const TOP = WRAP * ROWS; // the top shelf's points follow the sheet's
export const NET_POINTS = TOP + ROWS * ROWS;
const DT = 1 / TICK_HZ, R = PUCK.radius;
const SKIRT_X = D - 0.11, SKIRT_H = 0.44; // front face and height of the white padding at the bottom of the back
const C = LOOK.net;

const rest = new Float64Array(NET_POINTS * 3), pos = new Float64Array(NET_POINTS * 3), old = new Float64Array(NET_POINTS * 3);
/** Points tied to the red frame. */
export const pinned = new Uint8Array(NET_POINTS);
const uv = new Float32Array(NET_POINTS * 2);

/** A panel's outward normal (a, b, c), first point, points per row, and the frame it hangs from. */
const PANELS = [
  { at: 0, row: WRAP, n: [0, 0, 1], u: 0, w: SD, t: H, sag: 0.1 }, // side
  { at: N, row: WRAP, n: [H, D - SD, 0], u: SD, w: 2 * HW, t: 4.3, sag: 0.2 }, // back
  { at: 2 * N, row: WRAP, n: [0, 0, -1], u: SD + 2 * HW, w: SD, t: H, sag: 0.1 }, // other side
  { at: TOP, row: ROWS, n: [0, 1, 0], u: 0, w: 2 * HW, t: SD, sag: 0.16 }, // top shelf
];
for (let p = 0; p < 4; p++) {
  const { at, row, n, u, w, t, sag } = PANELS[p]!;
  const len = Math.hypot(n[0]!, n[1]!, n[2]!);
  for (let k = 0; k < 3; k++) n[k]! /= len;
  for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) {
    const s = i / N, q = j / N, o = at + j * row + i;
    const depth = SD + (D - SD) * q, half = HW * (1 - 0.05 * q);
    const x = p === 0 ? s * depth : p === 1 ? depth : p === 2 ? (1 - s) * depth : q * SD;
    const across = p === 1 ? half * (1 - 2 * s) : p === 3 ? HW * (1 - 2 * s) : (p === 0 ? 1 : -1) * (HW - 0.05 * q * HW * (p === 0 ? s : 1 - s));
    const loose = 16 * s * (1 - s) * q * (1 - q), hang = sag * loose * (0.8 + 0.4 * Math.sin(s * 9 + q * 7)); // 0 on the panel's edge
    rest[o * 3] = x - n[0]! * hang;
    rest[o * 3 + 1] = Math.max(0.02, (p === 3 ? H : H * (1 - q)) - n[1]! * hang - 0.07 * loose);
    rest[o * 3 + 2] = across - n[2]! * hang;
    uv[o * 2] = u + s * w; uv[o * 2 + 1] = q * t;
    if (j === 0 || j === N || (p === 0 && i === 0) || (p === 2 && i === N) || (p === 3 && (i === 0 || i === N))) pinned[o] = 1;
  }
}

const cords: number[] = [], faces: number[] = [];
for (const [at, row, wide] of [[0, WRAP, WRAP - 1], [TOP, ROWS, N]] as const) {
  for (let j = 0; j <= N; j++) for (let i = 0; i <= wide; i++) {
    const o = at + j * row + i;
    if (i < wide && !(pinned[o] && pinned[o + 1])) cords.push(o, o + 1);
    if (j < N && !(pinned[o] && pinned[o + row])) cords.push(o, o + row);
    if (i < wide && j < N) faces.push(o, o + 1, o + row, o + 1, o + row + 1, o + row);
  }
}
const cordEnds = new Uint16Array(cords), cordLength = new Float64Array(cords.length / 2);
for (let c = 0; c < cordLength.length; c++) {
  const a = cordEnds[c * 2]! * 3, b = cordEnds[c * 2 + 1]! * 3;
  cordLength[c] = Math.hypot(rest[a]! - rest[b]!, rest[a + 1]! - rest[b + 1]!, rest[a + 2]! - rest[b + 2]!);
}
export const netShape = { uv, index: faces };

/** The moving net. `puck` is where to draw the puck: the simulated one, except while the netting holds it. */
export const net = {
  side: 1 as 1 | -1,
  /** The netting is away from rest. */
  moving: false,
  puck: new Float64Array(3),
  puckWas: new Float64Array(3),
};
const vel = new Float64Array(3), seen = new Float64Array(3), goal = new Float64Array(3);
const inPanel = new Uint8Array(4);
let caught = false, age = 0, still = 0;
// Result of `locate`: a cell's first point and the place inside it.
let cell = 0, fs = 0, fq = 0;

/** Finds the place on panel p nearest to a point. */
function locate(p: number, x: number, y: number, z: number): void {
  let s: number, q: number;
  if (p === 3) { q = x / SD; s = (HW - z) / (2 * HW); } else {
    q = 1 - y / H;
    const k = q < 0 ? 0 : q > 1 ? 1 : q, depth = SD + (D - SD) * k, half = HW * (1 - 0.05 * k);
    s = p === 1 ? (half - z) / (2 * half) : p === 0 ? x / depth : 1 - x / depth;
  }
  s = Math.min(N - 1e-6, Math.max(0, s * N)); q = Math.min(N - 1e-6, Math.max(0, q * N));
  const i = Math.floor(s), j = Math.floor(q);
  fs = s - i; fq = q - j;
  cell = PANELS[p]!.at + j * PANELS[p]!.row + i;
}

/** How far a puck at (x, y, z) reaches beyond panel p, ft. Negative: clear of it. Leaves `locate` at the spot it touches. */
function beyond(p: number, x: number, y: number, z: number, shape: Float64Array): number {
  const { row, n } = PANELS[p]!, nx = n[0]!, ny = n[1]!, nz = n[2]!;
  let qx = x, qy = y, qz = z, d = 0;
  // The netting has moved from where `locate` expects it: look again, shifted by how far off the last spot was.
  for (let pass = 0; pass < 4; pass++) {
    locate(p, qx, qy, qz);
    const a = cell * 3, b = a + 3, c = a + row * 3, e = c + 3;
    const wa = (1 - fs) * (1 - fq), wb = fs * (1 - fq), wc = (1 - fs) * fq, we = fs * fq;
    const ex = x - (shape[a]! * wa + shape[b]! * wb + shape[c]! * wc + shape[e]! * we);
    const ey = y - (shape[a + 1]! * wa + shape[b + 1]! * wb + shape[c + 1]! * wc + shape[e + 1]! * we);
    const ez = z - (shape[a + 2]! * wa + shape[b + 2]! * wb + shape[c + 2]! * wc + shape[e + 2]! * we);
    d = ex * nx + ey * ny + ez * nz;
    qx += ex - nx * d; qy += ey - ny * d; qz += ez - nz * d;
  }
  return d + R;
}

/** Moves a point to the nearest place where the puck fits inside the resting net. */
function fit(v: Float64Array): void {
  for (let pass = 0; pass < 2; pass++) for (let p = 0; p < 4; p++) {
    const d = beyond(p, v[0]!, v[1]!, v[2]!, rest), n = PANELS[p]!.n;
    if (d > 0) for (let k = 0; k < 3; k++) v[k]! -= n[k]! * d;
  }
  if (v[1]! < SKIRT_H) v[0] = Math.min(v[0]!, SKIRT_X - R);
}

/** How far panel p can give at a point: nothing on the frame, all of it from `C.giveFt` away. */
function give(p: number, x: number, y: number, z: number): number {
  const edge = p === 3 ? Math.min(x, SD - x, HW - Math.abs(z)) : Math.min(y, H - y, p === 1 ? H : x);
  const t = Math.min(1, Math.max(0, edge / C.giveFt));
  return C.pocketFt * (0.04 + 0.96 * t * (2 - t));
}

export function resetNet(): void {
  pos.set(rest); old.set(rest);
  net.moving = false;
  caught = false; still = 0; age = 0;
  inPanel.fill(0);
}
resetNet();

/** Starts following a goal: the puck's place one tick before, in rink axes. */
export function startNet(x: number, y: number, z: number): void {
  resetNet();
  net.side = x < 0 ? -1 : 1;
  toNet(x, y, z, net.puck);
  net.puckWas.set(net.puck);
  seen.set(net.puck);
  vel.fill(0);
}

function toNet(x: number, y: number, z: number, out: Float64Array): void {
  out[0] = x * net.side - RINK.goalLineX; out[1] = z; out[2] = -y * net.side;
}

/** The puck in the net's own axes, held against the netting: springs toward rest, gravity, and a growing pull to the real puck. */
function movePuck(): void {
  const p = net.puck;
  vel[1]! -= C.gravity * DT;
  for (let j = 0; j < 4; j++) {
    const d = beyond(j, p[0]!, p[1]!, p[2]!, rest), n = PANELS[j]!.n;
    if (d <= 0 && !inPanel[j]) continue;
    let out = vel[0]! * n[0]! + vel[1]! * n[1]! + vel[2]! * n[2]!;
    const before = out;
    if (d <= 0) {
      // Soft cords give almost nothing back: the puck drops down the netting.
      inPanel[j] = 0;
      if (out < 0) for (let k = 0; k < 3; k++) vel[k]! -= n[k]! * out * (1 - C.rebound);
      continue;
    }
    if (!inPanel[j]) {
      // The cords take most of the speed at once; what is left carries the puck to the bottom of the pocket.
      inPanel[j] = 1;
      out = Math.min(out, give(j, p[0]!, p[1]!, p[2]!) * (1 - Math.exp(-out / C.softFtS)) * C.catchRate);
      for (let k = 0; k < 3; k++) vel[k] = (vel[k]! - before * n[k]!) * C.grip + before * n[k]!;
    }
    out -= (C.catchRate * C.catchRate * d + C.catchDamp * out) * DT;
    for (let k = 0; k < 3; k++) vel[k]! += n[k]! * (out - before);
  }
  const t = Math.min(1, Math.max(0, (age * DT - C.holdS) / C.returnS)), pull = C.returnRate * t * t * DT;
  for (let k = 0; k < 3; k++) {
    p[k]! += vel[k]! * DT * (1 - t) + (goal[k]! - seen[k]!) * t; // from its own motion to the real puck's
    p[k]! += (goal[k]! - p[k]!) * pull;
    vel[k]! *= 1 - pull;
  }
  if (p[1]! < SKIRT_H && p[0]! > SKIRT_X - R) {
    if (vel[0]! > 1) kick(p[2]!, vel[0]!);
    p[0] = SKIRT_X - R;
    vel[0] = Math.min(0, vel[0]!) - 0.05 * Math.max(0, vel[0]!);
  }
  if (p[1]! < PUCK.halfThickness) { p[1] = PUCK.halfThickness; vel[1] = Math.abs(vel[1]!) * 0.2; }
}

/** A puck hitting the padding shakes the netting above it. */
function kick(z: number, speed: number): void {
  const { at, n } = PANELS[1]!, push = C.skirtKick * Math.min(speed, 160) * DT;
  for (let j = 1; j < N; j++) for (let i = 0; i <= N; i++) {
    const o = (at + j * WRAP + i) * 3, dy = pos[o + 1]! - SKIRT_H, dz = pos[o + 2]! - z;
    const w = push * Math.exp(-(dy * dy + dz * dz) / 0.8);
    for (let k = 0; k < 3; k++) old[o + k]! -= n[k]! * w;
  }
}

/** Pushes the netting out of the puck's way. */
function dent(): void {
  const p = net.puck;
  for (let j = 0; j < 4; j++) {
    const d = beyond(j, p[0]!, p[1]!, p[2]!, pos);
    if (d <= 0) continue;
    const { row, n } = PANELS[j]!;
    const w0 = (1 - fs) * (1 - fq), w1 = fs * (1 - fq), w2 = (1 - fs) * fq, w3 = fs * fq;
    let sum = 0;
    for (let c = 0; c < 4; c++) {
      const o = cell + (c & 1) + (c >> 1) * row, w = c === 0 ? w0 : c === 1 ? w1 : c === 2 ? w2 : w3;
      if (!pinned[o]) sum += w * w;
    }
    sum = Math.max(sum, 0.2); // beside the frame few points can move: don't throw one far out to make up for the rest
    for (let c = 0; c < 4; c++) {
      const o = cell + (c & 1) + (c >> 1) * row, w = c === 0 ? w0 : c === 1 ? w1 : c === 2 ? w2 : w3;
      if (!pinned[o]) for (let k = 0; k < 3; k++) pos[o * 3 + k]! += (n[k]! * d * w) / sum;
    }
  }
}

function moveCloth(): void {
  let most = 0;
  const keep = 1 - C.damping * DT, back = C.restore * DT * DT;
  for (let o = 0; o < NET_POINTS; o++) {
    if (pinned[o]) continue;
    for (let k = o * 3; k < o * 3 + 3; k++) {
      const x = pos[k]!, v = Math.max(-C.maxStepFt, Math.min(C.maxStepFt, (x - old[k]!) * keep - (x - rest[k]!) * back));
      old[k] = x;
      pos[k] = x + v;
      most = Math.max(most, Math.abs(v), Math.abs(x - rest[k]!) * 0.05);
    }
  }
  for (let pass = 0; pass < C.passes; pass++) {
    if (caught) dent();
    for (let c = 0; c < cordLength.length; c++) {
      const a = cordEnds[c * 2]!, b = cordEnds[c * 2 + 1]!, i = a * 3, j = b * 3;
      const dx = pos[j]! - pos[i]!, dy = pos[j + 1]! - pos[i + 1]!, dz = pos[j + 2]! - pos[i + 2]!;
      const len = Math.sqrt(dx * dx + dy * dy + dz * dz), off = len - cordLength[c]!;
      // Cords pull when stretched and barely push when slack.
      const f = ((off > 0 ? C.pull : C.push) * off) / (len + 1e-9) / (pinned[a] || pinned[b] ? 1 : 2);
      if (!pinned[a]) { pos[i]! += dx * f; pos[i + 1]! += dy * f; pos[i + 2]! += dz * f; }
      if (!pinned[b]) { pos[j]! -= dx * f; pos[j + 1]! -= dy * f; pos[j + 2]! -= dz * f; }
    }
  }
  if (caught) dent();
  for (let o = 0; o < NET_POINTS; o++) {
    if (pinned[o]) continue;
    const i = o * 3, dx = pos[i]! - rest[i]!, dy = pos[i + 1]! - rest[i + 1]!, dz = pos[i + 2]! - rest[i + 2]!;
    const far = Math.sqrt(dx * dx + dy * dy + dz * dz);
    if (far > C.limitFt) {
      const f = C.limitFt / far;
      pos[i] = rest[i]! + dx * f; pos[i + 1] = rest[i + 1]! + dy * f; pos[i + 2] = rest[i + 2]! + dz * f;
    }
    if (pos[i + 1]! < 0.02) pos[i + 1] = 0.02;
  }
  still = most < C.restFt ? still + 1 : 0;
}

/**
 * One tick after a goal, with the simulated puck's place in rink axes. Returns whether anything still moves.
 * With `calm` (reduced motion) the netting stays at rest and the puck is only kept in front of it.
 */
export function stepNet(x: number, y: number, z: number, calm: boolean): boolean {
  const p = net.puck;
  net.puckWas.set(p);
  toNet(x, y, z, goal);
  if (calm) {
    p.set(goal);
    if (p[0]! > 0) fit(p);
    return false;
  }
  if (!caught) {
    let hit = goal[0]! > 0 && goal[1]! < SKIRT_H && goal[0]! > SKIRT_X - R;
    for (let j = 0; j < 4 && goal[0]! > 0; j++) if (beyond(j, goal[0]!, goal[1]!, goal[2]!, rest) > 0) hit = true;
    if (hit) {
      // Carry on from the last free position at the speed the puck came in with, not the one the boundary left it.
      if (vel[0] === 0 && vel[1] === 0 && vel[2] === 0) for (let k = 0; k < 3; k++) vel[k] = (goal[k]! - seen[k]!) / DT;
      caught = true;
      net.moving = true;
    } else {
      for (let k = 0; k < 3; k++) { vel[k] = (goal[k]! - seen[k]!) / DT; p[k] = goal[k]!; }
      seen.set(goal);
      return false;
    }
  }
  age++;
  if (goal[0]! > 0) fit(goal);
  movePuck();
  seen.set(goal);
  if (net.moving) moveCloth();
  const off = Math.abs(p[0]! - goal[0]!) + Math.abs(p[1]! - goal[1]!) + Math.abs(p[2]! - goal[2]!);
  if (net.moving && still > 24 && age * DT > C.holdS + C.returnS && off < 0.02) {
    pos.set(rest); old.set(rest);
    net.moving = false;
  }
  if (!net.moving) p.set(goal);
  return net.moving;
}

/** Writes the netting at rest. */
export function writeRest(outPos: Float32Array, outNormal: Float32Array): void {
  outPos.set(rest);
  writeNormals(outPos, outNormal, 0, WRAP);
  writeNormals(outPos, outNormal, TOP, ROWS);
}

/** Writes the netting between the last two ticks (0..1) and its normals. */
export function writeNet(alpha: number, outPos: Float32Array, outNormal: Float32Array): void {
  for (let i = 0; i < pos.length; i++) outPos[i] = old[i]! + (pos[i]! - old[i]!) * alpha;
  writeNormals(outPos, outNormal, 0, WRAP);
  writeNormals(outPos, outNormal, TOP, ROWS);
}

function writeNormals(v: Float32Array, out: Float32Array, at: number, row: number): void {
  for (let j = 0; j <= N; j++) for (let i = 0; i < row; i++) {
    const o = (at + j * row + i) * 3;
    const l = i > 0 ? o - 3 : o, r = i < row - 1 ? o + 3 : o, u = j > 0 ? o - row * 3 : o, d = j < N ? o + row * 3 : o;
    const ax = v[r]! - v[l]!, ay = v[r + 1]! - v[l + 1]!, az = v[r + 2]! - v[l + 2]!;
    const bx = v[d]! - v[u]!, by = v[d + 1]! - v[u + 1]!, bz = v[d + 2]! - v[u + 2]!;
    const nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx;
    const f = 1 / (Math.sqrt(nx * nx + ny * ny + nz * nz) + 1e-9);
    out[o] = nx * f; out[o + 1] = ny * f; out[o + 2] = nz * f;
  }
}

/** How far the drawn puck pokes through the netting right now, ft (0: held inside). For tests. */
export function pokesThrough(): number {
  let most = 0;
  for (let p = 0; p < 4; p++) most = Math.max(most, beyond(p, net.puck[0]!, net.puck[1]!, net.puck[2]!, pos));
  return most;
}
