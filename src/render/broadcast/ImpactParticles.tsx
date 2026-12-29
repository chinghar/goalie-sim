import { useFrame } from '@react-three/fiber';
import { useMemo } from 'react';
import * as THREE from 'three';
import { NET, PART_NAMES, RINK } from '../../sim/config';
import { S_PARTS, S_PUCK } from '../../sim/snapshot';
import { session } from '../../ui/session';
import { toThree } from '../coords';
import { prefersReducedMotion } from '../feedbackConfig';
import { feedbackState } from '../feedbackState';
import { LOOK } from '../look';
import type { Particles } from './particles';

const E = LOOK.effects;

/** Which piece of gear made the save: the one nearest the puck. */
function savedBy(x: number, y: number, z: number): 'glove' | 'blocker' | 'pad' {
  const v = session.view;
  let best = 1e9, name = '';
  for (let i = 0; i < PART_NAMES.length; i++) {
    const o = S_PARTS + i * 6, dx = v[o]! - x, dy = v[o + 1]! - y, dz = v[o + 2]! - z, d = dx * dx + dy * dy + dz * dz;
    if (d < best) { best = d; name = PART_NAMES[i]!; }
  }
  return name === 'glove' ? 'glove' : name === 'blocker' ? 'blocker' : 'pad';
}

/** Sparks off posts, a burst for each kind of save, and snow knocked off the net by a goal. Also draws every particle, the skates' too. */
export function ImpactParticles({ fx }: { fx: Particles }) {
  const st = useMemo(() => ({ at: new THREE.Vector3(), seq: feedbackState.seq }), []);

  useFrame(({ size, gl }, delta) => {
    const { at } = st, view = session.view;
    fx.uniforms.uHeight.value = size.height * gl.getPixelRatio();
    toThree(view[S_PUCK]!, view[S_PUCK + 1]!, view[S_PUCK + 2]!, fx.uniforms.uPuck.value);
    fx.step(Math.min(delta, 0.05));
    if (feedbackState.seq === st.seq) return;
    st.seq = feedbackState.seq;
    if (prefersReducedMotion()) return;
    const { hitX, hitY, hitZ, kind } = feedbackState, side = hitX < 0 ? -1 : 1;
    if (kind === 'goal') {
      // Snow jumps off the bar, the frame behind it and the mesh.
      fx.burst(E.netFlakes, E.netFlakes.count, side * (RINK.goalLineX + NET.shelfDepth * 0.5), NET.height, 0, side, 0, 1, NET.shelfDepth * 0.6, 0.12, NET.halfWidth);
      fx.burst(E.netCloud, E.netCloud.count, side * (RINK.goalLineX + NET.shelfDepth), NET.height * 0.75, 0, side, 0, 1, 0.5, 0.6, NET.halfWidth);
      return;
    }
    toThree(hitX, hitY, Math.max(0.15, hitZ), at);
    if (kind === 'post') { fx.burst(E.post, E.post.count, at.x, at.y, at.z, -side, 0); return; }
    if (kind !== 'save') return;
    const by = savedBy(hitX, hitY, hitZ);
    for (const b of E[by]) fx.burst(b, b.count, at.x, at.y, at.z, -side, 0);
  });

  return <primitive object={fx.mesh} renderOrder={4} />;
}
