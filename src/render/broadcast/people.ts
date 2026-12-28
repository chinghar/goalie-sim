import * as THREE from 'three';
import { blend, cone, ellipsoid, join, mirror, sculpt, trunk, type Mesh, type Sdf } from '../sdf';

// Seated spectator, sculpted once and drawn thousands of times. Faces +X, feet at y = 0.
// `aPart` says what each vertex is, so one mesh can wear any clothes: 0 torso, 1 sleeve, 2 skin, 3 hair or hat, 4 trousers,
// 5 the peak of a cap and 6 long hair, both folded away on people without them.

export const SHOULDER_Y = 2.86;
const torso: Sdf = blend(0.12,
  trunk([[1.2, 0.02, 0.36, 0.52], [1.7, 0.05, 0.38, 0.54], [2.4, 0.04, 0.36, 0.58], [2.8, 0, 0.3, 0.55], [3.02, 0, 0.17, 0.24]], 2.3, 0.08),
  mirror(ellipsoid([0, 2.78, 0.5], [0.22, 0.18, 0.2])));
const legs = mirror(blend(0.1, cone([0, 1.32, 0.24], [1.0, 1.42, 0.3], 0.27, 0.21), cone([1.0, 1.38, 0.3], [1.02, 0.15, 0.32], 0.2, 0.14)));
const head = blend(0.06, ellipsoid([0.02, 3.56, 0], [0.31, 0.33, 0.265]), ellipsoid([0.1, 3.38, 0], [0.2, 0.19, 0.18]), cone([0.3, 3.54, 0], [0.36, 3.46, 0], 0.03, 0.05), cone([-0.04, 2.9, 0], [-0.02, 3.3, 0], 0.17, 0.15), mirror(ellipsoid([0, 3.52, 0.27], [0.06, 0.09, 0.035])));
const hair: Sdf = (x, y, z) => Math.max(ellipsoid([-0.03, 3.62, 0], [0.35, 0.335, 0.305])(x, y, z), (x > 0.05 ? 3.7 : 3.42) - y);
const peak: Sdf = (x, y, z) => Math.max(ellipsoid([0.3, 3.71, 0], [0.27, 0.05, 0.22])(x, y, z), 0.2 - x);
const longHair: Sdf = blend(0.08, ellipsoid([-0.16, 3.36, 0], [0.2, 0.36, 0.29]), ellipsoid([-0.2, 3.0, 0], [0.14, 0.26, 0.25]));
const sleeve = (side: number): Sdf => blend(0.08, cone([0, 2.8, side * 0.6], [0.14, 2.02, side * 0.76], 0.18, 0.15), cone([0.14, 2.02, side * 0.76], [0.66, 1.84, side * 0.45], 0.15, 0.12));
const hand = (side: number): Sdf => ellipsoid([0.8, 1.82, side * 0.36], [0.15, 0.09, 0.11]);

/** `cell` sets the detail (ft). Attributes: position, normal, aPart (kind, occlusion). */
export function spectator(cell: number): THREE.BufferGeometry {
  const around = join(torso, legs, head, sleeve(1), sleeve(-1));
  const pos: number[] = [], nor: number[] = [], part: number[] = [], idx: number[] = [];
  const add = (m: Mesh, kind: number) => {
    const base = pos.length / 3;
    for (const v of m.pos) pos.push(v);
    for (const v of m.nor) nor.push(v);
    for (const v of m.ao) part.push(kind, v);
    for (const i of m.idx) idx.push(base + i);
  };
  add(sculpt(torso, [-0.6, 1, -0.9], [0.6, 3.2, 0.9], cell, around), 0);
  for (const s of [-1, 1]) {
    add(sculpt(sleeve(s), [-0.4, 1.5, s > 0 ? 0.1 : -1.1], [1, 3.15, s > 0 ? 1.1 : -0.1], cell * 0.85, around), 1);
    add(sculpt(hand(s), [0.5, 1.6, s > 0 ? 0.1 : -0.6], [1.1, 2.05, s > 0 ? 0.6 : -0.1], cell * 0.7), 2);
  }
  add(sculpt(head, [-0.45, 2.7, -0.45], [0.55, 4.1, 0.45], cell * 0.7, around), 2);
  add(sculpt(hair, [-0.5, 3.2, -0.45], [0.5, 4.1, 0.45], cell * 0.8), 3);
  if (cell < 0.4) { // too small to see on distant people
    add(sculpt(peak, [0.1, 3.6, -0.3], [0.65, 3.85, 0.3], cell * 0.55), 5);
    add(sculpt(longHair, [-0.5, 2.6, -0.45], [0.2, 3.9, 0.45], cell * 0.9), 6);
  }
  add(sculpt(legs, [-0.4, -0.1, -0.7], [1.4, 1.8, 0.7], cell * 1.2, around), 4);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('aPart', new THREE.Float32BufferAttribute(part, 2));
  g.setIndex(idx);
  return g;
}
