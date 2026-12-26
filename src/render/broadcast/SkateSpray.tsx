import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { MAX_SKATERS, S_GOALIE } from '../../sim/snapshot';
import { session } from '../../ui/session';
import { toThree } from '../coords';
import { prefersReducedMotion } from '../feedbackConfig';
import { skateSprayBuffer, SPRAY_FIELDS, SPRAY_SLOTS } from '../skateController';

const POOL = 120;

function makeSnowPuffTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 32; c.height = 32;
  const ctx = c.getContext('2d');
  if (!ctx) return null;
  const g = ctx.createRadialGradient(16, 16, 2, 16, 16, 15);
  g.addColorStop(0, 'rgba(245, 252, 255, 0.95)');
  g.addColorStop(0.5, 'rgba(225, 242, 255, 0.55)');
  g.addColorStop(1, 'rgba(215, 236, 255, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 32, 32);
  const tex = new THREE.CanvasTexture(c);
  tex.needsUpdate = true;
  return tex;
}

/**
 * Single-draw-call instanced soft snow-puff spray driven directly by the unified SkateController's
 * braking, hockey-stop, sharp carving edge angle, and explosive first-stride telemetry.
 * Never emits during normal cruising/gliding; zero per-frame allocations; respects reduced motion.
 */
export function SkateSpray() {
  const st = useMemo(() => {
    // Soft radial snow-puff billboard quad (reads like powdery ice shavings instead of hard polyhedra).
    const geo = new THREE.PlaneGeometry(0.24, 0.24);
    const tex = makeSnowPuffTexture();
    const mat = new THREE.MeshBasicMaterial({
      map: tex ?? undefined,
      color: '#f2f9ff',
      transparent: true,
      opacity: 0.82,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const mesh = new THREE.InstancedMesh(geo, mat, POOL);
    mesh.frustumCulled = false;

    const px = new Float32Array(POOL), py = new Float32Array(POOL), pz = new Float32Array(POOL);
    const vx = new Float32Array(POOL), vy = new Float32Array(POOL), vz = new Float32Array(POOL);
    const life = new Float32Array(POOL), maxLife = new Float32Array(POOL);
    const size = new Float32Array(POOL);
    const cooldown = new Float32Array(SPRAY_SLOTS);

    return {
      geo, tex, mat, mesh, px, py, pz, vx, vy, vz, life, maxLife, size, cooldown,
      head: 0, dummy: new THREE.Object3D(), tmp: new THREE.Vector3(),
      prevGx: 1e9, prevGy: 1e9, goalieCd: 0,
    };
  }, []);

  useEffect(() => () => { st.mesh.dispose(); st.geo.dispose(); st.mat.dispose(); st.tex?.dispose(); }, [st]);

  useFrame((state, dt) => {
    const { mesh, px, py, pz, vx, vy, vz, life, maxLife, size, cooldown, dummy, tmp } = st;
    const reduced = prefersReducedMotion();
    const stepDt = Math.min(dt, 0.05);

    if (!reduced && session.mode !== 'idle' && !session.paused) {
      const countSlots = Math.min(SPRAY_SLOTS, MAX_SKATERS + 1);
      for (let i = 0; i < countSlots; i++) {
        if (cooldown[i] > 0) cooldown[i] -= stepDt;
        const o = i * SPRAY_FIELDS;
        const intensity = skateSprayBuffer[o + 2];
        if (intensity < 0.11 || cooldown[i] > 0) continue;

        const sx = skateSprayBuffer[o], sy = skateSprayBuffer[o + 1];
        const dirX = skateSprayBuffer[o + 3], dirY = skateSprayBuffer[o + 4];
        // Cooldown scales inversely with braking/carving intensity so stops emit a crisp fan burst.
        cooldown[i] = intensity > 0.65 ? 0.028 : 0.055;
        toThree(sx, sy, 0.05, tmp);

        // Convert sim spray direction (dirX, dirY) into Three.js world XZ (simX -> -X? No: check toThree).
        // toThree(x, y, z) maps x -> x, y -> -z, z -> y (see coords.ts). Let's derive exact world dir:
        const wDirX = dirX;
        const wDirZ = -dirY;
        const perpX = -wDirZ;
        const perpZ = wDirX;

        const n = intensity > 0.7 ? 4 : intensity > 0.4 ? 2 : 1;
        for (let k = 0; k < n; k++) {
          const idx = st.head;
          st.head = (st.head + 1) % POOL;
          const fan = ((idx * 7 + k * 3) % 11 - 5) * 0.22;
          const lat = ((idx * 5 + k) % 7 - 3) * 0.11;
          px[idx] = tmp.x + perpX * lat + wDirX * 0.18;
          py[idx] = 0.05 + (k % 2) * 0.04;
          pz[idx] = tmp.z + perpZ * lat + wDirZ * 0.18;

          const spd = (2.4 + intensity * 4.8) * (0.75 + ((idx * 3) % 5) * 0.12);
          vx[idx] = (wDirX + perpX * fan) * spd;
          vy[idx] = 1.8 + intensity * 2.6 + ((idx * 5) % 5) * 0.28;
          vz[idx] = (wDirZ + perpZ * fan) * spd;
          maxLife[idx] = 0.20 + intensity * 0.16 + (idx % 3) * 0.03;
          life[idx] = maxLife[idx];
          size[idx] = 0.75 + intensity * 0.65;
        }
      }

      // Goalie crease-push & butterfly-slide ice spray (proportional to lateral crease speed).
      if (st.goalieCd > 0) st.goalieCd -= stepDt;
      const gx = session.view[S_GOALIE], gy = session.view[S_GOALIE + 1];
      if (st.prevGx < 1e8 && stepDt > 1e-4) {
        const gvx = (gx - st.prevGx) / stepDt, gvy = (gy - st.prevGy) / stepDt;
        const gSpd = Math.hypot(gvx, gvy);
        if (gSpd > 8.5 && gSpd < 45 && st.goalieCd <= 0) {
          const gInt = Math.min(1, (gSpd - 8.5) / 14);
          st.goalieCd = 0.045;
          toThree(gx, gy, 0.06, tmp);
          const wDirX = gvx / gSpd, wDirZ = -gvy / gSpd;
          const perpX = -wDirZ, perpZ = wDirX;
          const cnt = gInt > 0.55 ? 3 : 2;
          for (let k = 0; k < cnt; k++) {
            const idx = st.head;
            st.head = (st.head + 1) % POOL;
            const fan = ((idx * 7 + k * 3) % 9 - 4) * 0.24;
            px[idx] = tmp.x + perpX * (k - 0.5) * 0.35;
            py[idx] = 0.06;
            pz[idx] = tmp.z + perpZ * (k - 0.5) * 0.35;
            const sp = 2.0 + gInt * 3.6;
            vx[idx] = (wDirX + perpX * fan) * sp;
            vy[idx] = 1.4 + gInt * 1.9;
            vz[idx] = (wDirZ + perpZ * fan) * sp;
            maxLife[idx] = 0.18 + gInt * 0.14;
            life[idx] = maxLife[idx];
            size[idx] = 0.7 + gInt * 0.55;
          }
        }
      }
      st.prevGx = gx; st.prevGy = gy;
    }

    let any = false;
    for (let i = 0; i < POOL; i++) {
      if (life[i] > 0) {
        life[i] -= stepDt;
        if (life[i] > 0) {
          any = true;
          px[i] += vx[i] * stepDt;
          py[i] = Math.max(0.02, py[i] + vy[i] * stepDt);
          pz[i] += vz[i] * stepDt;
          // Air drag + gravity so snow plumes arc forward and settle naturally onto the ice.
          vx[i] *= Math.max(0, 1 - 2.4 * stepDt);
          vz[i] *= Math.max(0, 1 - 2.4 * stepDt);
          vy[i] -= 13.5 * stepDt;
          const u = life[i] / maxLife[i];
          dummy.position.set(px[i], py[i], pz[i]);
          dummy.quaternion.copy(state.camera.quaternion);
          dummy.scale.setScalar(Math.max(0.01, (0.55 + (1 - u) * 0.85) * u * size[i]));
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
