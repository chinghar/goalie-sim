import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { PartName } from '../sim/config';
import { LOOK } from './look';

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

/** Merge colored pieces into one vertex-colored geometry, keeping their own coordinates. */
export function merge(pieces: Piece[]): THREE.BufferGeometry {
  const geos = pieces.map(({ g, color }) => {
    const n = g.index ? g.toNonIndexed() : g;
    n.deleteAttribute('uv');
    const c = new THREE.Color(color);
    const arr = new Float32Array(n.attributes.position.count * 3);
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
export type GearColors = { main: string; trim: string; accent: string; mask: string; jersey: string; dark: string; stripes: boolean };

function pad(c: GearColors): Piece[] {
  const { main: W, trim: G, accent: A } = c;
  const ps: Piece[] = [box(0.6, 1.095, 0.98, 0, 0.0475, -0.04, W, 0.18)];
  // Knee roll: a grey bulge across the front and back faces, with tall ridges either side of it.
  ps.push(capsule(0.2, 0.55, 0.38, 0.12, 0, G, 1, 1.4), capsule(0.2, 0.55, -0.38, 0.12, 0, G, 1, 1.4));
  for (const x of [0.36, -0.36]) for (const z of [-0.32, -0.11, 0.11, 0.32]) ps.push(box(0.14, 0.7, 0.1, x, -0.1, z, G, 0.04));
  // Side-seam bands (face the sky when the pad lies flat), and a small accent boot strip.
  for (const y of [-0.3, 0, 0.3]) ps.push(box(0.5, 0.08, 0.14, 0, y, -0.46, c.stripes ? A : G));
  ps.push(box(0.5, 0.06, 0.3, 0, -0.47, 0, A));
  // Stripes design: two accent bands across the front and back faces, above and below the knee roll.
  if (c.stripes) for (const y of [0.38, -0.32]) for (const x of [0.31, -0.31]) ps.push(box(0.02, 0.07, 0.9, x, y, -0.04, A));
  return ps;
}
/** The same pad lying on its side (butterfly): length along the lateral axis, face still toward +X. */
function lyingPad(c: GearColors): Piece[] {
  const r = new THREE.Matrix4().makeRotationX(Math.PI / 2);
  return pad(c).map(({ g, color }) => ({ g: g.applyMatrix4(r), color }));
}
const glove = ({ main: W, trim: G, accent: A }: GearColors): Piece[] => [
  box(0.3, 0.8, 0.9, 0, 0.1, 0, G, 0.1), // thin catching face
  ball(0.35, 0, 0.1, 0, W, 1.3, 1.2, 1.2), // pocket, proud of both faces
  box(0.5, 0.3, 0.8, 0.05, -0.4, 0, A, 0.08), // cuff
  capsule(0.1, 0.5, 0.2, 0.15, 0.4, W, 1, 1),
];
const blocker = ({ main: W, trim: G, accent: A }: GearColors): Piece[] => [
  box(0.5, 0.9, 0.9, 0, 0, 0, W, 0.1),
  box(0.35, 0.7, 0.7, -0.3, 0.05, 0, G, 0.08), // raised face
  box(0.6, 0.18, 0.95, 0, -0.45, 0, A, 0.05),
];
const blade = ({ dark: D }: GearColors): Piece[] => [
  box(1, 0.9, 0.6, 0, 0, 0, D, 0.1),
  box(0.4, 0.3, 1, 0, -0.35, 0, LOOK.gear.white), // tape
];
const paddle = ({ dark: D }: GearColors): Piece[] => [
  box(0.7, 1, 1, 0, 0, 0, D, 0.1),
  box(0.72, 0.15, 0.4, 0, 0, 0, LOOK.gear.white), // tape band
];
const torso = ({ jersey: J, trim: G, accent: A }: GearColors): Piece[] => [
  box(0.8, 0.9, 0.9, 0, -0.04, 0, J, 0.2), // chest protector (the jersey colour)
  capsule(0.16, 0.3, 0, 0.3, -0.45, G, 1, 1), capsule(0.16, 0.3, 0, 0.3, 0.45, G, 1, 1),
  box(0.84, 0.2, 0.7, 0, -0.42, 0, A, 0.06),
];
function head({ mask, accent: A, dark: D }: GearColors): Piece[] {
  const ps: Piece[] = [ball(0.5, -0.02, 0.05, 0, mask, 0.9, 1, 0.9), box(0.1, 0.5, 0.2, 0, 0.4, 0, A)];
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
