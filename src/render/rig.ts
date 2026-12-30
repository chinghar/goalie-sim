import * as THREE from 'three';
import type { Pose } from './gait';
import {
  footGeometry, forearmGeometry, helmetGeometry, helmetShellGeometry, numberGeometry, shinGeometry,
  steelRunnerGeometry, thighGeometry, TONES, torsoGeometry, upperArmGeometry, visorGlassGeometry,
} from './figure';
import { MAX_SKATERS } from '../sim/snapshot';
import { LOOK } from './look';
import { HELMET_SHELL_MAT, LOW_MAT, LOW_NUMBER_MAT, LOW_VISOR_MAT, NUMBER_MAT, STEEL_RUNNER_MAT, VISOR_GLASS_MAT } from './materials';

// Jointed skater: pelvis at hip height carries the torso, two 2-bone legs (hip, knee, ankle, blade)
// and two 2-bone arms (shoulder, elbow, hand) solved via analytical 2-bone IK.
// Rig-local X forward, Y up, Z right. No React, no per-call allocation in applyPose / solveArmIK.

export type Leg = { hip: THREE.Object3D; knee: THREE.Object3D; thighMesh: THREE.Mesh; shinMesh: THREE.Mesh; ankle: THREE.Object3D; blade: THREE.Object3D };
export type Arm = {
  shoulder: THREE.Object3D;
  upperMesh: THREE.Mesh;
  elbow: THREE.Object3D;
  forearmMesh: THREE.Mesh;
  hand: THREE.Object3D;
};
export type Rig = {
  root: THREE.Group; pelvis: THREE.Group; torso: THREE.Group;
  torsoMesh: THREE.Mesh; numberMesh: THREE.Mesh; helmet: THREE.Mesh; shellMesh: THREE.Mesh;
  armL: Arm; armR: Arm;
  shoulderL: THREE.Vector3; shoulderR: THREE.Vector3; // torso-local
  legL: Leg; legR: Leg;
  meshes: THREE.Mesh[];
};

export const HIP_Y = 2.6;
const HIP_Z = 0.35, THIGH = 1.25, SHIN = 0.95, BLADE_Y = -0.4, BLADE_X = 0.1;
export const UPPER_ARM_LEN = 0.78;
export const FOREARM_LEN = 0.76;

function makeLeg(pelvis: THREE.Object3D, jersey: string, material: THREE.Material, side: -1 | 1, trim?: string, accent?: string): Leg {
  const mesh = (g: THREE.BufferGeometry, parent: THREE.Object3D) => {
    const m = new THREE.Mesh(g, material);
    m.castShadow = m.receiveShadow = true;
    parent.add(m);
    return m;
  };
  const hip = new THREE.Object3D(); hip.position.set(0, 0, side * HIP_Z); pelvis.add(hip);
  const knee = new THREE.Object3D(); knee.position.y = -THIGH; hip.add(knee);
  const ankle = new THREE.Object3D(); ankle.position.y = -SHIN; knee.add(ankle);
  const blade = new THREE.Object3D(); blade.position.set(BLADE_X, BLADE_Y, 0); ankle.add(blade);
  const thighMesh = mesh(thighGeometry(jersey), hip);
  const shinMesh = mesh(shinGeometry(jersey, trim, accent), knee);
  mesh(footGeometry(), ankle);
  const steel = new THREE.Mesh(steelRunnerGeometry(), material === LOW_MAT ? LOW_MAT : STEEL_RUNNER_MAT);
  steel.castShadow = true;
  ankle.add(steel);
  return { hip, knee, thighMesh, shinMesh, ankle, blade };
}

function makeArm(torso: THREE.Object3D, jersey: string, material: THREE.Material, x: number, y: number, z: number, trim?: string, accent?: string): Arm {
  const shoulder = new THREE.Object3D();
  shoulder.position.set(x, y - HIP_Y, z);
  torso.add(shoulder);
  const upperMesh = new THREE.Mesh(upperArmGeometry(jersey, trim), material);
  upperMesh.castShadow = upperMesh.receiveShadow = true;
  shoulder.add(upperMesh);
  const elbow = new THREE.Object3D();
  elbow.position.set(0, -UPPER_ARM_LEN, 0);
  shoulder.add(elbow);
  const forearmMesh = new THREE.Mesh(forearmGeometry(jersey, accent), material);
  forearmMesh.castShadow = forearmMesh.receiveShadow = true;
  elbow.add(forearmMesh);
  const hand = new THREE.Object3D();
  hand.position.set(0, -FOREARM_LEN, 0);
  elbow.add(hand);
  return { shoulder, upperMesh, elbow, forearmMesh, hand };
}

