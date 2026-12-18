// Convex shapes with signed distance, and swept (continuous) contact along a segment.
// Distance to a convex set is convex along a line, so a golden-section search finds the
// closest approach and bisection finds the first contact. No tunnelling at any speed.

export interface Box {
  kind: 0;
  cx: number; cy: number; cz: number;
  fx: number; fy: number; // forward axis (horizontal unit)
  rx: number; ry: number; // lateral axis (horizontal unit)
  hf: number; hl: number; hz: number;
}

export interface Capsule {
  kind: 1;
  ax: number; ay: number; az: number;
  bx: number; by: number; bz: number;
  r: number;
}

export type Shape = Box | Capsule;

export function makeBox(): Box {
  return { kind: 0, cx: 0, cy: 0, cz: 0, fx: 1, fy: 0, rx: 0, ry: 1, hf: 0, hl: 0, hz: 0 };
}

export function makeCapsule(ax: number, ay: number, az: number, bx: number, by: number, bz: number, r: number): Capsule {
  return { kind: 1, ax, ay, az, bx, by, bz, r };
}

function capsuleParam(c: Capsule, px: number, py: number, pz: number): number {
  const ux = c.bx - c.ax, uy = c.by - c.ay, uz = c.bz - c.az;
  const len2 = ux * ux + uy * uy + uz * uz;
  let t = len2 > 0 ? ((px - c.ax) * ux + (py - c.ay) * uy + (pz - c.az) * uz) / len2 : 0;
  if (t < 0) t = 0; else if (t > 1) t = 1;
  return t;
}

export function sdf(s: Shape, px: number, py: number, pz: number): number {
  if (s.kind === 0) {
    const dx = px - s.cx, dy = py - s.cy;
    let qf = dx * s.fx + dy * s.fy;
    let ql = dx * s.rx + dy * s.ry;
    let qz = pz - s.cz;
    qf = (qf < 0 ? -qf : qf) - s.hf;
    ql = (ql < 0 ? -ql : ql) - s.hl;
    qz = (qz < 0 ? -qz : qz) - s.hz;
    const of = qf > 0 ? qf : 0, ol = ql > 0 ? ql : 0, oz = qz > 0 ? qz : 0;
    let inside = qf > ql ? qf : ql;
    if (qz > inside) inside = qz;
    return Math.sqrt(of * of + ol * ol + oz * oz) + (inside < 0 ? inside : 0);
  }
  const t = capsuleParam(s, px, py, pz);
  const dx = px - (s.ax + (s.bx - s.ax) * t);
  const dy = py - (s.ay + (s.by - s.ay) * t);
  const dz = pz - (s.az + (s.bz - s.az) * t);
  return Math.sqrt(dx * dx + dy * dy + dz * dz) - s.r;
}

function boundCenterAndRadius(s: Shape, out: Float64Array): void {
  if (s.kind === 0) {
    out[0] = s.cx; out[1] = s.cy; out[2] = s.cz;
    out[3] = Math.sqrt(s.hf * s.hf + s.hl * s.hl + s.hz * s.hz);
  } else {
    out[0] = (s.ax + s.bx) / 2; out[1] = (s.ay + s.by) / 2; out[2] = (s.az + s.bz) / 2;
    const ux = s.bx - s.ax, uy = s.by - s.ay, uz = s.bz - s.az;
    out[3] = Math.sqrt(ux * ux + uy * uy + uz * uz) / 2 + s.r;
  }
}

const tmp = new Float64Array(4);
const GOLD = 0.6180339887498949;

/**
 * First time t in [0,1] at which a sphere of radius R moving from a to b touches the shape,
 * or -1 if it never does. Returns 0 if it already overlaps at a.
 */
