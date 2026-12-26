import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { PartName } from '../sim/config';
import { LOOK, type MaskStyle, type PadStyle } from './look';
import { blend, carve, clip, cone, ellipsoid, inflate, join, mirror, paint, sculpt, slab, trunk, type Mesh, type Sdf } from './sdf';

// Shaped goalie gear, one geometry per part, each fitted to the unit box (-0.5..0.5).
// Local X forward, Y up, Z to the goalie's right. No DOM or WebGL APIs: runs in Node tests.

/** `rough` is the surface roughness (0..1) the gear material reads per vertex. */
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
    // Per-vertex surface: baked occlusion (sculpted pieces) and roughness.
    const surf = new Float32Array(count * 2), ao = n.attributes.ao;
    for (let i = 0; i < count; i++) { surf[i * 2] = ao ? ao.getX(i) : 1; surf[i * 2 + 1] = rough; }
    n.deleteAttribute('ao');
    n.setAttribute('aSurf', new THREE.BufferAttribute(surf, 2));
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
      nor.push(0, 0, 0); col.push(C!.getX(i), C!.getY(i), C!.getZ(i)); surf.push(S!.getX(i), S!.getY(i));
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
  out.setAttribute('aSurf', new THREE.Float32BufferAttribute(surf, 2));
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
  main: string; trim: string; accent: string; mask: string; jersey: string; dark: string;
  stripes: boolean; padStyle?: PadStyle; maskStyle?: MaskStyle;
};

// Sculpted parts are modelled in feet at the standing part size, then fitted to the unit box by `build`.
export const tint = (hex: string, k: number) => `#${new THREE.Color(hex).multiplyScalar(k).getHexString()}`;
export type Layer = [sdf: Sdf, color: string, rough: number, cell?: number];
/** Paint on layer `on`: earlier paints win where they overlap. */
export type Print = [on: number, region: Sdf, color: string, rough?: number];
const sculpted = new Map<string, THREE.BufferGeometry[]>();
export const toGeometry = (m: Mesh) => {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(m.pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(m.nor, 3));
  g.setAttribute('ao', new THREE.Float32BufferAttribute(m.ao, 1));
  g.setIndex(m.idx);
  return g;
};
/** The raw meshes of one shape, sculpted once per `key`: colours change without sculpting again. */
export const shape = (key: string, make: () => Mesh[]): THREE.BufferGeometry[] => {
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
    const base = list.map(([sdf, , , c]) => sculpt(sdf, [-h[0], -h[1], -h[2]], h, c ?? cell, solid));
    const cut = prints.map(([on, region]) => { const [inside, rest] = paint(base[on]!, region, finest); base[on] = rest; return inside; });
    return [...base, ...cut];
  });
  const looks = [...list.map((l) => [l[1], l[2]] as const), ...prints.map((q) => [q[2], q[3] ?? list[q[0]]![2]] as const)];
  return looks.map(([color, rough], i) => ({ g: geos[i]!.clone(), color, rough })).filter((q) => q.g.index!.count > 0);
};
export const band = (y0: number, y1: number): Sdf => (_x, y) => Math.max(y0 - y, y - y1);