/** With LOW_MAT the whole figure is drawn in that one plain material. */
export function makeRig(jersey: string, material: THREE.Material, kind: 'shooter' | 'skater', trim?: string, accent?: string, num = 9): Rig {
  const shooter = kind === 'shooter', shaped = material !== LOW_MAT;
  const tx = shooter ? 0.1 : 0.05, hx = shooter ? 0.4 : 0.2, sx = shooter ? 0.3 : 0.17, sy = shooter ? 4.25 : 4.3;
  const root = new THREE.Group();
  const pelvis = new THREE.Group(); pelvis.position.y = HIP_Y; root.add(pelvis);
  const torso = new THREE.Group(); pelvis.add(torso);
  const part = (g: THREE.BufferGeometry, x: number, y: number, z: number) => {
    const m = new THREE.Mesh(g, material);
    m.position.set(x, y - HIP_Y, z); m.castShadow = m.receiveShadow = true; torso.add(m);
    return m;
  };
  const torsoMesh = part(torsoGeometry(jersey, trim, accent), tx, 3.55, 0);
  torsoMesh.rotation.z = shooter ? -0.2 : -0.14;
  const numberMesh = new THREE.Mesh(numberGeometry(num, jersey, trim, accent), shaped ? NUMBER_MAT : LOW_NUMBER_MAT);
  torsoMesh.add(numberMesh);
  const helmet = part(helmetGeometry(num % TONES.length), hx, 4.85, 0);
  // Glossy helmet shell and see-through visor on the head.
  const shell = new THREE.Mesh(helmetShellGeometry(jersey), shaped ? HELMET_SHELL_MAT : LOW_MAT);
  shell.castShadow = true;
  helmet.add(shell);
  const visor = new THREE.Mesh(visorGlassGeometry(), shaped ? VISOR_GLASS_MAT : LOW_VISOR_MAT);
  helmet.add(visor);
  const armL = makeArm(torso, jersey, material, sx, sy, -0.62, trim, accent);
  const armR = makeArm(torso, jersey, material, sx, sy, 0.62, trim, accent);
  const rig: Rig = {
    root, pelvis, torso, torsoMesh, numberMesh, helmet, shellMesh: shell, armL, armR,
    shoulderL: armL.shoulder.position.clone(), shoulderR: armR.shoulder.position.clone(),
    legL: makeLeg(pelvis, jersey, material, -1, trim, accent), legR: makeLeg(pelvis, jersey, material, 1, trim, accent),
    meshes: [],
  };
  // Nobody is quite the same size: a little taller or shorter above the waist, a little broader or slimmer. Skates, stride and stick stay put.
  const { height, build } = LOOK.figureVary, tall = (((num + 2) * 37 + 5) % 11) / 5 - 1, broad = (((num + 4) * 53 + 6) % 13) / 6 - 1; // -1..1; number 9 is average
  torso.scale.setScalar(1 + height * tall);
  torsoMesh.scale.set(1 + build * broad, 1, 1 + build * broad);
  for (const m of [armL.upperMesh, armR.upperMesh, rig.legL.thighMesh, rig.legR.thighMesh]) m.scale.set(1 + build * broad, 1, 1 + build * broad);
  root.traverse((o) => { if ((o as THREE.Mesh).isMesh) rig.meshes.push(o as THREE.Mesh); });
  return rig;
}

/** Swap every piece to its distant or its close-up shape. */
export function setDetail(rig: Rig, far: boolean): void {
  for (const m of rig.meshes) {
    const other = far ? m.geometry.userData.far : m.geometry.userData.near;
    if (other) m.geometry = other as THREE.BufferGeometry;
  }
}

