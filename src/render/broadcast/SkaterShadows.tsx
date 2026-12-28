import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { DEFAULT_CONFIG } from '../../sim/config';
import { MAX_SKATERS, S_GOALIE, S_SHOOTER, S_SKATERS, SKATER_FIELDS } from '../../sim/snapshot';
import { session } from '../../ui/session';
import { toThree } from '../coords';

const COUNT = MAX_SKATERS + 2; // goalie + shooter + up to 9 skaters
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

/** Single-draw-call soft ice contact shadows under every player (Medium & High quality). */
export function SkaterShadows() {
  const state = useMemo(() => {
    const geo = new THREE.PlaneGeometry(3.4, 3.0);
    geo.rotateX(-Math.PI / 2);
    const tex = makeBlobTexture();
    const mat = new THREE.MeshBasicMaterial({
      map: tex ?? undefined,
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
    });
    const mesh = new THREE.InstancedMesh(geo, mat, COUNT);
    mesh.frustumCulled = false;
    return { mesh, geo, mat, tex, dummy: new THREE.Object3D(), p: new THREE.Vector3() };
  }, []);

  useEffect(() => () => {
    state.mesh.dispose();
    state.geo.dispose();
    state.mat.dispose();
    state.tex?.dispose();
  }, [state]);

  useFrame(() => {
    const v = session.view;
    const { mesh, dummy, p } = state;

    // 0: Goalie shadow
    toThree(v[S_GOALIE], v[S_GOALIE + 1], 0.015, p);
    dummy.position.copy(p);
    dummy.scale.set(1.25, 1, 1.35);
    dummy.updateMatrix();
    mesh.setMatrixAt(0, dummy.matrix);

    // 1: Shooter shadow (offset from carry point to body center)
    const fc = v[S_SHOOTER + 2], fs = v[S_SHOOTER + 3], hand = v[S_SHOOTER + 6];
    const ps = v[S_SHOOTER + 7] === 3 ? -hand : hand;
    const sx = v[S_SHOOTER] - fc * carryForward - fs * ps * carryLateral;
    const sy = v[S_SHOOTER + 1] - fs * carryForward + fc * ps * carryLateral;
    toThree(sx, sy, 0.015, p);
    dummy.position.copy(p);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    mesh.setMatrixAt(1, dummy.matrix);

    // 2..COUNT-1: Other skaters
    for (let i = 0; i < MAX_SKATERS; i++) {
      const o = S_SKATERS + i * SKATER_FIELDS;
      if (v[o + 4] === 0) {
        dummy.scale.setScalar(0);
      } else {
        toThree(v[o], v[o + 1], 0.015, p);
        dummy.position.copy(p);
        dummy.scale.set(1, 1, 1);
      }
      dummy.updateMatrix();
      mesh.setMatrixAt(i + 2, dummy.matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
  });

  return <primitive object={state.mesh} renderOrder={2} />;
}
