import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { PartName } from '../sim/config';
import { LOOK, type MaskStyle, type PadStyle } from './look';
import { blend, carve, clip, cone, ellipsoid, inflate, join, mirror, paint, sculpt, slab, trunk, type Mesh, type Sdf } from './sdf';

// Shaped goalie gear, one geometry per part, each fitted to the unit box (-0.5..0.5).
// Local X forward, Y up, Z to the goalie's right. No DOM or WebGL APIs: runs in Node tests.

/** `rough` is the surface roughness (0..1) the gear material reads per vertex; 1 + roughness is bare metal, 2 + is skin and 3 + is an eye. A `seam` attribute draws stitching. */
export type Piece = { g: THREE.BufferGeometry; color: string; rough?: number };
const M = new THREE.Matrix4();
const place = (g: THREE.BufferGeometry, x = 0, y = 0, z = 0, sx = 1, sy = 1, sz = 1) => {
  g.applyMatrix4(M.makeScale(sx, sy, sz).setPosition(x, y, z));
  return g;
};
export const box = (w: number, h: number, d: number, x: number, y: number, z: number, color: string, round = 0): Piece => ({
  g: place(round ? roundedBox(w, h, d, round) : new THREE.BoxGeometry(w, h, d), x, y, z), color,
});
export const capsule = (r: number, len: number, x: number, y: number, z: number, color: string, sx = 1, sz = 1): Piece => ({
  g: place(new THREE.CapsuleGeometry(r, len, 4, 10), x, y, z, sx, 1, sz), color,
});
export const ball = (r: number, x: number, y: number, z: number, color: string, sx = 1, sy = 1, sz = 1): Piece => ({
  g: place(new THREE.SphereGeometry(r, 12, 8), x, y, z, sx, sy, sz), color,
});
/** Sculpted anatomical lathe profile from `[radius, y]` pairs with elliptical (sx, sz) cross-section and smooth normals. */
export const lathe = (pts: readonly (readonly [number, number])[], x: number, y: number, z: number, color: string, sx = 1, sz = 1, segs = 14): Piece => {
  const v = pts.map(([r, py]) => new THREE.Vector2(Math.max(0.001, r), py));
  const g = new THREE.LatheGeometry(v, segs);
  g.computeVertexNormals();
  return { g: place(g, x, y, z, sx, 1, sz), color };
};
/** Curved cylindrical visor arc spanning `arc` radians around +X. */
export const visorArc = (r: number, h: number, arc: number, x: number, y: number, z: number, color: string): Piece => {
  const g = new THREE.CylinderGeometry(r, r * 1.03, h, 14, 1, true, Math.PI / 2 - arc / 2, arc);
  g.computeVertexNormals();
  return { g: place(g, x, y, z), color };
};
function roundedBox(w: number, h: number, d: number, r: number) {
  // Sphere-cornered look from a subdivided box pushed toward its inscribed rounded shape.
  const g = new THREE.BoxGeometry(w, h, d, 4, 4, 4);
  const p = g.attributes.position;
  const v = new THREE.Vector3();
  const half = new THREE.Vector3(w / 2 - r, h / 2 - r, d / 2 - r);
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const inner = new THREE.Vector3(
      Math.max(-half.x, Math.min(half.x, v.x)), Math.max(-half.y, Math.min(half.y, v.y)), Math.max(-half.z, Math.min(half.z, v.z)));
    v.sub(inner).setLength(r).add(inner);
    p.setXYZ(i, v.x, v.y, v.z);
  }
  g.computeVertexNormals();
  return g;
}

/** Merge colored pieces into one vertex-colored geometry, preserving UVs for PBR micro-textures. */
export function merge(pieces: Piece[]): THREE.BufferGeometry {
  const indexed = pieces.every((p) => p.g.index);
  const geos = pieces.map(({ g, color, rough = 0.6 }) => {
    const n = g.index && !indexed ? g.toNonIndexed() : g;
    const count = n.attributes.position.count;
    if (!n.attributes.uv) {
      const pos = n.attributes.position;
      const uvs = new Float32Array(count * 2);
      for (let i = 0; i < count; i++) {
        uvs[i * 2] = pos.getX(i) + pos.getZ(i);
        uvs[i * 2 + 1] = pos.getY(i);
      }
      n.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    }
    const c = new THREE.Color(color);
    const arr = new Float32Array(count * 3);
    for (let i = 0; i < arr.length; i += 3) { arr[i] = c.r; arr[i + 1] = c.g; arr[i + 2] = c.b; }
    n.setAttribute('color', new THREE.BufferAttribute(arr, 3));
    // Per-vertex surface: baked occlusion (sculpted pieces), roughness, and the seams: signed distance (ft) and position along them.
    const surf = new Float32Array(count * 4), ao = n.attributes.ao, seam = n.attributes.seam;
    for (let i = 0; i < count; i++) {
      surf[i * 4] = ao ? ao.getX(i) : 1; surf[i * 4 + 1] = rough;
      surf[i * 4 + 2] = seam ? seam.getX(i) : 1; surf[i * 4 + 3] = seam ? seam.getY(i) : 0;
    }
    n.deleteAttribute('ao'); n.deleteAttribute('seam');
    n.setAttribute('aSurf', new THREE.BufferAttribute(surf, 4));
    return n;
  });
  return mergeGeometries(geos, false);
}

/**
 * Coarser copy for viewing from a distance: points in one grid cell become one. Edges between colours stay closed.
 * Needs an indexed geometry from `merge`.
 */