const fwd = new THREE.Vector3(), up = new THREE.Vector3(), hinge = new THREE.Vector3(), front = new THREE.Vector3();
const hipAt = new THREE.Vector3(), to = new THREE.Vector3(), bone = new THREE.Vector3();
const basis = new THREE.Matrix4(), turn = new THREE.Euler(0, 0, 0, 'YXZ');
const qPelvis = new THREE.Quaternion(), qThigh = new THREE.Quaternion(), qShin = new THREE.Quaternion(), qPart = new THREE.Quaternion();

/** Bend one leg so its skate stands at (x, y, z) with the blade along `yaw`: the knee goes forward over the toe, and the boot tips with the shin. */
function setLeg(leg: Leg, pelvis: THREE.Object3D, side: -1 | 1, x: number, y: number, z: number, yaw: number, toe: number): void {
  const ct = Math.cos(toe), st = Math.sin(toe);
  fwd.set(Math.cos(yaw) * ct, -st, -Math.sin(yaw) * ct);
  hipAt.set(0, 0, side * HIP_Z).applyQuaternion(qPelvis).add(pelvis.position);
  // The middle of the blade, from the point it touches: with the toe down, the heel is up.
  to.set(x, y + 0.4 * st, z);
  up.subVectors(hipAt, to).addScaledVector(fwd, -up.dot(fwd)).normalize();
  to.addScaledVector(fwd, -BLADE_X).addScaledVector(up, -BLADE_Y);
  up.subVectors(hipAt, to);
  const d = Math.min(up.length(), THIGH + SHIN - 0.004);
  up.normalize();
  hinge.crossVectors(fwd, up).normalize();
  front.crossVectors(up, hinge);
  const a = Math.acos(Math.max(-1, Math.min(1, (THIGH * THIGH + d * d - SHIN * SHIN) / (2 * THIGH * d)))), sa = Math.sin(a), ca = Math.cos(a);
  // Thigh: from the hip toward the knee, which is `a` ahead of the straight line to the ankle.
  bone.copy(up).multiplyScalar(ca).addScaledVector(front, -sa);
  qThigh.setFromRotationMatrix(basis.makeBasis(to.crossVectors(bone, hinge), bone, hinge));
  leg.hip.quaternion.copy(qPelvis).invert().multiply(qThigh);
  const k = Math.PI - Math.acos(Math.max(-1, Math.min(1, (THIGH * THIGH + SHIN * SHIN - d * d) / (2 * THIGH * SHIN))));
  leg.knee.rotation.set(0, 0, -k);
  qShin.copy(qThigh).multiply(leg.knee.quaternion);
  hinge.crossVectors(fwd, up).normalize();
  up.crossVectors(hinge, fwd);
  leg.ankle.quaternion.setFromRotationMatrix(basis.makeBasis(fwd, up, hinge)).premultiply(qShin.invert());
}

/** Stand the figure in a pose. The skates are the fixed points: hips, knees and ankles bend to suit. */
export function applyPose(rig: Rig, p: Pose): void {
  rig.pelvis.position.set(p.hipX - p.back, p.hipY, p.hipZ);
  qPelvis.setFromEuler(turn.set(p.hipRoll, p.hipYaw, -p.hipPitch));
  rig.pelvis.quaternion.copy(qPelvis);
  setLeg(rig.legL, rig.pelvis, -1, p.lx - p.back, p.ly, p.lz, p.lyaw, p.ltoe);
  setLeg(rig.legR, rig.pelvis, 1, p.rx - p.back, p.ry, p.rz, p.ryaw, p.rtoe);
  qPart.setFromEuler(turn.set(p.chestRoll, p.chestYaw, -p.chestPitch));
  rig.torso.quaternion.copy(qPelvis).invert().multiply(qPart);
  // The eyes stay level whatever the chest does.
  rig.helmet.quaternion.copy(qPart).invert().multiply(qPart.setFromEuler(turn.set(p.chestRoll * 0.3, p.headYaw, -p.headPitch)));
  rig.root.updateWorldMatrix(true, false);
  rig.pelvis.updateMatrixWorld(true);
}

/** Where the hands belong with the chest like this, in the figure's own space: `ahead` and `below` the shoulders. */
export function handsAt(p: Pose, ahead: number, below: number, out: THREE.Vector3): THREE.Vector3 {
  const s = 1.7 * Math.sin(p.chestPitch), y = 1.7 * Math.cos(p.chestPitch);
  return out.set(p.hipX - p.back + s + ahead, p.hipY + y - below, p.hipZ + y * Math.sin(p.chestRoll));
}

