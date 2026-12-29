// Sculpting by signed distance: smooth-blended solids turned into meshes with exact normals and baked occlusion.
// No DOM or WebGL: runs in Node tests. Used once at load; nothing here runs per frame.

/** Signed distance (ft) from a point to a solid: negative inside. */
export type Sdf = (x: number, y: number, z: number) => number;
type P3 = readonly [number, number, number];

const { sqrt, abs, min, max } = Math;

/** Capsule from a to b whose radius goes from ra to rb. */
export const cone = (a: P3, b: P3, ra: number, rb = ra): Sdf => {
  const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2], l2 = dx * dx + dy * dy + dz * dz || 1e-9;
  return (x, y, z) => {
    const px = x - a[0], py = y - a[1], pz = z - a[2];
    const t = max(0, min(1, (px * dx + py * dy + pz * dz) / l2));
    const ex = px - dx * t, ey = py - dy * t, ez = pz - dz * t;
    return sqrt(ex * ex + ey * ey + ez * ez) - (ra + (rb - ra) * t);
  };
};
export const ellipsoid = (c: P3, r: P3): Sdf => (x, y, z) => {
  const px = (x - c[0]) / r[0], py = (y - c[1]) / r[1], pz = (z - c[2]) / r[2];
  const k = sqrt(px * px + py * py + pz * pz);
  const qx = px / r[0], qy = py / r[1], qz = pz / r[2];
  const g = sqrt(qx * qx + qy * qy + qz * qz);
  return g < 1e-9 ? -min(r[0], r[1], r[2]) : (k * (k - 1)) / g;
};
/** Rounded box: half sizes h include the corner radius r. `rz` tilts it about Z (radians). */
export const slab = (c: P3, h: P3, r: number, rz = 0): Sdf => {
  const cs = Math.cos(rz), sn = Math.sin(rz);
  return (x, y, z) => {
    const ux = x - c[0], uy = y - c[1];
    const qx = abs(ux * cs + uy * sn) - h[0] + r, qy = abs(uy * cs - ux * sn) - h[1] + r, qz = abs(z - c[2]) - h[2] + r;
    const ax = max(qx, 0), ay = max(qy, 0), az = max(qz, 0);
    return sqrt(ax * ax + ay * ay + az * az) + min(max(qx, qy, qz), 0) - r;
  };
};
export type Ring = readonly [y: number, cx: number, hx: number, hz: number];
/** A trunk swept up Y through superellipse rings: height, centre x, half depth, half width. */
export const trunk = (rings: readonly Ring[], power = 2.4, round = 0.05): Sdf => {
  const n = rings.length, y0 = rings[0]![0], y1 = rings[n - 1]![0];
  return (x, y, z) => {
    let i = 0;
    while (i < n - 2 && y > rings[i + 1]![0]) i++;
    const a = rings[i]!, b = rings[i + 1]!;
    let t = max(0, min(1, (y - a[0]) / (b[0] - a[0])));
    t = t * t * (3 - 2 * t);
    const cx = a[1] + (b[1] - a[1]) * t, hx = a[2] + (b[2] - a[2]) * t, hz = a[3] + (b[3] - a[3]) * t;
    const u = abs(x - cx) / hx, v = abs(z) / hz;
    const d = ((u ** power + v ** power) ** (1 / power) - 1) * min(hx, hz);
    return smax(d, max(y0 - y, y - y1), round);
  };
};

