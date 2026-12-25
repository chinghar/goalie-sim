import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { PartName } from '../sim/config';
import { LOOK, type MaskStyle, type PadStyle } from './look';

// Shaped goalie gear, one geometry per part, each fitted to the unit box (-0.5..0.5).
// Local X forward, Y up, Z to the goalie's right. No DOM or WebGL APIs: runs in Node tests.

export type Piece = { g: THREE.BufferGeometry; color: string };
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
  const geos = pieces.map(({ g, color }) => {
    const n = g.index ? g.toNonIndexed() : g;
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
    return n;
  });
  return mergeGeometries(geos, false);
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

function pad(c: GearColors): Piece[] {
  const { main: W, trim: G, accent: A, dark: D } = c;
  const style: PadStyle = c.padStyle ?? (c.stripes ? 'stripes' : 'plain');
  const ps: Piece[] = [
    // Main sculpted leg pad face + tapered thigh-rise bevel
    box(0.58, 1.095, 0.98, 0, 0.0475, -0.04, W, 0.16),
    box(0.52, 0.24, 0.92, -0.04, 0.48, -0.04, W, 0.08),
  ];
  // Quilted knee-roll segments & outer calf gusset ridges
  ps.push(capsule(0.2, 0.55, 0.36, 0.12, 0, G, 1, 1.4), capsule(0.2, 0.55, -0.36, 0.12, 0, G, 1, 1.4));
  for (const x of [0.35, -0.35]) for (const z of [-0.32, -0.11, 0.11, 0.32]) ps.push(box(0.14, 0.72, 0.1, x, -0.1, z, G, 0.04));
  // Pro leather buckle straps on outer gusset + inner knee landing block
  for (const y of [-0.3, 0, 0.3]) {
    ps.push(box(0.52, 0.08, 0.14, 0, y, -0.47, style === 'stripes' || style === 'vintage' ? A : G));
    ps.push(box(0.14, 0.09, 0.06, -0.22, y, -0.53, D));
  }
  // Boot channel + toe bridge + accent cuff
  ps.push(box(0.54, 0.07, 0.34, 0, -0.47, 0, A));
  ps.push(box(0.32, 0.12, 0.44, -0.18, -0.44, 0.04, D, 0.04));
  if (style === 'stripes') {
    for (const y of [0.38, -0.32]) for (const x of [0.305, -0.305]) ps.push(box(0.025, 0.075, 0.9, x, y, -0.04, A));
  } else if (style === 'vintage') {
    // Classic vertical leather channels + stitched horizontal bands
    for (const x of [0.305, -0.305]) {
      for (const z of [-0.26, 0, 0.26]) ps.push(box(0.025, 0.92, 0.05, x, 0.03, z - 0.04, G));
      for (const y of [0.32, 0.04, -0.24]) ps.push(box(0.028, 0.045, 0.88, x, y, -0.04, A));
    }
  } else if (style === 'chevron') {
    // Stepped V-chevron NHL graphic across the pad face
    for (const x of [0.305, -0.305]) {
      ps.push(box(0.028, 0.08, 0.26, x, 0.26, -0.04, A));
      ps.push(box(0.028, 0.08, 0.28, x, 0.32, -0.26, A));
      ps.push(box(0.028, 0.08, 0.28, x, 0.32, 0.18, A));
      ps.push(box(0.028, 0.07, 0.24, x, -0.18, -0.04, G));
      ps.push(box(0.028, 0.07, 0.26, x, -0.12, -0.26, G));
      ps.push(box(0.028, 0.07, 0.26, x, -0.12, 0.18, G));
    }
  } else if (style === 'split') {
    // Bold two-tone vertical split face with crisp trim seam
    for (const x of [0.305, -0.305]) {
      ps.push(box(0.028, 0.98, 0.42, x, 0.04, 0.2, A));
      ps.push(box(0.03, 0.98, 0.06, x, 0.04, -0.02, G));
    }
  }
  return ps;
}
/** The same pad lying on its side (butterfly): length along the lateral axis, face still toward +X. */
function lyingPad(c: GearColors): Piece[] {
  const r = new THREE.Matrix4().makeRotationX(Math.PI / 2);
  return pad(c).map(({ g, color }) => ({ g: g.applyMatrix4(r), color }));
}
const glove = ({ main: W, trim: G, accent: A, dark: D }: GearColors): Piece[] => [
  box(0.3, 0.82, 0.92, 0, 0.1, 0, G, 0.1), // catching perimeter frame
  ball(0.35, 0, 0.1, 0, W, 1.28, 1.2, 1.2), // sculpted backhand & pocket
  // Laced T-pocket web bars
  box(0.14, 0.42, 0.07, 0.18, 0.24, 0.26, D),
  box(0.14, 0.07, 0.38, 0.18, 0.38, 0.14, D),
  box(0.52, 0.32, 0.82, 0.05, -0.4, 0, A, 0.08), // segmented wrist cuff
  box(0.54, 0.06, 0.84, 0.05, -0.26, 0, W, 0.02), // cuff trim welt
  capsule(0.1, 0.52, 0.2, 0.15, 0.42, W, 1, 1), // thumb roll
];
const blocker = ({ main: W, trim: G, accent: A, dark: D }: GearColors): Piece[] => [
  box(0.5, 0.92, 0.92, 0, 0, 0, W, 0.1), // main deflection board
  box(0.34, 0.74, 0.74, -0.3, 0.05, 0, G, 0.08), // raised beveled face
  box(0.12, 0.56, 0.36, 0.22, -0.04, 0.34, D, 0.04), // side finger-protection guard
  box(0.6, 0.18, 0.96, 0, -0.45, 0, A, 0.05), // cuff & wrist guard
  box(0.52, 0.05, 0.94, 0, 0.34, 0, A, 0.02), // top graphic stripe
];
const blade = ({ dark: D }: GearColors): Piece[] => [
  box(1, 0.9, 0.6, 0, 0, 0, D, 0.1),
  box(0.4, 0.3, 1, 0, -0.35, 0, LOOK.gear.white), // tape
];
const paddle = ({ dark: D }: GearColors): Piece[] => [
  box(0.7, 1, 1, 0, 0, 0, D, 0.1),
  box(0.72, 0.15, 0.4, 0, 0, 0, LOOK.gear.white), // tape band
];
const torso = ({ jersey: J, trim: G, accent: A, dark: D }: GearColors): Piece[] => [
  // Solid sculpted goalie chest protector & jersey body
  box(0.86, 0.78, 0.94, 0, 0.04, 0, J, 0.18),
  box(0.90, 0.10, 0.96, 0, -0.26, 0, A, 0.04), // jersey waist stripe
  box(0.91, 0.05, 0.97, 0, -0.18, 0, G, 0.02), // waist trim welt
  // Broad goalie shoulder floaters & collar/throat guard bridging up to the mask
  box(0.76, 0.18, 1.08, 0, 0.38, 0, J, 0.08),
  capsule(0.18, 0.28, 0, 0.36, -0.46, G, 1.1, 1.05),
  capsule(0.18, 0.28, 0, 0.36, 0.46, G, 1.1, 1.05),
  capsule(0.15, 0.16, 0.02, 0.46, 0, D, 1.0, 1.1), // neck / throat guard
  // Compact tucked upper-arm jersey sleeves (no stick-like rods extending the gloves)
  capsule(0.16, 0.34, 0.10, 0.12, -0.52, J, 1.0, 0.95),
  capsule(0.16, 0.34, 0.10, 0.12, 0.52, J, 1.0, 0.95),
  box(0.30, 0.08, 0.26, 0.12, 0.02, -0.52, A, 0.03),
  box(0.30, 0.08, 0.26, 0.12, 0.02, 0.52, A, 0.03),
  // Padded goalie pants / breezers bridging seamlessly down toward the leg pads
  box(0.82, 0.26, 0.88, -0.02, -0.44, 0, D, 0.10),
  capsule(0.20, 0.24, 0.02, -0.54, -0.26, D, 1.05, 1.05),
  capsule(0.20, 0.24, 0.02, -0.54, 0.26, D, 1.05, 1.05),
];
function head({ mask, trim: G, accent: A, dark: D, maskStyle = 'solid' }: GearColors): Piece[] {
  const ps: Piece[] = [ball(0.5, -0.02, 0.05, 0, mask, 0.9, 1, 0.9), box(0.1, 0.5, 0.2, 0, 0.4, 0, A)];
  if (maskStyle === 'stripes') {
    for (const z of [-0.16, 0.16]) ps.push(box(0.54, 0.14, 0.07, -0.02, 0.46, z, A));
    for (const z of [-0.42, 0.42]) ps.push(box(0.42, 0.08, 0.05, 0.02, 0.12, z, G));
  } else if (maskStyle === 'flames') {
    for (const z of [-0.41, 0.41]) {
      ps.push(box(0.46, 0.11, 0.06, 0.04, 0.18, z, A));
      ps.push(box(0.36, 0.08, 0.06, -0.04, 0.04, z, G));
      ps.push(box(0.3, 0.09, 0.06, 0.08, -0.12, z, A));
    }
  } else if (maskStyle === 'bolts') {
    for (const z of [-0.41, 0.41]) {
      ps.push(box(0.28, 0.09, 0.06, 0.14, 0.22, z, A));
      ps.push(box(0.28, 0.09, 0.06, -0.04, 0.08, z, G));
      ps.push(box(0.28, 0.09, 0.06, 0.08, -0.08, z, A));
    }
  } else if (maskStyle === 'vintage') {
    ps.push(box(0.52, 0.07, 0.56, 0.05, -0.26, 0, A));
    for (const z of [-0.26, 0, 0.26]) ps.push(box(0.08, 0.08, 0.08, 0.26, 0.36, z, D));
  }
  // Cage bars across the face (front = +X).
  for (const y of [-0.15, 0.05, 0.25]) ps.push(box(0.1, 0.09, 0.9, 0.52, y, 0, D));
  for (const z of [-0.3, 0, 0.3]) ps.push(box(0.1, 0.75, 0.09, 0.54, 0.05, z, D));
  return ps;
}

const BUILDERS: Record<PartName, (c: GearColors) => Piece[]> = {
  padL: pad, padR: pad, torso, head, glove, blocker, blade, paddle,
};

export type GearShapes = { parts: Record<PartName, THREE.BufferGeometry>; lyingPad: THREE.BufferGeometry };
let current: { key: string; shapes: GearShapes } | undefined;
/** Goalie part geometries in one design's colours, fitted to the unit box. One design is kept: a new one disposes the old. */
export function gearShapes(c: GearColors): GearShapes {
  const key = JSON.stringify(c);
  if (current?.key === key) return current.shapes;
  if (current) {
    for (const g of new Set(Object.values(current.shapes.parts))) g.dispose();
    current.shapes.lyingPad.dispose();
  }
  const upright = build(pad(c));
  const parts = {} as Record<PartName, THREE.BufferGeometry>;
  for (const n of Object.keys(BUILDERS) as PartName[]) parts[n] = n === 'padL' || n === 'padR' ? upright : build(BUILDERS[n](c));
  current = { key, shapes: { parts, lyingPad: build(lyingPad(c)) } };
  return current.shapes;
}