export function coarsen(g: THREE.BufferGeometry, cell: number): THREE.BufferGeometry {
  const { position: P, normal: N, color: C, aSurf: S } = g.attributes as Record<string, THREE.BufferAttribute>;
  const spot = new Map<number, number>(), spots: number[][] = []; // summed position, count
  const vert = new Map<number, number>(), colors = new Map<string, number>(), nor: number[] = [], col: number[] = [], surf: number[] = [], at: number[] = [];
  const to: number[] = [];
  let cr = -1, cg = -1, cb = -1, c = 0; // the last point's colour and its number: neighbours usually share it
  for (let i = 0; i < P!.count; i++) {
    const x = P!.getX(i), y = P!.getY(i), z = P!.getZ(i);
    const k = ((Math.round(x / cell) + 2048) * 4096 + Math.round(y / cell) + 2048) * 4096 + Math.round(z / cell) + 2048;
    let q = spot.get(k);
    if (q === undefined) { q = spots.length; spot.set(k, q); spots.push([0, 0, 0, 0]); }
    const sum = spots[q]!;
    sum[0]! += x; sum[1]! += y; sum[2]! += z; sum[3]!++;
    if (C!.getX(i) !== cr || C!.getY(i) !== cg || C!.getZ(i) !== cb) {
      cr = C!.getX(i); cg = C!.getY(i); cb = C!.getZ(i);
      const name = `${cr},${cg},${cb}`;
      c = colors.get(name) ?? colors.size;
      colors.set(name, c);
    }
    const vk = q * 1024 + c;
    let v = vert.get(vk);
    if (v === undefined) {
      v = at.length; vert.set(vk, v); at.push(q);
      nor.push(0, 0, 0); col.push(C!.getX(i), C!.getY(i), C!.getZ(i)); surf.push(S!.getX(i), S!.getY(i), S!.getZ(i), S!.getW(i));
    }
    nor[v * 3]! += N!.getX(i); nor[v * 3 + 1]! += N!.getY(i); nor[v * 3 + 2]! += N!.getZ(i);
    to.push(v);
  }
  const idx: number[] = [], index = g.index!;
  for (let t = 0; t < index.count; t += 3) {
    const a = to[index.getX(t)]!, b = to[index.getX(t + 1)]!, d = to[index.getX(t + 2)]!;
    if (at[a] !== at[b] && at[b] !== at[d] && at[a] !== at[d]) idx.push(a, b, d);
  }
  const pos = at.flatMap((q) => { const s = spots[q]!; return [s[0]! / s[3]!, s[1]! / s[3]!, s[2]! / s[3]!]; });
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  out.normalizeNormals();
  out.setAttribute('uv', new THREE.Float32BufferAttribute(at.flatMap((_, i) => [pos[i * 3]! + pos[i * 3 + 2]!, pos[i * 3 + 1]!]), 2));
  out.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  out.setAttribute('aSurf', new THREE.Float32BufferAttribute(surf, 4));
  out.setIndex(idx);
  return out;
}

/** Merge colored pieces and fit the result to the unit box. */
function build(pieces: Piece[]): THREE.BufferGeometry {
  const out = merge(pieces);
  out.computeBoundingBox();
  const b = out.boundingBox!;
  const size = b.getSize(new THREE.Vector3());
  const mid = b.getCenter(new THREE.Vector3());
  out.applyMatrix4(new THREE.Matrix4().makeTranslation(-mid.x, -mid.y, -mid.z));
  out.applyMatrix4(new THREE.Matrix4().makeScale(1 / size.x, 1 / size.y, 1 / size.z));
  out.computeBoundingBox();
  return out;
}

/** Resolved gear colours (hex) for one design: see `gearColors` in look.ts. */
export type GearColors = {
  open?: boolean; // the mask is hollow: a realistic face goes in it (human.ts)
  main: string; trim: string; accent: string; mask: string; jersey: string; dark: string;
  stripes: boolean; padStyle?: PadStyle; maskStyle?: MaskStyle;
};