export const SKIN = '#c99c7c', SOCK = '#20242c', STEEL = '#c8d2dc';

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
  const wings = join(
    slab([-0.07, -0.42, -0.4], [0.2, 0.62, 0.045], 0.04), slab([-0.05, -0.5, 0.4], [0.17, 0.5, 0.045], 0.04), // calf wraps
    slab([-0.1, 0.42, 0.36], [0.2, 0.24, 0.09], 0.05), slab([-0.05, 0.42, -0.4], [0.17, 0.2, 0.045], 0.04), // knee stack and wing
  );
  const leg = blend(0.12, cone([-0.06, -0.85, 0], [-0.12, -0.2, 0], 0.15, 0.2), cone([-0.12, -0.2, 0], [-0.04, 0.95, 0], 0.2, 0.22));
  const boot = blend(0.08, cone([-0.17, -1.08, 0], [0.12, -1.1, 0], 0.13, 0.12), cone([-0.15, -1.05, 0], [-0.13, -0.78, 0], 0.14, 0.155));
  const strap = (y: number, r: number): Sdf => {
    const tube = cone([-0.05, y - 0.03, -0.4], [-0.05, y + 0.02, 0.4], r + 0.012), cut = cone([-0.05, y - 0.03, -0.4], [-0.05, y + 0.02, 0.4], r - 0.012);
    return clip(carve(tube, cut, 0.004), (x, yy, z) => Math.max(x + 0.03, Math.abs(yy - y) - 0.045, Math.abs(z) - 0.44), 0.006);
  };
  const straps = join(strap(-0.6, 0.235), strap(-0.28, 0.25), strap(0.05, 0.25), strap(0.42, 0.25));
  const buckles = join(...[-0.6, -0.28, 0.05, 0.42].map((y) => slab([-0.27, y - 0.02, -0.16], [0.022, 0.055, 0.05], 0.012)));
  const out: Layer[] = [
    [face, W, 0.4, 0.034], [rolls, tint(W, 0.93), 0.42, 0.03], [outer, tint(G, 0.97), 0.42, 0.03], [wings, tint(W, 0.84), 0.55, 0.03],
    [leg, SOCK, 0.92, 0.05], [boot, D, 0.38, 0.04],
    [slab([-0.02, -1.235, 0], [0.3, 0.06, 0.055], 0.03), tint(W, 0.95), 0.4, 0.025], // skate cowling
    [straps, D, 0.55, 0.02], [buckles, STEEL, 0.25, 0.016],
  ];
  const prints: Print[] = [];
  const seam = tint(W, 0.55);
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
  for (const y of [0.75, -0.02, -0.62, -0.96]) print(band(y - 0.009, y + 0.009), seam); // stitched seams
  return layers(`pad-${style}`, [0.44, 1.34, 0.54], 0.034, out, prints);
}
/** Catching glove, pocket opening toward +X, thumb toward +Z. */
function glove({ main: W, trim: G, accent: A, dark: D }: GearColors): Piece[] {
  const hull = slab([-0.02, 0.1, 0], [0.2, 0.49, 0.415], 0.17);
  const hollow = ellipsoid([0.2, 0.14, -0.02], [0.27, 0.37, 0.31]);
  const shell = carve(hull, hollow, 0.05);
  const rim = clip(inflate(shell, 0.02), (x) => 0.095 - x, 0.02);
  const fingers = mirrorless([-0.26, -0.09, 0.08, 0.25].map((z, i) => cone([-0.19, -0.12, z], [-0.17, 0.44 - Math.abs(i - 1.5) * 0.06, z * 1.05], 0.07, 0.062)));
  const cuff = slab([-0.01, -0.43, 0], [0.19, 0.165, 0.4], 0.075);
  // Laced web between thumb and fingers, across the top of the pocket.
  const web = join(
    ...[-0.2, -0.1, 0, 0.1, 0.2].map((z) => cone([0.165, 0.53, z], [0.13, 0.26, z * 0.8], 0.018)),
    ...[0.31, 0.38, 0.45].map((y) => cone([0.15, y, -0.27], [0.15, y, 0.27], 0.016)),
  );
  return layers('glove', [0.3, 0.66, 0.48], 0.028, [
    [shell, W, 0.4], [rim, tint(G, 0.95), 0.42], [fingers, tint(W, 0.9), 0.45],
    [cuff, A, 0.42],
    [slab([-0.19, -0.44, 0], [0.02, 0.045, 0.3], 0.012), D, 0.5, 0.018], [web, tint(A, 0.85), 0.5, 0.014],
  ], [[0, (x, y, z) => Math.max(hollow(x, y, z) - 0.02, x - 0.13), tint(D, 1.2), 0.62], [3, band(-0.37, -0.32), W], [1, (_x, y, z) => Math.abs(Math.abs(z + y * 0.2) - 0.2) - 0.008, tint(G, 0.55)]]);
}
const mirrorless = (s: Sdf[]): Sdf => blend(0.03, ...s);

