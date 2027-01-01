import * as THREE from 'three';
import { BLOCKER, GLOVE, HEAD, PART_COUNT, PART_NAMES, TORSO } from '../sim/config';
import type { LinkShapes } from './gear';
import { LOOK } from './look';

// The sim's goalie is separate boxes. These drawn-only joins (sleeves, pants, stick shaft) turn them into one person.
// They add no collision: they only fill the space between parts. Goalie-local frame: X forward, Y up, Z to the right.

const PADDLE = PART_NAMES.indexOf('paddle');
const DOWN = new THREE.Vector3(0, -1, 0);
const SLEEVE = 1.15; // modelled sleeve length (ft)
const a = new THREE.Vector3(), b = new THREE.Vector3(), mid = new THREE.Vector3(), dir = new THREE.Vector3(), pole = new THREE.Vector3();

export type GoalieLinks = {
  group: THREE.Group;
  /** Part centres (x, y, z) and half sizes (forward, up, lateral) in the goalie's frame, six numbers per part. */
  parts: Float64Array;
  /** The goalie catches with the right hand: the glove is on the right arm and the stick in the left. */
  catchesRight: boolean;
  arms: THREE.Mesh[]; // upper, fore (left), upper, fore (right)
  body: THREE.Mesh[]; // legs, neck, hips
  /** Joints only the realistic clothes and face use (human.ts): the torso's box; the face in the mask; and a neck standing in the collar. */
  torso: THREE.Object3D; face: THREE.Object3D; trunk: THREE.Object3D; chest: THREE.Object3D;
  place: () => void;
};

/** Stretch a mesh modelled down -Y with length `len` so it runs from p to q (with optional max stretch clamp). */
function span(m: THREE.Mesh, p: THREE.Vector3, q: THREE.Vector3, len: number, maxScale = 2.0): void {
  dir.subVectors(q, p);
  const d = dir.length() || 1e-4;
  m.position.copy(p);
  m.quaternion.setFromUnitVectors(DOWN, dir.divideScalar(d));
  m.scale.set(1, Math.min(maxScale, d / len), 1);
}

