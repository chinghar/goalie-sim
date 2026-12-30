import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { DEFAULT_CONFIG } from '../../sim/config';
import { MAX_SKATERS, S_GOALIE, S_PARTS, S_SHOOTER, S_SKATERS, SKATER_FIELDS } from '../../sim/snapshot';
import { session } from '../../ui/session';
import { toThree } from '../coords';
import { LOOK } from '../look';
import { bladeSpots } from '../rig';
import { skating } from '../skating';

const PLAYERS = MAX_SKATERS + 2; // goalie, shooter, other skaters
const PADS = PLAYERS, BLADES = PADS + 2; // then the tight shadows: under each pad, then each blade
const COUNT = BLADES + (MAX_SKATERS + 1) * 2;
const C = LOOK.contact;
const { carryForward, carryLateral } = DEFAULT_CONFIG.shooter;

function makeBlobTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 64; c.height = 64;
  const ctx = c.getContext('2d');
  if (!ctx) return null;
  const g = ctx.createRadialGradient(32, 32, 4, 32, 32, 30);
  g.addColorStop(0, 'rgba(6, 14, 26, 0.7)');
  g.addColorStop(0.3, 'rgba(6, 14, 26, 0.44)');
  g.addColorStop(0.62, 'rgba(8, 18, 32, 0.17)');
  g.addColorStop(1, 'rgba(8, 18, 32, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(c);
  tex.needsUpdate = true;
  return tex;
}

/** Soft shadow under every player, and a small dark one where each pad and blade meets the ice, gone as it lifts. One draw call. */
export function SkaterShadows() {
  const state = useMemo(() => {
    const geo = new THREE.PlaneGeometry(1, 1);
    geo.rotateX(-Math.PI / 2);
    const tex = makeBlobTexture();
    const mat = new THREE.MeshBasicMaterial({
      map: tex ?? undefined,
      transparent: true,
      depthWrite: false,
    });
    const mesh = new THREE.InstancedMesh(geo, mat, COUNT);
    mesh.frustumCulled = false;
    // Each instance's colour is only how dark it is.
    mat.onBeforeCompile = (sh) => { sh.fragmentShader = sh.fragmentShader.replace('#include <color_fragment>', 'diffuseColor.a *= vColor.r;'); };
    const dark = new THREE.Color();
    for (let i = 0; i < COUNT; i++) mesh.setColorAt(i, dark.setScalar(i < PADS ? C.body : i < BLADES ? C.pad : C.blade));
    const dummy = new THREE.Object3D(), p = new THREE.Vector3();
    /** The two blades of the skater whose body is at `p`. */
    const blades = (slot: number, hidden: boolean) => {
      for (let k = 0; k < 2; k++) {
        const o = slot * 8 + k * 4, on = hidden ? 0 : Math.max(0, 1 - Math.max(0, bladeSpots[o + 2]!) / C.liftFt);
        dummy.position.set(p.x + bladeSpots[o]!, 0.017, p.z + bladeSpots[o + 1]!);
        dummy.rotation.y = bladeSpots[o + 3]!;
        dummy.scale.set(C.bladeFt[0] * on, 1, C.bladeFt[1] * on);
        dummy.updateMatrix();
        mesh.setMatrixAt(BLADES + slot * 2 + k, dummy.matrix);
      }
      dummy.rotation.y = 0;
    };
    return { mesh, geo, mat, tex, dummy, p, blades };
  }, []);

  useEffect(() => () => {
    state.mesh.dispose();
    state.geo.dispose();
    state.mat.dispose();
    state.tex?.dispose();
  }, [state]);

  useFrame(() => {
    const v = session.view;
    const { mesh, dummy, p, blades } = state;

    // 0: Goalie shadow
    toThree(v[S_GOALIE], v[S_GOALIE + 1], 0.015, p);
    dummy.position.copy(p);
    dummy.rotation.y = 0;
    dummy.scale.set(C.bodyFt * 1.4, 1, C.bodyFt * 1.33);
    dummy.updateMatrix();
    mesh.setMatrixAt(0, dummy.matrix);

    // 1: Shooter shadow (offset from carry point to body center)
    const fc = v[S_SHOOTER + 2], fs = v[S_SHOOTER + 3], hand = v[S_SHOOTER + 6];
    const ps = v[S_SHOOTER + 7] === 3 ? -hand : hand;
    const carry = carryForward + skating[0]!.drawn.back;
    const sx = v[S_SHOOTER] - fc * carry - fs * ps * carryLateral;
    const sy = v[S_SHOOTER + 1] - fs * carry + fc * ps * carryLateral;
    toThree(sx, sy, 0.015, p);
    dummy.position.copy(p);
    dummy.scale.set(C.bodyFt, 1, C.bodyFt);
    if (session.otActive) dummy.scale.setScalar(0); // overtime has no separate shooter
    dummy.updateMatrix();
    mesh.setMatrixAt(1, dummy.matrix);
    blades(0, session.otActive);

    // 2..COUNT-1: Other skaters
    for (let i = 0; i < MAX_SKATERS; i++) {
      const o = S_SKATERS + i * SKATER_FIELDS;
      if (v[o + 4] === 0) {
        dummy.scale.setScalar(0);
      } else {
        const back = skating[i + 1]!.drawn.back;
        toThree(v[o] - v[o + 2] * back, v[o + 1] - v[o + 3] * back, 0.015, p);
        dummy.position.copy(p);
        dummy.scale.set(C.bodyFt, 1, C.bodyFt);
      }
      dummy.updateMatrix();
      mesh.setMatrixAt(i + 2, dummy.matrix);
      blades(i + 1, v[o + 4] === 0);
    }

    // Pads: as long and wide as the pad is on the ice.
    dummy.rotation.y = Math.PI + v[S_GOALIE + 2];
    for (let k = 0; k < 2; k++) {
      const o = S_PARTS + k * 6, on = Math.max(0, 1 - Math.max(0, v[o + 2] - v[o + 5]) / C.liftFt);
      toThree(v[o], v[o + 1], 0.017, dummy.position);
      dummy.scale.set((v[o + 3] * 2 + C.padSpread) * on, 1, (v[o + 4] * 2 + C.padSpread) * on);
      dummy.updateMatrix();
      mesh.setMatrixAt(PADS + k, dummy.matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
  });

  return <primitive object={state.mesh} renderOrder={2} />;
}