// Sculpted parts are modelled in feet at the standing part size, then fitted to the unit box by `build`.
export const tint = (hex: string, k: number) => `#${new THREE.Color(hex).multiplyScalar(k).getHexString()}`;
/** Where a layer is sewn: signed distance (ft) to the nearest seam. Drawn as a groove with stitches, or without them (`plain`: tape edges). */
export type Seam = { at: Sdf; plain?: boolean };
export type Layer = [sdf: Sdf, color: string, rough: number, cell?: number, seam?: Seam];
/** Several seams as one field: zero on each, and never crossing zero between them. */
export const seams = (...s: Sdf[]): Sdf => (x, y, z) => {
  let sign = 1, inv = 0;
  for (const f of s) { const d = f(x, y, z); if (Math.abs(d) < 1e-5) return 0; if (d < 0) sign = -sign; inv += 1 / Math.abs(d); }
  return sign / inv;
};
/** Even rows, `gap` apart, of the value `f` gives. */
export const rows = (gap: number, f: Sdf): Sdf => (x, y, z) => { const t = f(x, y, z) / gap, k = Math.floor(t + 0.5); return (t - k) * gap * (k & 1 ? -1 : 1); };
/** Paint on layer `on`: earlier paints win where they overlap. */
export type Print = [on: number, region: Sdf, color: string, rough?: number];
const sculpted = new Map<string, THREE.BufferGeometry[]>();
/** Low graphics sculpts the same shapes on a coarser grid: quicker to make and far fewer triangles. */
let coarse = false;
export const setCoarse = (on: boolean) => { coarse = on; };
/** The sculpting thread drops the triangles that flat areas do not need (`LOOK.detail.keep` of them stay). */
let thin: ((m: Mesh, triangles: number, seam?: Sdf) => Mesh) | null = null;
export const setThin = (f: typeof thin) => { thin = f; };
/** Cache key and grid size at the current detail. Fine wires and laces keep enough cells to stay whole. */
export const detailKey = (key: string) => (coarse ? `${key}~` : key);
export const detailCell = (cell: number) => (coarse ? cell * (cell < 0.016 ? LOOK.detail.lowFine : LOOK.detail.low) : cell);
export const toGeometry = (m: Mesh) => {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(m.pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(m.nor, 3));
  g.setAttribute('ao', new THREE.Float32BufferAttribute(m.ao, 1));
  g.setIndex(m.idx);
  return g;
};
/** The raw meshes of one shape, sculpted once per `key`: colours change without sculpting again. */
export const shape = (name: string, make: () => Mesh[]): THREE.BufferGeometry[] => {
  const key = detailKey(name);
  let geos = sculpted.get(key);
  if (!geos) { geos = make().map(toGeometry); sculpted.set(key, geos); }
  return geos;
};
/** One sculpted shape as plain arrays, to pass between threads (see sculptAhead.ts). */
export type RawShape = { key: string; meshes: { position: Float32Array; normal: Float32Array; ao: Float32Array; index: Uint16Array | Uint32Array }[] };
/** Every shape sculpted on this thread that is not in `sent` yet. */
export const takeShapes = (sent: Set<string>): RawShape[] => [...sculpted].filter(([key]) => !sent.has(key)).map(([key, geos]) => {
  sent.add(key);
  return { key, meshes: geos.map((g) => ({
    position: g.attributes.position!.array as Float32Array, normal: g.attributes.normal!.array as Float32Array, ao: g.attributes.ao!.array as Float32Array,
    index: g.index!.array as Uint16Array | Uint32Array,
  })) };
});
export const addShape = ({ key, meshes }: RawShape): void => {
  if (sculpted.has(key)) return;
  sculpted.set(key, meshes.map((m) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(m.position, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(m.normal, 3));
    g.setAttribute('ao', new THREE.BufferAttribute(m.ao, 1));
    g.setIndex(new THREE.BufferAttribute(m.index, 1));
    return g;
  }));
};
/** Coloured pieces of a sculpted shape. Layers darken each other where they meet. */
export const layers = (key: string, h: readonly [number, number, number], cell: number, list: Layer[], prints: Print[] = [], finest = 0.022): Piece[] => {
  const geos = shape(key, () => {
    const solid = join(...list.map((l) => l[0]));
    const less = thin;
    const base = list.map(([sdf, , , c, seam]) => sculpt(sdf, [-h[0], -h[1], -h[2]], h, detailCell(c ?? cell), solid,
      less ? (m) => less(m, (m.idx.length / 3) * LOOK.detail.keep, seam?.at) : undefined));
    const cut = prints.map(([on, region]) => { const [inside, rest] = paint(base[on]!, region, detailCell(finest)); base[on] = rest; return inside; });
    return [...base, ...cut];
  });
  const looks = [...list.map((l) => [l[1], l[2]] as const), ...prints.map((q) => [q[2], q[3] ?? list[q[0]]![2]] as const)];
  const sewn = [...list.map((l) => l[4]), ...prints.map((q) => list[q[0]]![4])];
  return looks.map(([color, rough], i) => {
    const g = geos[i]!.clone(), seam = sewn[i];
    if (seam) {
      const p = g.attributes.position!, out = new Float32Array(p.count * 2);
      for (let k = 0; k < p.count; k++) { const x = p.getX(k), y = p.getY(k), z = p.getZ(k); out[k * 2] = seam.at(x, y, z); out[k * 2 + 1] = seam.plain ? -99 : x * 0.6 + y + z; }
      g.setAttribute('seam', new THREE.BufferAttribute(out, 2));
    }
    return { g, color, rough };
  }).filter((q) => q.g.index!.count > 0);
};
export const band = (y0: number, y1: number): Sdf => (_x, y) => Math.max(y0 - y, y - y1);

export const SKIN = '#c99c7c', SOCK = '#2a303b', STEEL = '#c8d2dc';
const PANTS = '#2a3240';

