import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { applyPose, makeRig, type Rig } from '../../src/render/rig';
import { newMotion, newPose, skatePose } from '../../src/render/skate';

const mat = new THREE.MeshBasicMaterial();
const v = new THREE.Vector3();
const at = (rig: Rig, o: THREE.Object3D) => {
  rig.root.updateMatrixWorld(true);
  return o.getWorldPosition(v).clone();
};
const stride = (speed: number, phase: number) => skatePose(phase, { ...newMotion(), speed }, newPose());

describe('rig', () => {
  for (const [kind, hx] of [['shooter', 0.4], ['skater', 0.2]] as const) {
    it(`${kind} zero pose reproduces the rigid figure`, () => {
      const rig = makeRig('#c33', mat, kind);
      applyPose(rig, newPose());
      for (const [leg, z] of [[rig.legL, -0.35], [rig.legR, 0.35]] as const) {
        const b = at(rig, leg.blade);
        expect(b.y).toBeCloseTo(0, 2);
        expect(b.z).toBeCloseTo(z, 2);
      }
      const h = at(rig, rig.helmet);
      expect(h.x).toBeCloseTo(hx, 2); expect(h.y).toBeCloseTo(4.85, 2); expect(h.z).toBeCloseTo(0, 2);
    });
  }

  it('stand pose keeps blades on the ice and lowers the pelvis', () => {
    const rig = makeRig('#c33', mat, 'skater');
    applyPose(rig, newPose());
    const zero = rig.pelvis.position.y;
    applyPose(rig, stride(0, 0));
    expect(at(rig, rig.legL.blade).y).toBeCloseTo(0, 2);
    expect(at(rig, rig.legR.blade).y).toBeCloseTo(0, 2);
    expect(rig.pelvis.position.y).toBeLessThan(zero);
  });

  it('stride keeps the lower blade at y = 0 and the pushing blade near the ice', () => {
    const rig = makeRig('#c33', mat, 'skater');
    for (let i = 0; i < 64; i++) {
      const pose = stride(20, (i / 64) * Math.PI * 2);
      applyPose(rig, pose);
      const yl = at(rig, rig.legL.blade).y, yr = at(rig, rig.legR.blade).y;
      expect(Math.min(yl, yr)).toBeCloseTo(0, 6);
      const pushY = pose.legL.abduct > pose.legR.abduct ? yl : yr;
      expect(pushY).toBeLessThanOrEqual(0.35);
    }
  });

  it('weight-leg blade stays on the ice at every speed', () => {
    const rig = makeRig('#c33', mat, 'skater');
    for (const speed of [4, 8, 10, 14, 20, 28]) {
      for (let i = 0; i < 64; i++) {
        const pose = stride(speed, (i / 64) * Math.PI * 2);
        applyPose(rig, pose);
        const yl = at(rig, rig.legL.blade).y, yr = at(rig, rig.legR.blade).y;
        expect(pose.legL.abduct > pose.legR.abduct ? yr : yl).toBeLessThanOrEqual(0.03);
      }
    }
  });

  it('lower blade stays on the ice backward and in a crossover turn', () => {
    const rig = makeRig('#c33', mat, 'skater');
    for (const [speed, travel, turn] of [[12, Math.PI, 0], [20, Math.PI, 0], [20, 0, 2.5], [20, 0, -2.5]]) {
      for (let i = 0; i < 64; i++) {
        const pose = skatePose((i / 64) * Math.PI * 2, { speed, travel, turn }, newPose());
        applyPose(rig, pose);
        const yl = at(rig, rig.legL.blade).y, yr = at(rig, rig.legR.blade).y;
        expect(Math.min(yl, yr)).toBeCloseTo(0, 6);
        // a leaning pelvis lifts the outside hip by hipWidth * sin(roll)
        expect(Math.max(yl, yr)).toBeLessThanOrEqual(0.35 + 0.7 * Math.sin(Math.abs(pose.roll)) + 1e-6);
      }
    }
  });

  it('the push goes rearward skating forward and forward skating backward', () => {
    const rig = makeRig('#c33', mat, 'skater');
    for (const [travel, sign] of [[0, -1], [Math.PI, 1]]) {
      applyPose(rig, skatePose(Math.PI / 2, { speed: 20, travel, turn: 0 }, newPose())); // left leg at the end of its push
      expect(sign * (at(rig, rig.legL.blade).x - at(rig, rig.legR.blade).x)).toBeGreaterThan(0.15);
    }
  });

  it('the push goes out to its own side', () => {
    const rig = makeRig('#c33', mat, 'skater');
    applyPose(rig, stride(20, Math.PI / 2));
    expect(at(rig, rig.legL.blade).z).toBeLessThan(-0.35 - 0.2);
    applyPose(rig, stride(20, -Math.PI / 2));
    expect(at(rig, rig.legR.blade).z).toBeGreaterThan(0.35 + 0.2);
  });

  it('applying the same pose twice gives the same matrices', () => {
    const rig = makeRig('#c33', mat, 'skater');
    const pose = stride(20, 1);
    applyPose(rig, pose);
    const a = rig.legL.blade.matrixWorld.toArray();
    applyPose(rig, stride(5, 2));
    applyPose(rig, pose);
    expect(rig.legL.blade.matrixWorld.toArray()).toEqual(a);
  });

  it('positive roll puts the right side down', () => {
    const rig = makeRig('#c33', mat, 'skater');
    const pose = newPose(); pose.roll = 0.2;
    applyPose(rig, pose);
    expect(at(rig, rig.legR.hip).y).toBeLessThan(at(rig, rig.legL.hip).y - 0.1);
  });

  it('positive leg twist turns each toe outward', () => {
    const rig = makeRig('#c33', mat, 'skater');
    const pose = newPose(); pose.legL.twist = 0.5; pose.legR.twist = 0.5;
    applyPose(rig, pose);
    expect(at(rig, rig.legL.blade).z - at(rig, rig.legL.hip).z).toBeLessThan(-0.01);
    expect(at(rig, rig.legR.blade).z - at(rig, rig.legR.hip).z).toBeGreaterThan(0.01);
  });
});
