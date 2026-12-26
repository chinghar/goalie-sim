import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { RINK } from '../../sim/config';
import { session } from '../../ui/session';
import { useStore } from '../../ui/store';
import { toThree } from '../coords';
import { FEEDBACK, prefersReducedMotion } from '../feedbackConfig';
import { feedbackState } from '../feedbackState';
import { box, lathe, merge } from '../gear';
import { LOOK } from '../look';
import { SEAT_STRIDE, seatLayout } from './seats';

const C = LOOK.crowd;
const HEAD_Y = 2.25; // vertices at or above this height are the head (torso top is 2.2) (kept skin-coloured)

/** Contoured seated spectator silhouette: tapered jacket torso, rounded shoulders, arms, neck, head & hair/cap (~110 tris). */
function figureGeometry() {
  const head = new THREE.SphereGeometry(0.35, 8, 6);
  head.translate(0.02, 2.6, 0);
  const hair = new THREE.SphereGeometry(0.365, 8, 4, 0, Math.PI * 2, 0, Math.PI * 0.56);
  hair.translate(0, 2.67, 0);
  return merge([
    lathe([[0.46, 0.3], [0.54, 1.05], [0.58, 1.85], [0.42, 2.15], [0.18, 2.22]], -0.04, 0, 0, '#ffffff', 0.68, 1.08, 10),
    box(0.42, 1.02, 0.22, 0.06, 1.18, -0.64, '#ffffff', 0.08),
    box(0.42, 1.02, 0.22, 0.06, 1.18, 0.64, '#ffffff', 0.08),
    { g: head, color: C.skin },
    { g: hair, color: '#27201b' },
  ]);
}

/** Deterministic hash in 0..1 for assigning cheering pockets and individual fan cadence. */
function hash01(n: number): number {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
}

/**
 * One draw call of spectators: per-instance shirt colour, idle sway, and sectioned
 * goal-celebration cheering (fans in active pockets stand, jump, and ripple in a wave).
 */