/** Left pad: face toward +X, outer edge toward -Z. The right pad is the same mesh mirrored. */
function pad(c: GearColors): Piece[] {
  const { main: W, trim: G, accent: A, dark: D } = c;
  const style: PadStyle = c.padStyle ?? (c.stripes ? 'stripes' : 'plain');
  // Face board, bent forward at the boot and back at the thigh rise.
  const flat = slab([0, 0, 0], [0.09, 1.29, 0.455], 0.075);
  const face: Sdf = (x, y, z) => flat(x - 0.17 + 0.1 * Math.max(0, y - 0.45) ** 2 - 0.05 * Math.max(0, -y - 0.7) - 0.05 * z * z, y, z) * 0.9;
  const roll = (y: number, r: number): Sdf => cone([0.262, y, -0.27], [0.262, y, 0.4], r);
  const rolls = join(roll(0.6, 0.062), roll(0.48, 0.066), roll(0.36, 0.062), roll(-0.72, 0.05), roll(-0.82, 0.052));
  const outer = blend(0.05, cone([0.2, -1.16, -0.385], [0.23, 0.4, -0.385], 0.075, 0.082), cone([0.23, 0.4, -0.385], [0.14, 1.2, -0.385], 0.082, 0.07));
  // Calf wraps curl round behind the leg; the knee stack sits inside.
  const curl = (y: number, h: number, z: number, side: number): Sdf => blend(0.05, slab([-0.06, y, z * side], [0.2, h, 0.045], 0.04), slab([-0.275, y, (z - 0.115) * side], [0.04, h - 0.03, 0.15], 0.036));
  const wings = join(
    curl(-0.44, 0.44, 0.4, -1), curl(-0.44, 0.44, 0.4, 1),
    slab([-0.1, 0.42, 0.36], [0.2, 0.24, 0.09], 0.05), curl(0.42, 0.22, 0.4, -1),
  );
  const leg = blend(0.12, cone([-0.06, -0.85, 0], [-0.08, -0.2, 0], 0.15, 0.175), cone([-0.08, -0.2, 0], [-0.04, 0.95, 0], 0.175, 0.22));
  const boot = blend(0.08, cone([-0.17, -1.08, 0], [0.12, -1.1, 0], 0.13, 0.12), cone([-0.15, -1.05, 0], [-0.13, -0.78, 0], 0.14, 0.155));
  // Straps lie on the leg between the wraps, each with a buckle.
  const strap = (y: number): Sdf => clip(inflate(blend(0.06, leg, slab([-0.2, y, 0], [0.095, 0.09, 0.33], 0.05)), 0.015), (x, yy) => Math.max(x + 0.06, Math.abs(yy - y) - 0.038), 0.008);
  const HEIGHTS = [-0.7, -0.34, 0.08, 0.5];
  const straps = join(...HEIGHTS.map(strap));
  const buckles = join(...HEIGHTS.map((y) => slab([-0.312, y, 0.03], [0.012, 0.05, 0.05], 0.01)));
  const boxed = seams((_x, _y, z) => z + 0.2, (_x, _y, z) => z - 0.29, (_x, y) => y - 0.75, (_x, y) => y - 0.2, (_x, y) => y + 0.62, (_x, y) => y + 0.96);
  const out: Layer[] = [
    [face, W, 0.4, 0.034, { at: boxed }], [rolls, tint(W, 0.93), 0.42, 0.03, { at: (_x, _y, z) => z - 0.05 }], [outer, tint(G, 0.97), 0.42, 0.03, { at: rows(0.24, (_x, y) => y) }],
    [wings, tint(W, 0.9), 0.46, 0.03, { at: seams((_x, y) => y + 0.1, (_x, y) => y + 0.8, (_x, y) => y - 0.27, (_x, y) => y - 0.57) }],
    [leg, SOCK, 0.92, 0.05], [boot, D, 0.38, 0.04],
    [slab([-0.02, -1.235, 0], [0.3, 0.06, 0.055], 0.03), tint(W, 0.95), 0.4, 0.025], // skate cowling
    [straps, tint(D, 1.3), 0.6, 0.022, { at: rows(0.4, (_x, _y, z) => z) }], [buckles, STEEL, 1.3, 0.016],
  ];
  const prints: Print[] = [];
  const print = (region: Sdf, color: string) => prints.push([0, (x, y, z) => Math.max(region(x, y, z), 0.16 - x), color]);
  if (style === 'stripes') {
    print(band(0.8, 0.93), A); print(band(-0.42, -0.3), A); print(band(-0.24, -0.18), G);
  } else if (style === 'vintage') {
    for (const y of [0.85, 0.05, -0.5]) print(band(y - 0.05, y + 0.05), A);
    for (const z of [-0.18, 0.02, 0.22]) print((_x, y, zz) => Math.max(Math.abs(zz - z) - 0.016, Math.abs(y) - 1.05), G);
  } else if (style === 'chevron') {
    print((_x, y, z) => Math.abs(y - 0.74 - Math.abs(z - 0.04) * 0.55) - 0.065, A);
    print((_x, y, z) => Math.abs(y + 0.42 - Math.abs(z - 0.04) * 0.55) - 0.05, G);
  } else if (style === 'split') {
    print((_x, _y, z) => Math.abs(z - 0.03) - 0.022, G); print((_x, _y, z) => 0.03 - z, A);
  } else {
    print((_x, y, z) => Math.abs(y - 0.93 - z * 0.25) - 0.026, A); // thin piping on the thigh rise
    print((_x, y, z) => Math.max(Math.abs(z + 0.2 - (y + 0.2) * 0.12) - 0.016, Math.abs(y + 0.2) - 0.42), G);
  }
  prints.push([0, band(1.17, 1.3), A], [0, band(-1.3, -1.12), A]);
  return layers(`pad-${style}`, [0.44, 1.34, 0.54], 0.034, out, prints);
}
/** Catching glove, pocket opening toward +X, thumb toward +Z. */
function glove({ main: W, trim: G, accent: A, dark: D }: GearColors): Piece[] {
  const hull = slab([-0.02, 0.1, 0], [0.2, 0.49, 0.415], 0.17);
  const hollow = ellipsoid([0.2, 0.14, -0.02], [0.27, 0.37, 0.31]);
  // Thumb side and finger side part at the top; the web closes the gap between them.
  const gap = blend(0.05, slab([0, 0.56, 0], [0.4, 0.2, 0.2], 0.05), cone([-0.4, 0.4, 0], [0.4, 0.4, 0], 0.17));
  const shell = carve(carve(hull, hollow, 0.05), gap, 0.045);
  const rim = clip(inflate(shell, 0.02), (x) => 0.095 - x, 0.02);
  // The back of the hand: four finger stalls, the thumb beside them, and a padded plate over the knuckles.
  const stalls = [-0.285, -0.135, 0.015, 0.165];
  const fingers = blend(0.018, ...stalls.map((z, i) => slab([-0.185, 0.2 - Math.abs(i - 1.4) * 0.03, z], [0.05, 0.29, 0.082], 0.045)));
  const thumb = slab([-0.175, 0.1, 0.325], [0.05, 0.25, 0.07], 0.045);
  const plate = slab([-0.205, -0.1, -0.06], [0.045, 0.1, 0.31], 0.04);
  const cuff = slab([-0.01, -0.43, 0], [0.19, 0.165, 0.4], 0.075);
  // Laced web between thumb and fingers, closing the top of the pocket.
  const web = join(
    ...[-0.18, -0.108, -0.036, 0.036, 0.108, 0.18].map((z) => blend(0.01, cone([0.02, 0.57, z], [-0.05, 0.36, z], 0.018), cone([-0.05, 0.36, z], [-0.1, 0.2, z * 0.85], 0.018))),
    ...[0.27, 0.34, 0.41, 0.48].map((y) => cone([-0.082 + (y - 0.27) * 0.33, y, -0.24], [-0.082 + (y - 0.27) * 0.33, y, 0.24], 0.017)),
    cone([0.022, 0.572, -0.24], [0.022, 0.572, 0.24], 0.026), // the bar across the top
  );
  // Rawhide looped over the pocket's edge, up to the web on each side.
  const laces = join(...Array.from({ length: 12 }, (_, i) => {
    const a = Math.PI * (0.83 + (i / 11) * 1.34), c = Math.cos(a), n = Math.sin(a);
    return cone([0.192, 0.13 + 0.385 * n, -0.02 + 0.325 * c], [0.196, 0.13 + 0.425 * n, -0.02 + 0.362 * c], 0.014);
  }));
  const wrist = clip(inflate(cuff, 0.012), (x, y) => Math.max(x + 0.02, Math.abs(y + 0.4) - 0.05), 0.008);
  return layers('glove', [0.3, 0.66, 0.48], 0.028, [
    [shell, W, 0.4, undefined, { at: (x, y, z) => (x > -0.02 || hollow(x, y, z) < 0.03 ? 1 : x + 0.07) }],
    [rim, tint(G, 0.95), 0.42, undefined, { at: (x, y, z) => ellipsoid([0.2, 0.14, -0.02], [0.4, 0.45, 0.385])(x > 0 ? 0.2 : x, y, z) }],
    [fingers, tint(W, 0.95), 0.44, 0.022, { at: seams(...stalls.map((c): Sdf => (_x, _y, z) => z - c), (_x, y) => y - 0.2) }],
    [thumb, tint(W, 0.95), 0.44, 0.022, { at: (_x, y) => y - 0.12 }],
    [plate, A, 0.42, 0.0158, { at: (x, y, z) => Math.max(Math.abs(y + 0.1) - 0.075, Math.abs(z + 0.06) - 0.28, x + 0.1) }],
    [cuff, A, 0.42, undefined, { at: seams((_x, y) => y + 0.545, (_x, _y, z) => z) }],
    [wrist, tint(D, 1.4), 0.6, 0.02, { at: seams((_x, y) => y + 0.365, (_x, y) => y + 0.435) }], [web, tint(A, 0.85), 0.5, 0.012], [laces, '#c9a26b', 0.62, 0.012],
  ], [
    [0, (x, y, z) => Math.max(hollow(x, y, z) - 0.02, x - 0.13), tint(D, 1.2), 0.62], [0, (x) => Math.abs(x + 0.015) - 0.022, G], // binding round the edge
    [5, band(-0.335, -0.29), W], [5, band(-0.61, -0.575), W],
  ]);
}

