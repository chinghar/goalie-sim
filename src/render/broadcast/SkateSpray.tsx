import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { DEFAULT_CONFIG, DT } from '../../sim/config';
import { MAX_SKATERS, S_SHOOTER, S_SKATERS, SKATER_FIELDS } from '../../sim/snapshot';
import { session } from '../../ui/session';
import { toThree } from '../coords';
import { prefersReducedMotion } from '../feedbackConfig';

const POOL = 44;
const { carryForward, carryLateral } = DEFAULT_CONFIG.shooter;

/**
 * Single-draw-call instanced snow/ice spray emitted when skaters carve hard turns,
 * stop sharply, or explode into a stride. Zero per-frame allocations; respects reduced motion.
 */
export function SkateSpray() {
  const st = useMemo(() => {
    const geo = new THREE.BoxGeometry(0.085, 0.085, 0.085);
    const mat = new THREE.MeshBasicMaterial({ color: '#e8f5ff', transparent: true, opacity: 0.72, depthWrite: false });
    const mesh = new THREE.InstancedMesh(geo, mat, POOL);
    mesh.frustumCulled = false;

    const px = new Float32Array(POOL), py = new Float32Array(POOL), pz = new Float32Array(POOL);
    const vx = new Float32Array(POOL), vy = new Float32Array(POOL), vz = new Float32Array(POOL);
    const life = new Float32Array(POOL), maxLife = new Float32Array(POOL);

    const prevVx = new Float32Array(MAX_SKATERS + 1);
    const prevVy = new Float32Array(MAX_SKATERS + 1);
    const prevX = new Float32Array(MAX_SKATERS + 1);
    const prevY = new Float32Array(MAX_SKATERS + 1);
    prevX.fill(1e9);

    return {
      geo, mat, mesh, px, py, pz, vx, vy, vz, life, maxLife,
      prevVx, prevVy, prevX, prevY,
      head: 0, dummy: new THREE.Object3D(), tmp: new THREE.Vector3(),
    };
  }, []);

  useEffect(() => () => { st.mesh.dispose(); st.geo.dispose(); st.mat.dispose(); }, [st]);

  useFrame((_, dt) => {
    const { mesh, px, py, pz, vx, vy, vz, life, maxLife, prevVx, prevVy, prevX, prevY, dummy, tmp } = st;
    const reduced = prefersReducedMotion();
    const stepDt = Math.min(dt, 0.05);

    if (!reduced && session.mode !== 'idle' && !session.paused) {
      const v = session.view;
      for (let i = 0; i <= MAX_SKATERS; i++) {
        let sx: number, sy: number;
        if (i === 0) {
          const fc = v[S_SHOOTER + 2], fs = v[S_SHOOTER + 3], hand = v[S_SHOOTER + 6];
          const ps = v[S_SHOOTER + 7] === 3 ? -hand : hand;
          sx = v[S_SHOOTER] - fc * carryForward - fs * ps * carryLateral;
          sy = v[S_SHOOTER + 1] + fc * ps * carryLateral;
        } else {
          const o = S_SKATERS + (i - 1) * SKATER_FIELDS;
          if (v[o + 4] === 0) { prevX[i] = 1e9; continue; }
          sx = v[o]; sy = v[o + 1];
        }
        const ox = prevX[i], oy = prevY[i];
        prevX[i] = sx; prevY[i] = sy;
        if (ox > 1e8 || stepDt < 1e-4) continue;
        const dist = Math.hypot(sx - ox, sy - oy);
        if (dist > 4) { prevVx[i] = 0; prevVy[i] = 0; continue; }

        const cvx = (sx - ox) / Math.max(DT, stepDt);
        const cvy = (sy - oy) / Math.max(DT, stepDt);
        const ax = (cvx - prevVx[i]) / Math.max(DT, stepDt);
        const ay = (cvy - prevVy[i]) / Math.max(DT, stepDt);
        prevVx[i] = cvx; prevVy[i] = cvy;

        const speed = Math.hypot(cvx, cvy);
        const accel = Math.hypot(ax, ay);
        // Emit ice spray on sharp cuts, stops, or hard pushes.
        if (speed > 4.5 && accel > 28) {
          toThree(sx, sy, 0.08, tmp);
          const count = accel > 60 ? 3 : 2;
          for (let k = 0; k < count; k++) {
            const idx = st.head;
            st.head = (st.head + 1) % POOL;
            const spread = ((idx * 7) % 11 - 5) * 0.45;
            px[idx] = tmp.x + ((idx % 3) - 1) * 0.25;
            py[idx] = 0.08;
            pz[idx] = tmp.z + (((idx * 3) % 3) - 1) * 0.25;
            vx[idx] = cvx * 0.22 + spread;
            vy[idx] = 2.4 + ((idx * 5) % 7) * 0.45;
            vz[idx] = -cvy * 0.22 + ((idx * 3) % 7 - 3) * 0.55;
            maxLife[idx] = 0.24 + (idx % 4) * 0.04;
            life[idx] = maxLife[idx];
          }
        }
      }
    }

    let any = false;
    for (let i = 0; i < POOL; i++) {
      if (life[i] > 0) {
        life[i] -= stepDt;
        if (life[i] > 0) {
          any = true;
          px[i] += vx[i] * stepDt;
          py[i] = Math.max(0.03, py[i] + vy[i] * stepDt);
          pz[i] += vz[i] * stepDt;
          vy[i] -= 13.5 * stepDt;
          const u = life[i] / maxLife[i];
          dummy.position.set(px[i], py[i], pz[i]);
          dummy.rotation.set(u * 4 + i, u * 3, 0);
          dummy.scale.setScalar(Math.max(0.01, u * 1.15));
          dummy.updateMatrix();
          mesh.setMatrixAt(i, dummy.matrix);
          continue;
        }
      }
      dummy.scale.setScalar(0);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    }
    mesh.visible = any;
    if (any) mesh.instanceMatrix.needsUpdate = true;
  });

  return <primitive object={st.mesh} renderOrder={4} />;
}