export function Crowd({ count }: { count: number }) {
  const uTime = useMemo(() => ({ value: 0 }), []);
  const uFlash = useMemo(() => ({ value: 0 }), []);
  const uGoalAge = useMemo(() => ({ value: -1 }), []);
  const uCheer = useMemo(() => ({ value: 0 }), []);
  const uEnergy = useMemo(() => ({ value: 0 }), []);
  const uOtWin = useMemo(() => ({ value: 0 }), []);

  const { mesh, geo, mat } = useMemo(() => {
    const geo = figureGeometry();
    const seats = seatLayout(count);
    // Per-instance cheer metadata: x = cheer strength (0.12 seated stir .. 1.0 erupting section), y = wave delay (s), z = fan phase.
    const cheerAttr = new Float32Array(count * 3);
    const p = new THREE.Vector3();
    for (let i = 0; i < count; i++) {
      const o = i * SEAT_STRIDE;
      toThree(seats[o], seats[o + 1], seats[o + 2], p);
      // Divide the bowl into ~18 angular sections + upper/lower tiers so distinct sections erupt on a goal.
      const ang = Math.atan2(p.z, p.x);
      const sec = Math.floor(((ang + Math.PI) / (Math.PI * 2)) * 18);
      const tier = p.y > 12 ? 1 : 0;
      const secScore = hash01(sec * 13 + tier * 37 + 5);
      const fanNoise = hash01(i * 1.37 + 19);
      // ~55% of sections erupt strongly (with organic fan-level pockets); remaining sections stay mostly seated.
      const active = secScore > 0.42
        ? (fanNoise > 0.14 ? 0.72 + fanNoise * 0.28 : 0.2)
        : (fanNoise > 0.84 ? 0.8 : 0.1);
      // Wave ripples outward from the playable net (x = +goalLineX) across the bowl over ~0.45s.
      const distNorm = Math.min(1, Math.max(0, (RINK.goalLineX - p.x) / (RINK.halfLength * 2)));
      const waveDelay = distNorm * 0.42 + fanNoise * 0.08;
      cheerAttr[i * 3] = active;
      cheerAttr[i * 3 + 1] = waveDelay;
      cheerAttr[i * 3 + 2] = fanNoise * Math.PI * 2;
    }
    geo.setAttribute('aCheer', new THREE.InstancedBufferAttribute(cheerAttr, 3));

    const mat = new THREE.MeshLambertMaterial({ vertexColors: true, color: new THREE.Color(C.shade, C.shade, C.shade) });
    mat.onBeforeCompile = (sh) => {
      sh.uniforms.uTime = uTime;
      sh.uniforms.uFlash = uFlash;
      sh.uniforms.uGoalAge = uGoalAge;
      sh.uniforms.uCheer = uCheer;
      sh.uniforms.uEnergy = uEnergy;
      sh.uniforms.uOtWin = uOtWin;
      sh.vertexShader = 'attribute vec3 aCheer;\nuniform float uTime;\nuniform float uFlash;\nuniform float uGoalAge;\nuniform float uCheer;\nuniform float uEnergy;\nuniform float uOtWin;\n' + sh.vertexShader
        .replace('#include <color_vertex>', `#include <color_vertex>
          vColor.rgb = mix(vColor.rgb, color.rgb, step(${HEAD_Y.toFixed(2)}, position.y));
          float crowdColorMag = mix(aCheer.x, 1.0, uOtWin);
          float wLit = uCheer * crowdColorMag * smoothstep(0.0, 0.25, max(0.0, uGoalAge - aCheer.y));
          vColor.rgb += vec3(0.42, 0.14, 0.14) * uFlash + vec3(0.32, 0.22, 0.14) * wLit;`)
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          float ph = instanceMatrix[3].x * 0.7 + instanceMatrix[3].z * 1.3 + aCheer.z;
          float crowdWaveMag = mix(aCheer.x, 1.0, uOtWin);
          float wave = uCheer * crowdWaveMag * smoothstep(0.0, 0.28, max(0.0, uGoalAge - aCheer.y));
          // Anticipatory stand-up in active pockets when scoring pressure peaks (uEnergy > 0.62).
          float suspenseLift = smoothstep(0.62, 0.98, uEnergy) * aCheer.x * 0.28;
          float standLift = wave * (0.52 + uOtWin * 0.16) + suspenseLift;
          float jump = wave * abs(sin(uGoalAge * 10.5 + ph * 1.7)) * (0.58 + uOtWin * 0.22);
          float pump = wave * sin(uGoalAge * 13.0 + ph) * 0.15 * position.y;
          float swaySpeed = 1.5 + uEnergy * 1.4;
          float leanAmp = 0.06 + uEnergy * 0.05;
          transformed.z += sin(uTime * swaySpeed + ph) * leanAmp * position.y + pump;
          transformed.y += sin(uTime * (2.3 + uEnergy * 1.6) + ph * 2.0) * (0.04 + uEnergy * 0.05) + standLift + jump + uFlash * 0.2;`);
    };

    const mesh = new THREE.InstancedMesh(geo, mat, count);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), sc = new THREE.Vector3();
    const col = new THREE.Color();
    for (let i = 0; i < count; i++) {
      const o = i * SEAT_STRIDE;
      toThree(seats[o], seats[o + 1], seats[o + 2], p);
      // Procedural per-spectator body variation (height, shoulder breadth, slight seated yaw offset).
      const hVar = 0.88 + hash01(i * 3.1 + 7) * 0.24;
      const wVar = 0.90 + hash01(i * 5.7 + 13) * 0.20;
      const yawJitter = (hash01(i * 2.3 + 3) - 0.5) * 0.24;
      sc.set(wVar, hVar, wVar);
      m.compose(p, q.setFromAxisAngle(up, seats[o + 3] + yawJitter), sc);
      mesh.setMatrixAt(i, m);
      mesh.setColorAt(i, col.set(C.palette[seats[o + 4]]));
    }
    mesh.frustumCulled = false;
    return { mesh, geo, mat };
  }, [count, uTime, uFlash, uGoalAge, uCheer, uEnergy, uOtWin]);

  useEffect(() => () => { mesh.dispose(); geo.dispose(); mat.dispose(); }, [mesh, geo, mat]);

  useFrame((s) => {
    uTime.value = s.clock.elapsedTime;
    const reduced = prefersReducedMotion();
    uEnergy.value = reduced || session.paused ? 0 : session.crowdEnergy;
    const otWin = !!(session.otActive && useStore.getState().ot?.winner);
    uOtWin.value = otWin && !reduced ? 1 : 0;
    if ((feedbackState.kind === 'goal' || otWin) && !reduced && !session.paused) {
      const elapsed = performance.now() - feedbackState.t0;
      uFlash.value = elapsed >= 0 && elapsed < FEEDBACK.crowdFlash.durationMs
        ? Math.sin((elapsed / FEEDBACK.crowdFlash.durationMs) * Math.PI) * FEEDBACK.crowdFlash.boost
        : 0;
      if (elapsed >= 0) {
        uGoalAge.value = elapsed * 0.001;
        // Fast 120ms eruption, then sustain the cheering sections until nextShot / replay / pause clears feedbackState.
        const attack = Math.min(1, elapsed / 120);
        const swell = 0.88 + 0.12 * Math.sin(elapsed * 0.003);
        uCheer.value = attack * swell;
      } else if (otWin) {
        uGoalAge.value = Math.max(0.3, uGoalAge.value + 0.016);
        uCheer.value = 1;
      }
    } else if (uFlash.value !== 0 || uCheer.value !== 0) {
      uFlash.value = 0;
      uGoalAge.value = -1;
      uCheer.value = 0;
    }
  });

  return <primitive object={mesh} />;
}