/** Blocker: board toward +X, gloved hand behind it. */
function blocker({ main: W, trim: G, accent: A, dark: D }: GearColors): Piece[] {
  const board = slab([0.055, 0, 0], [0.055, 0.645, 0.345], 0.035);
  const side = slab([-0.015, 0.05, 0.315], [0.085, 0.5, 0.032], 0.022);
  const palm = slab([-0.03, 0.06, 0], [0.04, 0.24, 0.2], 0.03);
  const hand = blend(0.02, ...[0.24, 0.13, 0.02, -0.09].map((y) => cone([-0.07, y, -0.2], [-0.07, y, 0.17], 0.05)));
  const cuff = slab([-0.045, -0.42, 0], [0.07, 0.19, 0.25], 0.045);
  const wrist = clip(inflate(cuff, 0.012), (x, y) => Math.max(x + 0.02, Math.abs(y + 0.36) - 0.05), 0.008);
  const binding = clip(inflate(board, 0.01), (x, y, z) => Math.max(Math.abs(x - 0.05) - 0.022, Math.min(0.62 - Math.abs(y), 0.32 - Math.abs(z))), 0.006);
  const frame: Sdf = (_x, y, z) => Math.max(Math.abs(y) - 0.575, Math.abs(z) - 0.275);
  return layers('blocker', [0.16, 0.69, 0.39], 0.024, [
    [board, W, 0.38, undefined, { at: seams(frame, (_x, y) => y + 0.12, (_x, y) => y + 0.44) }], [side, tint(W, 0.88), 0.45, undefined, { at: rows(0.33, (_x, y) => y - 0.05) }],
    [palm, tint(D, 1.0), 0.62], [hand, tint(D, 1.5), 0.45, 0.02, { at: seams((_x, _y, z) => z + 0.09, (_x, _y, z) => z - 0.06) }],
    [cuff, tint(G, 0.95), 0.44, undefined, { at: seams((_x, y) => y + 0.555, (_x, _y, z) => z) }],
    [wrist, tint(D, 1.4), 0.6, 0.02, { at: seams((_x, y) => y + 0.325, (_x, y) => y + 0.395) }], [binding, tint(G, 0.9), 0.42, 0.016],
  ], [
    [0, (x, y, z) => Math.max(0.05 - x, Math.abs(y - 0.24 + z * 0.3) - 0.02), G], [0, (x, y, z) => Math.max(0.05 - x, Math.abs(y - 0.36 + z * 0.3) - 0.06), A],
    [0, band(-0.6, -0.5), A], [4, band(-0.53, -0.48), A],
  ]);
}