export function sweep(s: Shape, ax: number, ay: number, az: number, bx: number, by: number, bz: number, R: number): number {
  const dx = bx - ax, dy = by - ay, dz = bz - az;
  // Broad phase: segment-to-bounding-sphere distance.
  boundCenterAndRadius(s, tmp);
  const len2 = dx * dx + dy * dy + dz * dz;
  let tc = len2 > 0 ? ((tmp[0] - ax) * dx + (tmp[1] - ay) * dy + (tmp[2] - az) * dz) / len2 : 0;
  if (tc < 0) tc = 0; else if (tc > 1) tc = 1;
  const ex = ax + dx * tc - tmp[0], ey = ay + dy * tc - tmp[1], ez = az + dz * tc - tmp[2];
  const reach = tmp[3] + R;
  if (ex * ex + ey * ey + ez * ez > reach * reach) return -1;

  const f0 = sdf(s, ax, ay, az) - R;
  if (f0 <= 0) return 0;

  // Golden-section search for the minimum; stop early at any point in contact.
  let hit = -1;
  const f1 = sdf(s, bx, by, bz) - R;
  if (f1 <= 0) hit = 1;
  let lo = 0, hi = 1;
  let x1 = hi - GOLD * (hi - lo), x2 = lo + GOLD * (hi - lo);
  let g1 = sdf(s, ax + dx * x1, ay + dy * x1, az + dz * x1) - R;
  let g2 = sdf(s, ax + dx * x2, ay + dy * x2, az + dz * x2) - R;
  for (let i = 0; i < 48 && hit < 0; i++) {
    if (g1 <= 0) { hit = x1; break; }
    if (g2 <= 0) { hit = x2; break; }
    if (g1 < g2) {
      hi = x2; x2 = x1; g2 = g1;
      x1 = hi - GOLD * (hi - lo);
      g1 = sdf(s, ax + dx * x1, ay + dy * x1, az + dz * x1) - R;
    } else {
      lo = x1; x1 = x2; g1 = g2;
      x2 = lo + GOLD * (hi - lo);
      g2 = sdf(s, ax + dx * x2, ay + dy * x2, az + dz * x2) - R;
    }
  }
  if (hit < 0) return -1;

  // f(0) > 0 and f(hit) <= 0; f is convex, so the first root is in (0, hit].
  lo = 0; hi = hit;
  for (let i = 0; i < 40; i++) {
    const m = (lo + hi) / 2;
    if (sdf(s, ax + dx * m, ay + dy * m, az + dz * m) - R <= 0) hi = m; else lo = m;
  }
  return hi;
}

/** Outward unit normal of a capsule at point p, written to out[0..2]. */
export function capsuleNormal(c: Capsule, px: number, py: number, pz: number, out: Float64Array): void {
  const t = capsuleParam(c, px, py, pz);
  let nx = px - (c.ax + (c.bx - c.ax) * t);
  let ny = py - (c.ay + (c.by - c.ay) * t);
  let nz = pz - (c.az + (c.bz - c.az) * t);
  const l = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1;
  nx /= l; ny /= l; nz /= l;
  out[0] = nx; out[1] = ny; out[2] = nz;
}

/** Outward unit normal of a box at point p (nearest face, edge or corner direction), written to out[0..2]. */
export function boxNormal(b: Box, px: number, py: number, pz: number, out: Float64Array): void {
  const dx = px - b.cx, dy = py - b.cy;
  const lf = dx * b.fx + dy * b.fy, ll = dx * b.rx + dy * b.ry, lz = pz - b.cz;
  const qf = (lf < 0 ? -lf : lf) - b.hf, ql = (ll < 0 ? -ll : ll) - b.hl, qz = (lz < 0 ? -lz : lz) - b.hz;
  let nf = 0, nl = 0, nz = 0;
  if (qf > 0 || ql > 0 || qz > 0) {
    nf = qf > 0 ? (lf < 0 ? -qf : qf) : 0;
    nl = ql > 0 ? (ll < 0 ? -ql : ql) : 0;
    nz = qz > 0 ? (lz < 0 ? -qz : qz) : 0;
  } else if (qf >= ql && qf >= qz) nf = lf < 0 ? -1 : 1;
  else if (ql >= qz) nl = ll < 0 ? -1 : 1;
  else nz = lz < 0 ? -1 : 1;
  const len = Math.sqrt(nf * nf + nl * nl + nz * nz) || 1;
  nf /= len; nl /= len; nz /= len;
  out[0] = nf * b.fx + nl * b.rx;
  out[1] = nf * b.fy + nl * b.ry;
  out[2] = nz;
}
