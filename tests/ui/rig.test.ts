import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { newPose, type Pose } from '../../src/render/gait';
import { applyPose, makeRig, type Rig } from '../../src/render/rig';

const mat = new THREE.MeshBasicMaterial();
const v = new THREE.Vector3(), q = new THREE.Quaternion();
const at = (o: THREE.Object3D) => o.getWorldPosition(v).clone();
const posed = (change: Partial<Pose>, kind: 'shooter' | 'skater' = 'skater'): Rig => {
  const rig = makeRig('#c33', mat, kind);
  applyPose(rig, { ...newPose(), ...change });
  return rig;
};

describe('rig', () => {
  it('puts both skates exactly where the pose says, blades level and along their yaw', () => {
    for (const kind of ['shooter', 'skater'] as const) {
      const rig = posed({ lx: -0.6, lz: -1.2, lyaw: 0.5, rx: 0.3, rz: 0.2, ry: 0.2, ryaw: -0.1, hipY: 1.9 }, kind);
      for (const [leg, x, y, z, yaw] of [[rig.legL, -0.6, 0, -1.2, 0.5], [rig.legR, 0.3, 0.2, 0.2, -0.1]] as const) {
        const b = at(leg.blade);
        expect(b.x).toBeCloseTo(x, 3); expect(b.y).toBeCloseTo(y, 3); expect(b.z).toBeCloseTo(z, 3);
        v.set(1, 0, 0).applyQuaternion(leg.blade.getWorldQuaternion(q));
        expect(v.y).toBeCloseTo(0, 6);
        expect(Math.atan2(-v.z, v.x)).toBeCloseTo(yaw, 6);
      }
    }
  });

  it('bends the knees forward over the toes, more the lower the hips', () => {
    const bend = (hipY: number) => {
      const rig = posed({ hipY }), hip = at(rig.legL.hip), knee = at(rig.legL.knee), ankle = at(rig.legL.ankle);
      expect(knee.x).toBeGreaterThan((hip.x + ankle.x) / 2);
      return hip.sub(knee).angleTo(ankle.sub(knee));
    };
    expect(bend(1.8)).toBeLessThan(bend(2.2) - 0.3);
  });

  it('tips the boot with the leg: a skate out to the side stands on its inside edge', () => {
    const rig = posed({ lz: -1.4 });
    v.set(0, 1, 0).applyQuaternion(rig.legL.ankle.getWorldQuaternion(q));
    expect(v.z).toBeGreaterThan(0.3); // the top of the left boot leans in, to the right
  });

  it('a skate farther than the leg can reach keeps the leg straight, never broken', () => {
    const rig = posed({ lz: -4 });
    expect(at(rig.legL.hip).distanceTo(at(rig.legL.ankle))).toBeCloseTo(2.196, 3);
  });

  it('lean to the right puts the right side down, and the head stays nearly level', () => {
    const rig = posed({ hipRoll: 0.3, chestRoll: 0.4, headYaw: 0.5 });
    expect(at(rig.legR.hip).y).toBeLessThan(at(rig.legL.hip).y - 0.1);
    expect(at(rig.armR.shoulder).y).toBeLessThan(at(rig.armL.shoulder).y - 0.3);
    v.set(0, 1, 0).applyQuaternion(rig.helmet.getWorldQuaternion(q));
    expect(v.y).toBeGreaterThan(0.97);
    v.set(1, 0, 0).applyQuaternion(rig.helmet.getWorldQuaternion(q));
    expect(Math.atan2(-v.z, v.x)).toBeCloseTo(0.5, 1); // looking left
  });

  it('applying the same pose twice gives the same matrices', () => {
    const rig = makeRig('#c33', mat, 'skater'), pose = { ...newPose(), lx: -0.8, lz: -1 };
    applyPose(rig, pose);
    const a = rig.legL.blade.matrixWorld.toArray();
    applyPose(rig, newPose());
    applyPose(rig, pose);
    expect(rig.legL.blade.matrixWorld.toArray()).toEqual(a);
  });
});