const smax = (a: number, b: number, k: number) => {
  const h = max(k - abs(a - b), 0) / k;
  return max(a, b) + h * h * k * 0.25;
};
/** Union that melts the solids together over distance k. */
export const blend = (k: number, ...s: Sdf[]): Sdf => (x, y, z) => {
  let d = s[0]!(x, y, z);
  for (let i = 1; i < s.length; i++) {
    const e = s[i]!(x, y, z), h = max(k - abs(d - e), 0) / k;
    d = min(d, e) - h * h * k * 0.25;
  }
  return d;
};
export const join = (...s: Sdf[]): Sdf => (x, y, z) => { let d = 1e9; for (const f of s) d = min(d, f(x, y, z)); return d; };
/** a with b cut out, edge rounded over k. */
export const carve = (a: Sdf, b: Sdf, k = 0.03): Sdf => (x, y, z) => smax(a(x, y, z), -b(x, y, z), k);
export const clip = (a: Sdf, b: Sdf, k = 0.03): Sdf => (x, y, z) => smax(a(x, y, z), b(x, y, z), k);
/** Both sides of the body at once: the solid and its mirror image in Z. */
export const mirror = (s: Sdf): Sdf => (x, y, z) => s(x, y, abs(z));
export const inflate = (s: Sdf, by: number | ((x: number, y: number, z: number) => number)): Sdf =>
  (typeof by === 'number' ? (x, y, z) => s(x, y, z) - by : (x, y, z) => s(x, y, z) - by(x, y, z));

export type Mesh = { pos: number[]; nor: number[]; ao: number[]; idx: number[] };

