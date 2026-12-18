import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { PartName } from '../sim/config';
import { LOOK } from './look';

// Shaped goalie gear, one geometry per part, each fitted to the unit box (-0.5..0.5).
// Local X forward, Y up, Z to the goalie's right. No DOM or WebGL APIs: runs in Node tests.

type Piece = { g: THREE.BufferGeometry; color: string };
const M = new THREE.Matrix4();
const place = (g: THREE.BufferGeometry, x = 0, y = 0, z = 0, sx = 1, sy = 1, sz = 1) => {
  g.applyMatrix4(M.makeScale(sx, sy, sz).setPosition(x, y, z));
  return g;
};
const box = (w: number, h: number, d: number, x: number, y: number, z: number, color: string, round = 0): Piece => ({
  g: place(round ? roundedBox(w, h, d, round) : new THREE.BoxGeometry(w, h, d), x, y, z), color,
});
const capsule = (r: number, len: number, x: number, y: number, z: number, color: string, sx = 1, sz = 1): Piece => ({
  g: place(new THREE.CapsuleGeometry(r, len, 4, 10), x, y, z, sx, 1, sz), color,
});
const ball = (r: number, x: number, y: number, z: number, color: string, sx = 1, sy = 1, sz = 1): Piece => ({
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

/** Merge colored pieces and fit the result to the unit box. */
function build(pieces: Piece[]): THREE.BufferGeometry {
  const geos = pieces.map(({ g, color }) => {
    const n = g.index ? g.toNonIndexed() : g;
    n.deleteAttribute('uv');
    const c = new THREE.Color(color);
    const arr = new Float32Array(n.attributes.position.count * 3);
    for (let i = 0; i < arr.length; i += 3) { arr[i] = c.r; arr[i + 1] = c.g; arr[i + 2] = c.b; }
    n.setAttribute('color', new THREE.BufferAttribute(arr, 3));
    return n;
  });
  const out = mergeGeometries(geos, false);
  out.computeBoundingBox();
  const b = out.boundingBox!;
  const size = b.getSize(new THREE.Vector3());
  const mid = b.getCenter(new THREE.Vector3());
  out.applyMatrix4(new THREE.Matrix4().makeTranslation(-mid.x, -mid.y, -mid.z));
  out.applyMatrix4(new THREE.Matrix4().makeScale(1 / size.x, 1 / size.y, 1 / size.z));
  out.computeBoundingBox();
  return out;
}

const { white: W, grey: G, dark: D, accent: A } = LOOK.gear;

function pad(): Piece[] {
  const ps: Piece[] = [box(0.6, 0.9, 0.9, 0, 0, 0, W, 0.18)];
  // Knee roll, raised front ridges, boot cap and top cuff.
  ps.push(capsule(0.2, 0.3, 0.3, 0.15, 0, G, 1, 2.2));
  for (const z of [-0.28, -0.1, 0.1, 0.28]) ps.push(box(0.06, 0.8, 0.07, 0.31, -0.02, z, G));
  ps.push(box(0.64, 0.12, 0.92, 0, -0.5, 0, A, 0.04), box(0.3, 0.06, 0.5, 0, 0.48, 0, A, 0.02));
  return ps;
}
const glove = (): Piece[] => [
  box(0.4, 0.8, 0.9, 0, 0.1, 0, G, 0.12), // catching face
  ball(0.35, -0.02, 0.1, 0, W, 0.5, 1.2, 1.2), // pocket
  box(0.5, 0.35, 0.8, 0.05, -0.4, 0, A, 0.08), // cuff
  capsule(0.1, 0.5, 0.2, 0.15, 0.4, W, 1, 1),
];
const blocker = (): Piece[] => [
  box(0.5, 0.9, 0.9, 0, 0, 0, W, 0.1),
  box(0.35, 0.7, 0.7, -0.3, 0.05, 0, G, 0.08), // raised face
  box(0.6, 0.18, 0.95, 0, -0.45, 0, A, 0.05),
];
const blade = (): Piece[] => [
  box(1, 0.9, 0.6, 0, 0, 0, D, 0.1),
  box(0.4, 0.3, 1, 0, -0.35, 0, W), // tape
];
const paddle = (): Piece[] => [
  box(0.7, 1, 1, 0, 0, 0, D, 0.1),
  box(0.72, 0.15, 0.4, 0, 0, 0, W), // tape band
];
const torso = (): Piece[] => [
  box(0.8, 0.9, 0.9, 0, -0.04, 0, W, 0.2), // chest protector
  capsule(0.16, 0.3, 0, 0.3, -0.45, G, 1, 1), capsule(0.16, 0.3, 0, 0.3, 0.45, G, 1, 1),
  box(0.84, 0.2, 0.7, 0, -0.42, 0, A, 0.06),
];
function head(): Piece[] {
  const ps: Piece[] = [ball(0.5, -0.02, 0.05, 0, W, 0.9, 1, 0.9), box(0.1, 0.5, 0.2, 0, 0.4, 0, A)];
  // Cage bars across the face (front = +X).
  for (const y of [-0.15, 0.05, 0.25]) ps.push(box(0.05, 0.05, 0.85, 0.48, y, 0, D));
  for (const z of [-0.3, 0, 0.3]) ps.push(box(0.05, 0.7, 0.05, 0.5, 0.05, z, D));
  return ps;
}

const BUILDERS: Record<PartName, () => Piece[]> = {
  padL: pad, padR: pad, torso, head, glove, blocker, blade, paddle,
};

const cache = new Map<PartName, THREE.BufferGeometry>();
/** Geometry for one goalie part, fitted to the unit box and built once. */
export function gearGeometry(part: PartName): THREE.BufferGeometry {
  let g = cache.get(part);
  if (!g) { g = build(BUILDERS[part]()); cache.set(part, g); }
  return g;
}