/** Blocker: board toward +X, gloved hand behind it. */
function blocker({ main: W, trim: G, accent: A, dark: D }: GearColors): Piece[] {
  const board = slab([0.055, 0, 0], [0.055, 0.645, 0.345], 0.035);
  const side = slab([-0.015, 0.05, 0.315], [0.085, 0.5, 0.032], 0.022);
  const hand = blend(0.02, ...[0.22, 0.11, 0, -0.11].map((y) => cone([-0.055, y, -0.2], [-0.055, y, 0.17], 0.056)));
  const cuff = slab([-0.045, -0.42, 0], [0.07, 0.19, 0.25], 0.045);
  return layers('blocker', [0.16, 0.69, 0.39], 0.024, [
    [board, W, 0.38], [side, tint(W, 0.88), 0.45], [hand, tint(D, 1.15), 0.62], [cuff, tint(G, 0.95), 0.5],
  ], [
    [0, (x, y, z) => Math.max(0.05 - x, Math.abs(y - 0.24 + z * 0.3) - 0.02), G], [0, (x, y, z) => Math.max(0.05 - x, Math.abs(y - 0.36 + z * 0.3) - 0.06), A],
    [0, band(-0.6, -0.5), A], [0, (x, y, z) => Math.max(0.07 - x, Math.abs(Math.max(Math.abs(y) - 0.58, Math.abs(z) - 0.28)) - 0.006), tint(W, 0.55)], [3, band(-0.45, -0.39), A],
  ]);
}