/** Surface nets over the box lo..hi. `around` (default the solid itself) is what darkens the creases. `thin` may drop points first: shading them is the slow part. */
export function sculpt(s: Sdf, lo: P3, hi: P3, cell: number, around: Sdf = s, thin?: (m: Mesh) => Mesh): Mesh {
  const nx = Math.ceil((hi[0] - lo[0]) / cell) + 1, ny = Math.ceil((hi[1] - lo[1]) / cell) + 1, nz = Math.ceil((hi[2] - lo[2]) / cell) + 1;
  const f = new Float32Array(nx * ny * nz).fill(1e9);
  const layer = nx * ny;
  const at = (i: number, j: number, k: number) => i + nx * (j + ny * k);
  // Cells i0..i1, j0..j1, k0..k1 hold the whole surface: small pieces fill a tiny part of a fine grid.
  let i0 = nx, j0 = ny, k0 = nz, i1 = 0, j1 = 0, k1 = 0;
  // Boxes far from the surface take their centre's value; the rest split until they are small enough to sample.
  const fill = (x: number, y: number, z: number, n: number) => {
    if (x >= nx || y >= ny || z >= nz) return;
    const d = s(lo[0] + (x + n / 2) * cell, lo[1] + (y + n / 2) * cell, lo[2] + (z + n / 2) * cell);
    const far = abs(d) > cell * n * (n > 2 ? 1.25 : 1.5);
    if (far && d > 0) return; // outside is already 1e9
    if (!far && n > 2) {
      const h = n / 2;
      for (let q = 0; q < 8; q++) fill(x + (q & 1) * h, y + (q >> 1 & 1) * h, z + (q >> 2) * h, h);
      return;
    }
    if (!far) { i0 = min(i0, x); j0 = min(j0, y); k0 = min(k0, z); i1 = max(i1, x + n); j1 = max(j1, y + n); k1 = max(k1, z + n); }
    for (let k = z; k < min(z + n, nz); k++) for (let j = y; j < min(y + n, ny); j++) for (let i = x; i < min(x + n, nx); i++) {
      f[at(i, j, k)] = far ? d : s(lo[0] + i * cell, lo[1] + j * cell, lo[2] + k * cell);
    }
  };
  for (let k = 0; k < nz; k += 32) for (let j = 0; j < ny; j += 32) for (let i = 0; i < nx; i += 32) fill(i, j, k, 32);
  i0 = max(1, i0) - 1; j0 = max(1, j0) - 1; k0 = max(1, k0) - 1; i1 = min(i1, nx - 1); j1 = min(j1, ny - 1); k1 = min(k1, nz - 1);
  const out: Mesh = { pos: [], nor: [], ao: [], idx: [] };
  const id = new Int32Array(nx * ny * nz).fill(-1);
  const e = cell * 0.35, near = cell * 4;
  for (let k = k0; k < k1; k++) for (let j = j0; j < j1; j++) for (let i = i0; i < i1; i++) {
    const o0 = i + nx * (j + ny * k);
    if (abs(f[o0]!) > near) continue;
    let cx = 0, cy = 0, cz = 0, n = 0;
    const edge = (a: number, b: number, x: number, y: number, z: number, ax: number) => {
      const u = f[a]!, v = f[b]!;
      if (u < 0 === v < 0) return;
      const t = u / (u - v);
      cx += x + (ax === 0 ? t : 0); cy += y + (ax === 1 ? t : 0); cz += z + (ax === 2 ? t : 0); n++;
    };
    for (let q = 0; q < 4; q++) {
      const a = q & 1, b = q >> 1;
      const ex = o0 + a * nx + b * layer, ey = o0 + a + b * layer, ez = o0 + a + b * nx;
      edge(ex, ex + 1, 0, a, b, 0);
      edge(ey, ey + nx, a, 0, b, 1);
      edge(ez, ez + layer, a, b, 0, 2);
    }
    if (!n) continue;
    let x = lo[0] + (i + cx / n) * cell, y = lo[1] + (j + cy / n) * cell, z = lo[2] + (k + cz / n) * cell;
    let gx = s(x + e, y, z) - s(x - e, y, z), gy = s(x, y + e, z) - s(x, y - e, z), gz = s(x, y, z + e) - s(x, y, z - e);
    const gl = 1 / (sqrt(gx * gx + gy * gy + gz * gz) || 1);
    gx *= gl; gy *= gl; gz *= gl;
    const d = max(-cell * 0.5, min(cell * 0.5, s(x, y, z))); // pull onto the true surface
    x -= gx * d; y -= gy * d; z -= gz * d;
    id[at(i, j, k)] = out.pos.length / 3;
    out.pos.push(x, y, z); out.nor.push(gx, gy, gz);
  }
  const quad = (a: number, b: number, c: number, d: number, flip: boolean) => {
    const p = id[a]!, q = id[b]!, r = id[c]!, t = id[d]!;
    if (p < 0 || q < 0 || r < 0 || t < 0) return;
    if (flip) out.idx.push(p, r, q, p, t, r); else out.idx.push(p, q, r, p, r, t);
  };
  for (let k = max(1, k0); k < k1; k++) for (let j = max(1, j0); j < j1; j++) for (let i = max(1, i0); i < i1; i++) {
    const c0 = f[i + nx * (j + ny * k)]!, v = c0 < 0;
    if (abs(c0) > near) continue;
    if (v !== f[at(i + 1, j, k)]! < 0) quad(at(i, j - 1, k - 1), at(i, j, k - 1), at(i, j, k), at(i, j - 1, k), !v);
    if (v !== f[at(i, j + 1, k)]! < 0) quad(at(i - 1, j, k - 1), at(i - 1, j, k), at(i, j, k), at(i, j, k - 1), !v);
    if (v !== f[at(i, j, k + 1)]! < 0) quad(at(i - 1, j - 1, k), at(i, j - 1, k), at(i, j, k), at(i - 1, j, k), !v);
  }
  const m = thin ? thin(out) : out;
  for (let i = 0; i < m.pos.length; i += 3) {
    let o = 0;
    for (const r of [0.05, 0.12, 0.24]) o += max(0, r - around(m.pos[i]! + m.nor[i]! * r, m.pos[i + 1]! + m.nor[i + 1]! * r, m.pos[i + 2]! + m.nor[i + 2]! * r)) / r;
    m.ao.push(max(0, 1 - o * 0.42));
  }
  return m;
}