/** Where each skater's two blades are, for their contact shadows: x and z from the body, height, and yaw. Slot 0 is the shooter. */
export const bladeSpots = new Float32Array((MAX_SKATERS + 1) * 8);
export function noteBlades(slot: number, rig: Rig): void {
  for (let k = 0; k < 2; k++) {
    const e = (k ? rig.legR : rig.legL).blade.matrixWorld.elements, o = slot * 8 + k * 4, at = rig.root.matrixWorld.elements;
    bladeSpots[o] = e[12]! - at[12]!; bladeSpots[o + 1] = e[14]! - at[14]!; bladeSpots[o + 2] = e[13]!;
    bladeSpots[o + 3] = Math.atan2(-e[2]!, e[0]!);
  }
}

/** How far (ft) an impact shakes the camera this frame: replay motion blur leaves it out. */
export const camShake = new THREE.Vector3();

// Pre-allocated scratch vectors for zero-allocation 2-bone analytical arm IK.
const _DOWN = new THREE.Vector3(0, -1, 0);
const _toT = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _pole = new THREE.Vector3();
const _bend = new THREE.Vector3();
const _upperDir = new THREE.Vector3();
const _foreDir = new THREE.Vector3();
const _qInv = new THREE.Quaternion();

/**
 * Analytical 2-bone Law-of-Cosines IK for one arm (0 = left, 1 = right).
 * Places the glove cleanly at `targetTorsoLocal` with elbows bending naturally outward/back.
 */
export function solveArmIK(rig: Rig, k: 0 | 1, targetTorsoLocal: THREE.Vector3): void {
  const arm = k === 0 ? rig.armL : rig.armR;
  const shPos = k === 0 ? rig.shoulderL : rig.shoulderR;
  const side = k === 0 ? -1 : 1;

  _toT.subVectors(targetTorsoLocal, shPos);
  const rawDist = _toT.length();
  const L1 = UPPER_ARM_LEN;
  const L2 = FOREARM_LEN;
  const minD = Math.abs(L1 - L2) + 0.04;
  const maxD = L1 + L2 - 0.015;
  const d = Math.max(minD, Math.min(maxD, rawDist));

  if (rawDist < 1e-5) _dir.set(0, -1, 0);
  else _dir.copy(_toT).divideScalar(rawDist);

  // Pole vector points outward and slightly back/down so elbows never invert.
  _pole.set(-0.38, -0.42, side * 0.85);
  _bend.copy(_pole).addScaledVector(_dir, -_pole.dot(_dir));
  if (_bend.lengthSq() < 1e-5) _bend.set(0, 0, side);
  else _bend.normalize();

  // Law of cosines for shoulder angle alpha between _dir and upper arm.
  const cosA = Math.max(-1, Math.min(1, (L1 * L1 + d * d - L2 * L2) / (2 * L1 * d)));
  const sinA = Math.sqrt(Math.max(0, 1 - cosA * cosA));

  // Upper arm direction in torso-local space.
  _upperDir.copy(_dir).multiplyScalar(cosA).addScaledVector(_bend, sinA).normalize();
  arm.shoulder.quaternion.setFromUnitVectors(_DOWN, _upperDir);

  // Forearm direction from elbow to clamped hand target, transformed into shoulder-local space.
  _foreDir.copy(_dir).multiplyScalar(d).addScaledVector(_upperDir, -L1);
  if (_foreDir.lengthSq() < 1e-6) _foreDir.copy(_upperDir);
  else _foreDir.normalize();

  _qInv.copy(arm.shoulder.quaternion).invert();
  _foreDir.applyQuaternion(_qInv).normalize();
  arm.elbow.quaternion.setFromUnitVectors(_DOWN, _foreDir);

  // Subtle stretch only if target exceeds natural reach (keeps hands glued to stick even in extreme slap windups).
  const stretch = rawDist > maxD ? Math.min(1.22, rawDist / maxD) : 1;
  arm.shoulder.scale.set(1, stretch, 1);
}
