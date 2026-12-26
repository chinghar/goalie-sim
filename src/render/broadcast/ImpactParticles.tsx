import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { toThree } from '../coords';
import { FEEDBACK, prefersReducedMotion } from '../feedbackConfig';
import { feedbackState } from '../feedbackState';
import { snowMaterial, snowTexture } from './snow';

const MAX_P = Math.max(FEEDBACK.particles.saveCount, FEEDBACK.particles.postCount);

/**
 * Lightweight instanced particle burst for saves (crisp ice/snow spray) and posts (amber sparks).
 * Zero per-frame allocations, < 300ms lifetime, and disabled when prefers-reduced-motion is set.
 */
export function ImpactParticles() {
  const state = useMemo(() => {
    const geo = new THREE.PlaneGeometry(0.2, 0.2);
    const tex = snowTexture();
    const mat = snowMaterial(tex);
    mat.opacity = 0;
    const mesh = new THREE.InstancedMesh(geo, mat, MAX_P);
    mesh.visible = false;
    mesh.frustumCulled = false;
    // Deterministic precomputed unit-ish burst directions (no Math.random in useFrame).
    const dirs = new Float32Array(MAX_P * 3);
    const speeds = new Float32Array(MAX_P);
    for (let i = 0; i < MAX_P; i++) {
      const a = (i / MAX_P) * Math.PI * 2 + (i % 3) * 0.31;
      const elev = 0.25 + ((i * 7) % 11) * 0.08;
      // Spray fans forward toward the ice (-x in Three.js) and outward laterally/upward.
      dirs[i * 3] = -0.35 - Math.abs(Math.cos(a)) * 0.65;
      dirs[i * 3 + 1] = elev;
      dirs[i * 3 + 2] = Math.sin(a) * 0.95;
      speeds[i] = 0.55 + ((i * 5) % 9) * 0.08;
    }
    return {
      geo, tex, mat, mesh, dirs, speeds,
      origin: new THREE.Vector3(),
      dummy: new THREE.Object3D(),
      color: new THREE.Color(),
      lastSeq: 0,
      active: false,
      spark: false,
      durMs: 0,
      baseSpeed: 0,
      count: 0,
    };
  }, []);

  useEffect(() => () => {
    state.mesh.dispose();
    state.geo.dispose();
    state.mat.dispose();
    state.tex?.dispose();
  }, [state]);

  useFrame(({ camera }) => {
    const { mesh, mat, dirs, speeds, origin, dummy } = state;
    if (feedbackState.seq !== state.lastSeq) {
      state.lastSeq = feedbackState.seq;
      const k = feedbackState.kind;
      if ((k === 'save' || k === 'post') && !prefersReducedMotion()) {
        toThree(feedbackState.hitX, feedbackState.hitY, Math.max(0.15, feedbackState.hitZ), origin);
        const isPost = k === 'post';
        state.durMs = isPost ? FEEDBACK.particles.postMs : FEEDBACK.particles.saveMs;
        state.baseSpeed = isPost ? FEEDBACK.particles.postSpeedFtS : FEEDBACK.particles.saveSpeedFtS;
        state.count = isPost ? FEEDBACK.particles.postCount : FEEDBACK.particles.saveCount;
        state.color.set(isPost ? FEEDBACK.particles.postColor : FEEDBACK.particles.saveColor);
        mat.color.copy(state.color);
        state.spark = isPost;
        state.active = true;
        mesh.visible = true;
      } else {
        state.active = false;
        mesh.visible = false;
      }
    }
    if (!state.active) return;

    const elapsed = performance.now() - feedbackState.t0;
    if (elapsed < 0 || elapsed >= state.durMs || feedbackState.kind === 'none') {
      state.active = false;
      mesh.visible = false;
      mat.opacity = 0;
      return;
    }

    const u = elapsed / state.durMs;
    const t = elapsed * 0.001;
    const drag = 1 - u * 0.45;
    mat.opacity = (1 - u) * (1 - u) * 0.88;

    for (let i = 0; i < MAX_P; i++) {
      if (i >= state.count) {
        dummy.scale.setScalar(0);
        dummy.updateMatrix();
        mesh.setMatrixAt(i, dummy.matrix);
        continue;
      }
      const sp = state.baseSpeed * speeds[i] * drag;
      dummy.position.set(
        origin.x + dirs[i * 3] * sp * t,
        Math.max(0.05, origin.y + dirs[i * 3 + 1] * sp * t - 14 * t * t),
        origin.z + dirs[i * 3 + 2] * sp * t,
      );
      dummy.quaternion.copy(camera.quaternion);
      // Puffs spread as they thin out; sparks shrink.
      dummy.scale.setScalar(state.spark ? Math.max(0.01, (1 - u) * 0.6) : (0.5 + (i % 4) * 0.45) * (0.7 + u * 1.6));
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
  });

  return <primitive object={state.mesh} renderOrder={4} />;
}
