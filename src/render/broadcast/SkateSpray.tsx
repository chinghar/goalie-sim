import { useFrame } from '@react-three/fiber';
import { useMemo } from 'react';
import * as THREE from 'three';
import { S_GOALIE } from '../../sim/snapshot';
import { session } from '../../ui/session';
import { toThree } from '../coords';
import { prefersReducedMotion } from '../feedbackConfig';
import { LOOK } from '../look';
import { skateSprayBuffer, SPRAY_FIELDS, SPRAY_SLOTS } from '../skateController';
import type { Particles } from './particles';

const E = LOOK.effects;

/** Snow off skate blades on stops, hard cuts and goalie pushes, never while gliding. None with reduced motion. */
export function SkateSpray({ fx }: { fx: Particles }) {
  const st = useMemo(() => ({ wait: new Float32Array(SPRAY_SLOTS), at: new THREE.Vector3(), gx: 1e9, gy: 1e9, goalieWait: 0 }), []);

  useFrame((_, delta) => {
    const { wait, at } = st, dt = Math.min(delta, 0.05), gx = session.view[S_GOALIE]!, gy = session.view[S_GOALIE + 1]!;
    const vx = (gx - st.gx) / Math.max(dt, 1e-4), vy = (gy - st.gy) / Math.max(dt, 1e-4), moved = st.gx < 1e8;
    st.gx = gx; st.gy = gy;
    if (session.mode === 'idle' || session.paused || prefersReducedMotion()) return;
    // Hockey stops and hard cuts: a fan of flakes, and a low cloud that settles.
    for (let i = 0; i < SPRAY_SLOTS; i++) {
      if (wait[i]! > 0) wait[i]! -= dt;
      const o = i * SPRAY_FIELDS, power = skateSprayBuffer[o + 2]!;
      if (power < 0.11 || wait[i]! > 0) continue;
      wait[i] = power > 0.65 ? 0.028 : 0.055;
      const dx = skateSprayBuffer[o + 3]!, dz = -skateSprayBuffer[o + 4]!, s = 0.35 + 0.65 * power;
      toThree(skateSprayBuffer[o]!, skateSprayBuffer[o + 1]!, 0.05, at);
      fx.burst(E.stopFlakes, Math.ceil(E.stopFlakes.count * power), at.x + dx * 0.18, at.y, at.z + dz * 0.18, dx, dz, s, 0.3, 0.03, 0.3);
      fx.burst(E.stopCloud, power > 0.4 ? E.stopCloud.count : 1, at.x + dx * 0.4, 0.1, at.z + dz * 0.4, dx, dz, s, 0.3, 0.03, 0.3);
    }
    // The goalie's pushes and slides.
    if (st.goalieWait > 0) st.goalieWait -= dt;
    const speed = Math.hypot(vx, vy);
    if (moved && speed > 8.5 && speed < 45 && st.goalieWait <= 0) {
      st.goalieWait = 0.045;
      const s = 0.35 + 0.4 * Math.min(1, (speed - 8.5) / 14), dx = vx / speed, dz = -vy / speed;
      toThree(gx, gy, 0.06, at);
      fx.burst(E.stopFlakes, 6, at.x, at.y, at.z, dx, dz, s, 0.5, 0.02, 0.5);
      fx.burst(E.stopCloud, 1, at.x, 0.1, at.z, dx, dz, s, 0.5, 0.02, 0.5);
    }
  });

  return null;
}