/** Cloth tape: the overlapping edges of each turn. */
const TAPE = (gap: number, f: Sdf): Seam => ({ at: rows(gap, f), plain: true });
const blade = ({ dark: D }: GearColors): Piece[] => {
  const curve = slab([0, 0, 0], [0.05, 0.125, 0.64], 0.045);
  const b: Sdf = (x, y, z) => curve(x - 0.16 * z * z + 0.03, y, z) * 0.9;
  return layers('blade', [0.2, 0.17, 0.7], 0.02, [
    [b, tint(D, 1.2), 0.5, undefined, TAPE(0.062, (_x, y, z) => z + y * 0.25)],
  ], [[0, (_x, _y, z) => Math.abs(z + 0.08) - 0.44, LOOK.gear.white, 0.85]]);
};
const paddle = ({ dark: D, accent: A, trim: G }: GearColors): Piece[] => {
  const p = slab([0, 0, 0], [0.055, 0.845, 0.145], 0.045);
  return layers('paddle', [0.09, 0.9, 0.18], 0.022, [
    [p, LOOK.gear.white, 0.36, undefined, TAPE(0.07, (_x, y, z) => (y > 0.6 ? y + z * 0.2 : 9))],
  ], [[0, band(-0.42, 0.28), A], [0, band(0.32, 0.36), G], [0, band(-0.5, -0.46), G], [0, band(0.62, 0.86), D, 0.8]]);
};

// Block digits for back numbers: strokes in a 2 x 3 cell, drawn as slabs in the (Y, Z) plane.
const STROKES: Record<string, string> = {
  0: 'abcdef', 1: 'bc', 2: 'abged', 3: 'abgcd', 4: 'fgbc', 5: 'afgcd', 6: 'afgedc', 7: 'abc', 8: 'abcdefg', 9: 'abcdfg',
};
export function digit(ch: string, z0: number, y0: number, w: number, h: number, t: number): Sdf {
  const at: Record<string, [number, number, number, number]> = {
    a: [h, 0, t, w], g: [0, 0, t, w], d: [-h, 0, t, w], b: [h / 2, w - t, h / 2 + t, t], c: [-h / 2, w - t, h / 2 + t, t], f: [h / 2, t - w, h / 2 + t, t], e: [-h / 2, t - w, h / 2 + t, t],
  };
  return join(...[...STROKES[ch]!].map((k): Sdf => { const [y, z, hy, hz] = at[k]!; return (_x, py, pz) => Math.max(Math.abs(py - y0 - y) - hy, Math.abs(pz - z0 - z) - hz); }));
}

/** Shallow cloth folds: draped at the hem, pulled across the waist. */
export const folds = (y: number, z: number, x: number, hem: number, amp: number) => {
  const low = Math.max(0, Math.min(1, (hem + 1.1 - y) / 1.1));
  return amp * (low * Math.sin(z * 13 + x * 9 + Math.sin(y * 3.1) * 1.4) + 0.7 * Math.sin(y * 11 + z * 4.5 + Math.sin(z * 5 + x * 6) * 1.6) * (0.35 + 0.65 * low));
};

/** Jersey over a chest protector: wide padded shoulders, bulk at the belly, loose hem. The arms are separate (goalieLinks.ts). */
function torso({ jersey: J, trim: G, accent: A }: GearColors): Piece[] {
  const trunkS = trunk([
    [-1.13, -0.01, 0.42, 0.74], [-0.75, 0, 0.4, 0.71], [-0.1, 0.02, 0.43, 0.74], [0.45, 0.02, 0.43, 0.78], [0.78, 0, 0.38, 0.72], [0.98, -0.01, 0.29, 0.48], [1.12, 0, 0.22, 0.28],
  ], 2.5, 0.06);
  const caps = mirror(ellipsoid([0, 0.55, 0.62], [0.33, 0.27, 0.23]));
  const body = blend(0.16, trunkS, caps);
  const cloth = inflate(body, (x, y, z) => folds(y, z, x, -1.13, 0.021) - 0.006);
  const num = join(digit('3', -0.2, 0.08, 0.155, 0.25, 0.047), digit('5', 0.2, 0.08, 0.155, 0.25, 0.047));
  const behind = (r: Sdf): Sdf => (x, y, z) => Math.max(r(x, y, z), x);
  return layers('torso', [0.52, 1.2, 0.92], 0.045, [
    [cloth, J, 0.86, 0.042],
    [carve(cone([-0.01, 0.99, 0], [0, 1.14, 0], 0.27, 0.235), cone([0, 1.0, 0], [0, 1.3, 0], 0.18), 0.02), tint(G, 0.95), 0.8, 0.03], // collar
  ], [
    [0, behind(num), A], [0, behind(inflate(num, 0.028)), tint(G, 0.98)],
    [0, (_x, y, z) => 0.62 - y + Math.abs(z) * 0.18, A], [0, (_x, y, z) => 0.585 - y + Math.abs(z) * 0.18, G],
  ]);
}