export function makeGoalieLinks(shapes: LinkShapes, material: THREE.Material): GoalieLinks {
  const group = new THREE.Group();
  const add = (g: THREE.BufferGeometry) => { const m = new THREE.Mesh(g, material); m.castShadow = true; m.receiveShadow = true; group.add(m); return m; };
  const arms = [add(shapes.upperArm), add(shapes.forearm), add(shapes.upperArm), add(shapes.forearm)];
  const body = [add(shapes.thigh), add(shapes.thigh), add(shapes.neck), add(shapes.hips)];
  const stick = add(shapes.shaft);
  const parts = new Float64Array(PART_COUNT * 6), torso = new THREE.Object3D(), face = new THREE.Object3D(), trunk = new THREE.Object3D(), chest = new THREE.Object3D(), F = LOOK.human.mask;
  face.scale.setScalar(F.size);
  trunk.scale.set(F.neck, F.size, F.neck);
  chest.position.set(0.1, 0.95, 0); // as on a skater (rig.ts)
  chest.rotation.z = -0.2;
  trunk.add(chest);
  group.add(torso, face, trunk);
  const links: GoalieLinks = { group, parts, catchesRight: false, arms, body, torso, face, trunk, chest, place: () => {
    const t = TORSO * 6, m = HEAD * 6;
    torso.position.set(parts[t]!, parts[t + 1]!, parts[t + 2]!);
    torso.scale.set(2 * parts[t + 3]!, 2 * parts[t + 4]!, 2 * parts[t + 5]!);
    face.position.set(parts[m]! + F.x, parts[m + 1]! + F.y, parts[m + 2]!);
    trunk.position.set(parts[t]! - 0.02 - 0.13 * F.neck, parts[t + 1]! + parts[t + 4]! * 0.76 - 1.65 * F.size, parts[t + 2]!);
    for (let k = 0; k < 2; k++) {
      const s = k ? 1 : -1, h = ((k === 1) === links.catchesRight ? GLOVE : BLOCKER) * 6;
      // Shoulder leans subtly toward reach side; wrist enters cleanly into the back cuff of the glove/blocker.
      const reachZ = parts[h + 2]! - (parts[t + 2]! + s * parts[t + 5]! * 0.8);
      const reachY = parts[h + 1]! - (parts[t + 1]! + parts[t + 4]! * 0.44);
      a.set(
        parts[t]! + 0.04,
        parts[t + 1]! + parts[t + 4]! * 0.44 + Math.max(-0.22, Math.min(0.22, reachY * 0.22)),
        parts[t + 2]! + s * parts[t + 5]! * 0.8 + Math.max(-0.35, Math.min(0.35, reachZ * 0.26)),
      );
      b.set(parts[h]! - 0.24, parts[h + 1]! - parts[h + 4]! * 0.68, parts[h + 2]!); // into the cuff: higher up, the sleeve would show in the pocket
      dir.subVectors(b, a);
      const d = dir.length() || 1e-4;
      dir.divideScalar(d);
      const L = Math.max(SLEEVE, Math.min(SLEEVE * 1.22, d * 0.52));
      pole.set(-0.35, -0.75, s * 0.7).addScaledVector(dir, -(-0.35 * dir.x - 0.75 * dir.y + s * 0.7 * dir.z)).normalize();
      mid.addVectors(a, b).multiplyScalar(0.5).addScaledVector(pole, Math.sqrt(Math.max(0, L * L - d * d * 0.25)));
      span(arms[k * 2]!, a, mid, SLEEVE, 1.24);
      span(arms[k * 2 + 1]!, mid, b, SLEEVE, 1.24);
      // Hip to knee. Standing: the knee is behind the top of the pad. Butterfly: at the pad's inner end.
      const p = k * 6, up = parts[p + 4]!, lat = parts[p + 5]!;
      const lie = Math.max(0, Math.min(1, (lat - up) / 0.5 + 0.5));
      a.set(parts[t]! - 0.03, parts[t + 1]! - parts[t + 4]! - 0.38, parts[t + 2]! + s * 0.37);
      b.set(parts[p]! - 0.14, parts[p + 1]! + up * (0.62 - 0.3 * lie), parts[p + 2]! - s * lat * 0.62 * lie);
      span(body[k]!, a, b, 1);
    }
    // Hips: the jersey's tail and the seat of the pants, as wide as the torso drawn above them.
    body[3]!.position.set(parts[t]!, parts[t + 1]! - parts[t + 4]!, parts[t + 2]!);
    body[3]!.scale.set(parts[t + 3]! / 0.5, 1, parts[t + 5]! / 0.9);
    // Neck: halfway between the collar and the mask, leaning with them.
    const n = HEAD * 6;
    a.set(parts[t]!, parts[t + 1]! + parts[t + 4]! * 0.92, parts[t + 2]!);
    b.set(parts[n]! - 0.04, parts[n + 1]! - parts[n + 4]! * 0.55, parts[n + 2]!);
    body[2]!.position.addVectors(a, b).multiplyScalar(0.5);
    dir.subVectors(a, b);
    dir.x *= 0.5; dir.z *= 0.5; // half the lean: the collar stays on the shoulders
    dir.normalize();
    body[2]!.quaternion.setFromUnitVectors(DOWN, dir);
    // Shaft: from the top of the paddle through the blocker hand and a little past it.
    const q = PADDLE * 6, h = BLOCKER * 6;
    a.set(parts[q]!, parts[q + 1]! + parts[q + 4]! * 0.95, parts[q + 2]!);
    b.set(parts[h]! - 0.19, parts[h + 1]!, parts[h + 2]!); // behind the board
    dir.subVectors(b, a);
    const d = dir.length() || 1e-4, len = d + 0.3;
    dir.divideScalar(d);
    stick.position.copy(a).addScaledVector(dir, len / 2);
    stick.quaternion.setFromUnitVectors(DOWN, dir.negate());
    stick.scale.set(1, len, 1);
  } };
  return links;
}
