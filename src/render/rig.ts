import * as THREE from 'three';
import type { Pose, LegPose } from './skate';
import { armGeometry, footGeometry, helmetGeometry, shinGeometry, thighGeometry, torsoGeometry } from './figure';

// Jointed skater: pelvis at hip height carries the torso and two legs (hip, knee, ankle). Rig-local X forward, Y up, Z right.
// Zero pose draws the old rigid figure. No React, no per-call allocation in applyPose.

export type Leg = { hip: THREE.Object3D; knee: THREE.Object3D; ankle: THREE.Object3D; blade: THREE.Object3D };
export type Rig = {
  root: THREE.Group; pelvis: THREE.Group; torso: THREE.Group;
  torsoMesh: THREE.Mesh; helmet: THREE.Mesh; armL: THREE.Mesh; armR: THREE.Mesh;
  shoulderL: THREE.Vector3; shoulderR: THREE.Vector3; // torso-local
  legL: Leg; legR: Leg;
};

const HIP_Y = 2.6, HIP_Z = 0.35, THIGH = 1.25, SHIN = 0.95, BLADE_Y = -0.4, BLADE_X = 0.1;

function makeLeg(pelvis: THREE.Object3D, material: THREE.Material, side: -1 | 1): Leg {
  const mesh = (g: THREE.BufferGeometry, parent: THREE.Object3D) => {
    const m = new THREE.Mesh(g, material);
    m.castShadow = true;
    parent.add(m);
  };
  const hip = new THREE.Object3D(); hip.position.set(0, 0, side * HIP_Z); pelvis.add(hip);
  const knee = new THREE.Object3D(); knee.position.y = -THIGH; hip.add(knee);
  const ankle = new THREE.Object3D(); ankle.position.y = -SHIN; knee.add(ankle);
  const blade = new THREE.Object3D(); blade.position.set(BLADE_X, BLADE_Y, 0); ankle.add(blade);
  mesh(thighGeometry(), hip); mesh(shinGeometry(), knee); mesh(footGeometry(), ankle);
  return { hip, knee, ankle, blade };
}

export function makeRig(jersey: string, material: THREE.Material, kind: 'shooter' | 'skater'): Rig {
  const shooter = kind === 'shooter';
  const tx = shooter ? 0.1 : 0.05, hx = shooter ? 0.4 : 0.2, sx = shooter ? 0.3 : 0.17, sy = shooter ? 4.25 : 4.3;
  const root = new THREE.Group();
  const pelvis = new THREE.Group(); pelvis.position.y = HIP_Y; root.add(pelvis);
  const torso = new THREE.Group(); pelvis.add(torso);
  const part = (g: THREE.BufferGeometry, x: number, y: number, z: number) => {
    const m = new THREE.Mesh(g, material);
    m.position.set(x, y - HIP_Y, z); m.castShadow = true; torso.add(m);
    return m;
  };
  const torsoMesh = part(torsoGeometry(jersey), tx, 3.55, 0);
  torsoMesh.rotation.z = shooter ? -0.25 : -0.15;
  const helmet = part(helmetGeometry(), hx, 4.85, 0);
  const armL = part(armGeometry(jersey), sx, sy, -0.62);
  const armR = part(armGeometry(jersey), sx, sy, 0.62);
  return {
    root, pelvis, torso, torsoMesh, helmet, armL, armR,
    shoulderL: armL.position.clone(), shoulderR: armR.position.clone(),
    legL: makeLeg(pelvis, material, -1), legR: makeLeg(pelvis, material, 1),
  };
}

const inv = new THREE.Matrix4();
const p = new THREE.Vector3();

/** Blade point in root-local y. */
function bladeY(leg: Leg): number {
  return p.setFromMatrixPosition(leg.blade.matrixWorld).applyMatrix4(inv).y;
}

function setLeg(leg: Leg, o: LegPose, side: -1 | 1): void {
  leg.hip.rotation.set(side * -o.abduct, side * -o.twist, o.flex);
  leg.knee.rotation.z = -o.knee;
  leg.ankle.rotation.z = o.ankle;
}

export function applyPose(rig: Rig, pose: Pose): void {
  setLeg(rig.legL, pose.legL, -1);
  setLeg(rig.legR, pose.legR, 1);
  rig.pelvis.position.set(0, 0, pose.shift);
  rig.pelvis.rotation.x = pose.roll;
  rig.torso.rotation.set(0, pose.twist, -pose.lean);
  rig.root.updateWorldMatrix(true, false);
  inv.copy(rig.root.matrixWorld).invert();
  rig.pelvis.updateMatrixWorld(true);
  rig.pelvis.position.y = -Math.min(bladeY(rig.legL), bladeY(rig.legR));
  rig.pelvis.updateMatrixWorld(true);
}