const blade = ({ dark: D }: GearColors): Piece[] => {
  const curve = slab([0, 0, 0], [0.05, 0.125, 0.64], 0.045);
  const b: Sdf = (x, y, z) => curve(x - 0.16 * z * z + 0.03, y, z) * 0.9;
  return layers('blade', [0.2, 0.17, 0.7], 0.02, [
    [b, tint(D, 1.2), 0.5],
  ], [[0, (_x, _y, z) => Math.abs(z + 0.08) - 0.44, LOOK.gear.white, 0.85]]);
};
const paddle = ({ dark: D, accent: A }: GearColors): Piece[] => {
  const p = slab([0, 0, 0], [0.055, 0.845, 0.145], 0.045);
  return layers('paddle', [0.09, 0.9, 0.18], 0.022, [
    [p, LOOK.gear.white, 0.42],
  ], [[0, band(-0.5, 0.35), A], [0, band(0.62, 0.86), D, 0.8]]);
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
function torso({ jersey: J, trim: G, accent: A, dark: D }: GearColors): Piece[] {
  const trunkS = trunk([
    [-1.13, -0.02, 0.36, 0.67], [-0.75, 0, 0.37, 0.66], [-0.1, 0.02, 0.42, 0.72], [0.45, 0.02, 0.42, 0.76], [0.78, 0, 0.35, 0.68], [0.98, -0.01, 0.21, 0.36], [1.12, 0, 0.17, 0.2],
  ], 2.5, 0.06);
  const caps = mirror(ellipsoid([0, 0.55, 0.62], [0.33, 0.27, 0.23]));
  const body = blend(0.16, trunkS, caps);
  const cloth = inflate(body, (x, y, z) => folds(y, z, x, -1.13, 0.014) - 0.006);
  const num = join(digit('3', -0.2, 0.08, 0.155, 0.25, 0.047), digit('5', 0.2, 0.08, 0.155, 0.25, 0.047));
  const behind = (r: Sdf): Sdf => (x, y, z) => Math.max(r(x, y, z), x);
  return layers('torso', [0.52, 1.2, 0.92], 0.045, [
    [cloth, J, 0.86, 0.042],
    [carve(cone([-0.01, 0.95, 0], [0, 1.14, 0], 0.22, 0.2), cone([0, 1.0, 0], [0, 1.3, 0], 0.15), 0.02), tint(D, 1.05), 0.8, 0.03], // collar
  ], [
    [0, behind(num), A], [0, behind(inflate(num, 0.028)), tint(G, 0.98)],
    [0, band(-0.86, -0.7), A], [0, band(-0.93, -0.89), G],
    [0, (_x, y, z) => 0.62 - y + Math.abs(z) * 0.18, A], [0, (_x, y, z) => 0.585 - y + Math.abs(z) * 0.18, G],
  ]);
}

/** Mask: painted shell with a cat-eye cage, chin, and a strapped backplate. */
function head({ mask, trim: G, accent: A, dark: D, maskStyle = 'solid' }: GearColors): Piece[] {
  const skull = blend(0.1, ellipsoid([-0.02, 0.07, 0], [0.315, 0.345, 0.285]), ellipsoid([0.13, -0.2, 0], [0.19, 0.2, 0.19]));
  const opening = blend(0.06, ellipsoid([0.36, 0.03, 0], [0.2, 0.13, 0.215]), ellipsoid([0.38, -0.12, 0], [0.17, 0.12, 0.14]));
  const hollow = inflate(skull, -0.045);
  const gap: Sdf = (x, y) => Math.abs(x + 0.115 + y * 0.12) - 0.016; // seam between mask and backplate
  const shell = carve(carve(carve(skull, opening, 0.03), hollow, 0.01), gap, 0.012);
  const ridge = clip(cone([0.27, 0.27, 0], [-0.08, 0.425, 0], 0.045, 0.03), (x) => -0.1 - x, 0.01);
  const vents = join(...[0.1, 0.17].map((z) => mirror(slab([0.2, 0.3, z], [0.06, 0.012, 0.018], 0.01, -0.7))));
  const bars: Sdf[] = [];
  const arc = (y: number, half: number, bow: number) => {
    let last: [number, number, number] | undefined;
    for (let i = 0; i <= 6; i++) { const t = i / 3 - 1, p: [number, number, number] = [0.335 - bow * t * t, y, half * t]; if (last) bars.push(cone(last, p, 0.0125)); last = p; }
  };
  arc(0.13, 0.17, 0.09); arc(-0.05, 0.2, 0.1); arc(-0.12, 0.17, 0.08); arc(-0.2, 0.12, 0.05);
  for (const z of [-0.055, 0.055]) { bars.push(cone([0.33, 0.13, z], [0.3, 0.19, z], 0.0125), cone([0.335, -0.05, z], [0.32, -0.24, z], 0.0125)); }
  for (const z of [-0.15, 0.15]) bars.push(cone([0.29, 0.15, z], [0.27, -0.13, z * 1.12], 0.0125));
  const strapX = join(...[1, -1].map((s) => cone([-0.31, 0.2, 0.12 * s], [-0.31, -0.1, -0.12 * s], 0.02)), cone([-0.29, 0.05, -0.28], [-0.33, 0.05, 0.28], 0.02));
  const out: Layer[] = [
    [shell, mask, 0.16, 0.022], [inflate(skull, -0.05), '#17191e', 0.9, 0.04],
    [carve(ellipsoid([0.13, 0.0, 0], [0.15, 0.2, 0.17]), slab([0.3, 0.05, 0], [0.05, 0.03, 0.2], 0.02), 0.03), SKIN, 0.6, 0.03],
    [mirror(ellipsoid([0.262, 0.045, 0.068], [0.022, 0.012, 0.027])), '#c9ccd0', 0.2, 0.008], [mirror(ellipsoid([0.279, 0.045, 0.066], [0.009, 0.0125, 0.0125])), '#1b1410', 0.15, 0.006],
    [ridge, A, 0.2, 0.018], [vents, '#0c0e12', 0.6, 0.01], [join(...bars), '#aeb8c2', 0.28, 0.011],
    [clip(inflate(strapX, 0.004), inflate(skull, 0.016), 0.006), D, 0.7, 0.014],
  ];
  const prints: Print[] = [];
  const art = (r: Sdf, color: string) => prints.push([0, r, color]);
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
  return layers(`head-${maskStyle}`, [0.4, 0.48, 0.34], 0.022, out, prints);
}

/** Loose jersey sleeve segment hanging down -Y from the joint, length 1.15 ft, with padded joint ends. */
const sleeve = (color: string, stripe: string, r0: number, r1: number, cuff: boolean): Piece[] => {
  const s = inflate(cone([0, 0, 0], [0, -1.15, 0], r0, r1), (x, y, z) => 0.017 * Math.sin(y * 17 + Math.atan2(z, x) * 1.0 + Math.sin(y * 7) * 1.5));
  return layers(cuff ? 'forearm' : 'upperArm', [0.42, 1.6, 0.42], 0.04, [[s, color, 0.86]], [[0, cuff ? band(-1.0, -0.86) : band(-0.86, -0.62), stripe]]);
};
/** Padded goalie pants leg from the hip down -Y, length 1 ft. */
const pantsLeg = (): Piece[] => layers('pants', [0.5, 1.5, 0.5], 0.05, [[blend(0.1, cone([0, 0.05, 0], [0, -1, 0], 0.37, 0.28), slab([0.1, -0.55, 0], [0.24, 0.42, 0.25], 0.1)), '#1a1e26', 0.85]]);
/** Neck and throat guard, from the collar (y = 0) up into the mask. */
const neck = (c: GearColors): Piece[] => layers('neck', [0.4, 0.5, 0.4], 0.032, [
  [cone([-0.04, -0.3, 0], [0, 0.32, 0], 0.2, 0.16), tint(c.dark, 1.1), 0.85],
  [slab([0.15, 0.03, 0], [0.05, 0.17, 0.17], 0.045), tint(c.main, 0.8), 0.4],
]);
const shaft = (c: GearColors): Piece[] => layers('shaft', [0.08, 0.6, 0.08], 0.022, [[slab([0, 0, 0], [0.042, 0.5, 0.05], 0.022), LOOK.gear.white, 0.45]], [[0, band(0.36, 0.52), c.dark, 0.85]]);

export const BUILDERS: Record<PartName, (c: GearColors) => Piece[]> = {
  padL: pad, padR: pad, torso, head, glove, blocker, blade, paddle,
};

/** The joins between parts, for sculpting ahead of time. */
export const buildLinks = (c: GearColors): Piece[][] => [sleeve(c.jersey, c.accent, 0.33, 0.28, false), sleeve(c.jersey, c.accent, 0.28, 0.22, true), pantsLeg(), shaft(c), neck(c)];

/** Joins between the sim's parts (see goalieLinks.ts), modelled in feet and drawn only. */
export type LinkShapes = { upperArm: THREE.BufferGeometry; forearm: THREE.BufferGeometry; thigh: THREE.BufferGeometry; shaft: THREE.BufferGeometry; neck: THREE.BufferGeometry };
export type GearShapes = { parts: Record<PartName, THREE.BufferGeometry>; lyingPad: THREE.BufferGeometry; links: LinkShapes };
type Cached = { key: string; shapes: GearShapes };
const cached: { near?: Cached; far?: Cached } = {};
/** Goalie part geometries in one design's colours, fitted to the unit box. One design is kept per goalie: a new one disposes the old. */
export function gearShapes(c: GearColors, who: 'near' | 'far' = 'near'): GearShapes {
  const key = JSON.stringify(c), old = cached[who];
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
  const [upperArm, forearm, thigh, shaft, neck] = buildLinks(c).map(merge) as [THREE.BufferGeometry, THREE.BufferGeometry, THREE.BufferGeometry, THREE.BufferGeometry, THREE.BufferGeometry];
  const links = { upperArm, forearm, thigh, shaft, neck };
  const shapes = { parts, lyingPad: lying, links };
  cached[who] = { key, shapes };
  return shapes;
}
