import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { LOOK } from '../../src/render/look';
import { jointsOf, unpack } from '../../src/render/human';
import { makeRig } from '../../src/render/rig';

const file = gunzipSync(readFileSync('src/render/human/skater.bin'));
const body = unpack(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer);

describe('realistic skater', () => {
  it('was modelled on the same joints the game moves', () => {
    const rig = makeRig('#c33', new THREE.MeshBasicMaterial(), 'shooter');
    // The stance the clothes were draped in (STANCE in scripts/skater/rigpose.py).
    rig.torso.rotation.z = -0.3;
    rig.helmet.rotation.z = 0.3 * 0.78;
    for (const [leg, side] of [[rig.legL, -1], [rig.legR, 1]] as const) { leg.hip.rotation.set(-side * 0.12, 0, 0.5); leg.knee.rotation.z = -0.85; leg.ankle.rotation.z = 0.4; }
    rig.root.updateMatrixWorld(true);
    const joints = jointsOf(rig), at = new THREE.Vector3(), zero = new THREE.Vector3();
    expect(body.inverses.length).toBe(joints.length);
    for (const i of [0, 1, 2, 3, 6, 9, 10, 11, 12, 13, 14]) { // elbows and hands follow the arm solver
      at.setFromMatrixPosition(joints[i]!.matrixWorld).applyMatrix4(body.inverses[i]!);
      expect(at.distanceTo(zero), `joint ${i}`).toBeLessThan(0.002);
    }
  });

  it('gives every point whole weights on real joints, near and far', () => {
    expect(body.near.length).toBe(Math.max(...LOOK.human.people.map((p) => p.face)) + 1);
    for (const g of [...body.near, body.far]) {
      const w = g.attributes.skinWeight!.array, b = g.attributes.skinIndex!.array, index = g.index!.array;
      for (let i = 0; i < w.length; i += 4) expect(w[i]! + w[i + 1]! + w[i + 2]! + w[i + 3]!).toBe(255);
      expect(Math.max(...b)).toBeLessThan(body.inverses.length);
      expect(Math.max(...index)).toBeLessThan(g.attributes.position!.count);
    }
    expect(body.far.index!.count).toBeLessThan(body.near[0]!.index!.count / 2);
  });
});