/** Mask: painted shell with a cat-eye cage, chin, and a strapped backplate. */
function head({ mask, trim: G, accent: A, dark: D, maskStyle = 'solid', open }: GearColors): Piece[] {
  const skull = blend(0.1, ellipsoid([-0.02, 0.07, 0], [0.315, 0.345, 0.285]), ellipsoid([0.13, -0.2, 0], [0.19, 0.2, 0.19]));
  const opening = blend(0.06, ellipsoid([0.36, 0.035, 0], [0.21, 0.145, 0.235]), ellipsoid([0.38, -0.12, 0], [0.18, 0.14, 0.165]));
  const hollow = inflate(skull, -0.045);
  const gap: Sdf = (x, y) => Math.abs(x + 0.115 + y * 0.12) - 0.014; // seam between mask and backplate
  const shell = carve(carve(carve(skull, opening, 0.03), hollow, 0.01), gap, 0.012);
  const ridge = clip(blend(0.03, inflate(skull, 0.004), cone([0.24, 0.29, 0], [-0.04, 0.4, 0], 0.03, 0.022)), (x, y, z) => Math.max(-0.08 - x, Math.abs(z) - 0.035, 0.22 - y), 0.012);
  // Cat-eye cage: bars bow round the face, open at the eyes, and end on the shell's edge.
  const bars: Sdf[] = [];
  const at = (y: number, z: number): [number, number, number] => [0.345 - 2.9 * z * z - 0.5 * (y + 0.03) ** 2, y, z];
  const wire = (n: number, f: (t: number) => [number, number, number]) => { for (let i = 0; i < n; i++) bars.push(cone(f(i / n), f((i + 1) / n), 0.0125)); };
  const across = (y: number, half: number, bow = 0) => wire(6, (t) => { const z = (t * 2 - 1) * half; return at(y + bow * (1 - (z / half) ** 2), z); });
  across(0.1, 0.225, 0.055); across(-0.03, 0.225, -0.025); across(-0.11, 0.195, -0.01); across(-0.185, 0.155, -0.015); across(-0.24, 0.1);
  for (const z of [-0.115, -0.04, 0.04, 0.115]) {
    wire(2, (t) => at(-0.05 - t * (0.21 - Math.abs(z) * 0.5), z * (1 - t * 0.15))); // chin
    wire(1, (t) => at(0.145 - Math.abs(z) * 0.2 + t * 0.055, z)); // brow
  }
  for (const s of [-1, 1]) wire(2, (t) => at(0.1 - t * 0.13, s * (0.17 + 0.03 * t))); // corners of the eyes
  const strapX = join(...[1, -1].map((s) => cone([-0.31, 0.2, 0.12 * s], [-0.31, -0.1, -0.12 * s], 0.02)), cone([-0.29, 0.05, -0.28], [-0.33, 0.05, 0.28], 0.02));
  const out: Layer[] = [
    [shell, mask, 0.16, 0.022, { at: (x, y) => Math.abs(x + 0.115 + y * 0.12) - 0.045, plain: true }], [inflate(skull, -0.05), '#17191e', 0.9, 0.04],
    [carve(ellipsoid([0.13, 0.0, 0], [0.15, 0.2, 0.17]), slab([0.3, 0.05, 0], [0.05, 0.03, 0.2], 0.02), 0.03), SKIN, 2.6, 0.03],
    [mirror(ellipsoid([0.262, 0.045, 0.068], [0.022, 0.012, 0.027])), '#b4b7bb', 0.2, 0.008], [mirror(ellipsoid([0.279, 0.045, 0.066], [0.009, 0.0125, 0.0125])), '#1b1410', 0.15, 0.006],
    [ridge, A, 0.2, 0.018], [join(...bars), '#c4ccd4', 1.26, 0.0095],
    [clip(inflate(strapX, 0.004), inflate(skull, 0.016), 0.006), D, 0.7, 0.014],
  ];
  const prints: Print[] = [];
  const art = (r: Sdf, color: string) => prints.push([0, r, color]);
  // Air slots in the brow, and holes in the backplate.
  prints.push([0, (x, y, z) => Math.max(Math.min(...[0.09, 0.155].map((q) => Math.abs(Math.abs(z) - q - (x - 0.2) * 0.15))) - 0.011, Math.abs(x - 0.17) - 0.05, 0.2 - y), '#0c0e12', 0.6]);
  prints.push([0, (x, y, z) => Math.max(Math.min(...[-0.12, 0.02, 0.16].map((q) => Math.hypot(y - q, Math.abs(z) - 0.17))) - 0.017, x + 0.17), '#0c0e12', 0.6]);
  if (maskStyle === 'stripes') {
    art((_x, y, z) => Math.max(Math.abs(Math.abs(z) - 0.12) - 0.035, 0.12 - y), A);
    art((x, y, z) => Math.max(Math.abs(y - 0.02 + x * 0.3) - 0.03, 0.2 - Math.abs(z)), G);
  } else if (maskStyle === 'flames') {
    const lick = (o: number, w: number): Sdf => (x, y, z) => Math.max(Math.abs(y - o - 0.05 * Math.sin(x * 16)) - w * (0.55 + 0.9 * (x + 0.3)), 0.12 - Math.abs(z), -0.08 - x);
    art(lick(0.2, 0.05), A); art(lick(0.06, 0.035), G); art(lick(-0.1, 0.05), A);
  } else if (maskStyle === 'bolts') {
    const bolt = (o: number, w: number): Sdf => (x, y, z) => Math.max(Math.abs(y - o - x * 0.9 - (((x * 7 + 9) % 1) - 0.5) * 0.12) - w, 0.15 - Math.abs(z));
    art(bolt(0.14, 0.04), A); art(bolt(0.0, 0.025), G);
  } else if (maskStyle === 'vintage') {
    art(band(-0.3, -0.22), A);
    art((x, y, z) => Math.min(...[-0.16, 0, 0.16].map((q) => Math.hypot(z - q, y - 0.29))) - 0.024 + (x < 0 ? 1 : 0), D);
  } else {
    art((x, y, z) => Math.max(Math.abs(y + 0.02 - x * 0.75) - 0.022, 0.12 - Math.abs(z)), A);
  }
  const pieces = layers(`head-${maskStyle}`, [0.4, 0.48, 0.34], 0.022, out, prints);
  return open ? pieces.filter((_, i) => i < 1 || i > 4) : pieces; // without the lining, face and eyes
}