/** Cut a mesh along region = 0 and return [inside, outside]: paint with exact, smooth edges and no extra thickness. */
export function paint(m: Mesh, region: Sdf, finest = 0.022): [Mesh, Mesh] {
  const v: Mesh = { pos: m.pos.slice(), nor: m.nor.slice(), ao: m.ao.slice(), idx: m.idx };
  const r: number[] = [];
  for (let i = 0; i < v.ao.length; i++) r.push(region(v.pos[i * 3]!, v.pos[i * 3 + 1]!, v.pos[i * 3 + 2]!));
  let made = new Map<number, number>();
  const between = (a: number, b: number, t: number) => {
    const lo = min(a, b), hi = max(a, b), key = lo * 4194304 + hi;
    const old = made.get(key);
    if (old !== undefined) return old;
    const u = a === lo ? t : 1 - t, id = r.length;
    for (let k = 0; k < 3; k++) {
      v.pos.push(v.pos[lo * 3 + k]! + (v.pos[hi * 3 + k]! - v.pos[lo * 3 + k]!) * u);
      v.nor.push(v.nor[lo * 3 + k]! + (v.nor[hi * 3 + k]! - v.nor[lo * 3 + k]!) * u);
    }
    v.ao.push(v.ao[lo]! + (v.ao[hi]! - v.ao[lo]!) * u);
    r.push(region(v.pos[id * 3]!, v.pos[id * 3 + 1]!, v.pos[id * 3 + 2]!));
    made.set(key, id);
    return id;
  };
  // Refine near the edge first, so lines thinner than a triangle survive. The rule is per edge: neighbours always agree.
  const long = (a: number, b: number) => {
    const x = v.pos[a * 3]! - v.pos[b * 3]!, y = v.pos[a * 3 + 1]! - v.pos[b * 3 + 1]!, z = v.pos[a * 3 + 2]! - v.pos[b * 3 + 2]!, d = sqrt(x * x + y * y + z * z);
    return d > finest && min(abs(r[a]!), abs(r[b]!)) < d;
  };
  for (let pass = 0; pass < 3; pass++) {
    const out: number[] = [];
    made = new Map();
    for (let t = 0; t < v.idx.length; t += 3) {
      let a = v.idx[t]!, b = v.idx[t + 1]!, c = v.idx[t + 2]!;
      let ab = long(a, b), bc = long(b, c), ca = long(c, a);
      const n = +ab + +bc + +ca;
      while (n && n < 3 && !(ab && (n === 1 || bc))) { [a, b, c] = [b, c, a]; [ab, bc, ca] = [bc, ca, ab]; }
      if (!n) { out.push(a, b, c); continue; }
      const p = between(a, b, 0.5);
      if (n === 1) { out.push(a, p, c, p, b, c); continue; }
      const q = between(b, c, 0.5);
      if (n === 2) { out.push(p, b, q, a, p, q, a, q, c); continue; }
      const s = between(c, a, 0.5);
      out.push(a, p, s, p, b, q, s, q, c, p, q, s);
    }
    v.idx = out;
  }
  made = new Map();
  const inn: number[] = [], out: number[] = [];
  for (let t = 0; t < v.idx.length; t += 3) {
    let a = v.idx[t]!, b = v.idx[t + 1]!, c = v.idx[t + 2]!;
    const n = +(r[a]! < 0) + +(r[b]! < 0) + +(r[c]! < 0);
    if (n === 0 || n === 3) { (n ? inn : out).push(a, b, c); continue; }
    while ((r[a]! < 0) !== (n === 1) || (r[b]! < 0) === (n === 1)  || (r[c]! < 0) === (n === 1)) [a, b, c] = [b, c, a]; // a is alone on its side
    const p = between(a, b, r[a]! / (r[a]! - r[b]!)), q = between(a, c, r[a]! / (r[a]! - r[c]!));
    (n === 1 ? inn : out).push(a, p, q);
    (n === 1 ? out : inn).push(p, b, c, p, c, q);
  }
  const pick = (idx: number[]): Mesh => {
    const to = new Int32Array(r.length).fill(-1), g: Mesh = { pos: [], nor: [], ao: [], idx: [] };
    for (const i of idx) {
      let j = to[i]!;
      if (j < 0) {
        j = to[i] = g.ao.length;
        for (let k = 0; k < 3; k++) { g.pos.push(v.pos[i * 3 + k]!); g.nor.push(v.nor[i * 3 + k]!); }
        g.ao.push(v.ao[i]!);
      }
      g.idx.push(j);
    }
    return g;
  };
  return [pick(inn), pick(out)];
}