/** Loose jersey sleeve segment hanging down -Y from the joint, length 1.15 ft, with padded joint ends. */
const sleeve = (color: string, stripe: string, r0: number, r1: number, cuff: boolean): Piece[] => {
  const s = inflate(cone([0, 0, 0], [0, -1.15, 0], r0, r1), (x, y, z) => 0.021 * Math.sin(y * 17 + Math.atan2(z, x) * 1.0 + Math.sin(y * 7) * 1.5));
  return layers(cuff ? 'forearm' : 'upperArm', [0.46, 1.6, 0.46], 0.052, [[s, color, 0.86]], [[0, cuff ? band(-1.0, -0.86) : band(-0.86, -0.62), stripe]], 0.032);
};
/** Padded goalie pants leg from the hip down -Y, length 1 ft: wide and square, with a stripe down the outside. */
const pantsLeg = (c: GearColors): Piece[] => {
  const leg = inflate(blend(0.12, cone([-0.04, 0.05, 0], [-0.05, -1, 0], 0.39, 0.36), slab([0.1, -0.5, 0], [0.31, 0.5, 0.34], 0.14)), (x, y, z) => 0.012 * Math.sin(y * 9 + z * 5 + x * 7));
  return layers('pants', [0.6, 1.6, 0.6], 0.064, [[leg, PANTS, 0.85, undefined, { at: seams((_x, y) => y + 0.55, (x) => x - 0.12) }]], [[0, (x, _y, z) => Math.max(Math.abs(x + 0.04) - 0.055, 0.2 - Math.abs(z)), c.accent]], 0.032);
};
/** Under the torso: the jersey's loose tail over the seat of the pants. y = 0 is the torso's bottom edge. */
const hips = (c: GearColors): Piece[] => {
  const tail = inflate(trunk([[-0.36, -0.02, 0.5, 0.86], [-0.12, -0.01, 0.46, 0.8], [0.06, 0, 0.42, 0.74], [0.3, 0, 0.35, 0.64]], 2.5, 0.05), (x, y, z) => folds(y, z, x, -0.36, 0.017));
  const seat = trunk([[-0.66, -0.02, 0.38, 0.6], [-0.5, -0.02, 0.46, 0.75], [-0.3, 0, 0.44, 0.75], [-0.1, 0, 0.38, 0.6]], 2.7, 0.1);
  return layers('hips', [0.62, 0.72, 1.02], 0.06, [[tail, c.jersey, 0.86], [seat, PANTS, 0.85, undefined, { at: seams((_x, _y, z) => z, (_x, y) => y + 0.42) }]], [[0, band(-0.26, -0.1), c.accent], [0, band(-0.065, -0.025), c.trim]], 0.03);
};
/** Neck and throat guard, from the collar (y = 0) up into the mask. */
const neck = (c: GearColors): Piece[] => layers('neck', [0.46, 0.72, 0.46], 0.032, [
  [cone([-0.02, -0.3, 0], [0, 0.3, 0], 0.225, 0.2), tint(c.dark, 1.4), 0.85],
  [clip(cone([-0.02, -0.34, 0], [-0.02, 0.02, 0], 0.34, 0.245), (_x, y) => y - 0.04, 0.03), c.accent, 0.86, 0.035], // jersey rising to the collar
  [slab([0.18, 0.03, 0], [0.05, 0.17, 0.19], 0.045), tint(c.main, 0.9), 0.4, undefined, { at: seams((_x, y) => y + 0.02, (_x, _y, z) => z) }],
]);
const shaft = (c: GearColors): Piece[] => layers('shaft', [0.08, 0.6, 0.08], 0.0155, [[slab([0, 0, 0], [0.042, 0.5, 0.05], 0.022), LOOK.gear.white, 0.36]], [[0, band(0.36, 0.52), c.dark, 0.85]]);

export const BUILDERS: Record<PartName, (c: GearColors) => Piece[]> = {
  padL: pad, padR: pad, torso, head, glove, blocker, blade, paddle,
};

/** The joins between parts, for sculpting ahead of time. */
export const buildLinks = (c: GearColors): Piece[][] => [sleeve(c.jersey, c.accent, 0.36, 0.3, false), sleeve(c.jersey, c.accent, 0.3, 0.2, true), pantsLeg(c), shaft(c), neck(c), hips(c)];

/** Joins between the sim's parts (see goalieLinks.ts), modelled in feet and drawn only. */
export type LinkShapes = { upperArm: THREE.BufferGeometry; forearm: THREE.BufferGeometry; thigh: THREE.BufferGeometry; shaft: THREE.BufferGeometry; neck: THREE.BufferGeometry; hips: THREE.BufferGeometry };
export type GearShapes = { parts: Record<PartName, THREE.BufferGeometry>; lyingPad: THREE.BufferGeometry; links: LinkShapes };
type Cached = { key: string; shapes: GearShapes };
const cached: { near?: Cached; far?: Cached } = {};
/** Goalie part geometries in one design's colours, fitted to the unit box. One design is kept per goalie: a new one disposes the old. */
export function gearShapes(c: GearColors, who: 'near' | 'far' = 'near'): GearShapes {
  const key = detailKey(JSON.stringify(c)), old = cached[who];
  if (old?.key === key) return old.shapes;
  if (old) {
    for (const g of new Set(Object.values(old.shapes.parts))) g.dispose();
    for (const g of Object.values(old.shapes.links)) g.dispose();
    old.shapes.lyingPad.dispose();
  }
  const upright = build(pad(c));
  const lying = upright.clone().applyMatrix4(new THREE.Matrix4().makeRotationX(Math.PI / 2));
  lying.computeBoundingBox();
  const parts = {} as Record<PartName, THREE.BufferGeometry>;
  for (const n of Object.keys(BUILDERS) as PartName[]) parts[n] = n === 'padL' || n === 'padR' ? upright : build(BUILDERS[n](c));
  const [upperArm, forearm, thigh, shaft, neck, hips] = buildLinks(c).map(merge) as [THREE.BufferGeometry, THREE.BufferGeometry, THREE.BufferGeometry, THREE.BufferGeometry, THREE.BufferGeometry, THREE.BufferGeometry];
  const links = { upperArm, forearm, thigh, shaft, neck, hips };
  const shapes = { parts, lyingPad: lying, links };
  cached[who] = { key, shapes };
  return shapes;
}
