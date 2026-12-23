import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { toThree } from '../coords';
import { FEEDBACK, prefersReducedMotion } from '../feedbackConfig';
import { feedbackState } from '../feedbackState';
import { box, merge } from '../gear';
import { LOOK } from '../look';
import { SEAT_STRIDE, seatLayout } from './seats';

const C = LOOK.crowd;
const HEAD_Y = 2.25; // vertices at or above this height are the head (torso top is 2.2) (kept skin-coloured)

/** Seated torso and head, origin on the tread, facing local +x, about 60 triangles. */
function figureGeometry() {
  const head = new THREE.SphereGeometry(0.4, 6, 4);
  head.translate(0, 2.65, 0);
  return merge([box(0.8, 2, 1.3, -0.1, 1.2, 0, '#ffffff'), { g: head, color: C.skin }]);
}

/** One draw call of spectators: per-instance shirt colour, idle sway in the vertex shader. */
export function Crowd({ count }: { count: number }) {
  const uTime = useMemo(() => ({ value: 0 }), []);
  const uFlash = useMemo(() => ({ value: 0 }), []);
  const { mesh, geo, mat } = useMemo(() => {
    const geo = figureGeometry();
    const mat = new THREE.MeshLambertMaterial({ vertexColors: true, color: new THREE.Color(C.shade, C.shade, C.shade) });
    mat.onBeforeCompile = (sh) => {
      sh.uniforms.uTime = uTime;
      sh.uniforms.uFlash = uFlash;
      sh.vertexShader = 'uniform float uTime;\nuniform float uFlash;\n' + sh.vertexShader
        .replace('#include <color_vertex>', `#include <color_vertex>
          vColor.rgb = mix(vColor.rgb, color.rgb, step(${HEAD_Y.toFixed(2)}, position.y));
          vColor.rgb += vec3(0.42, 0.14, 0.14) * uFlash;`)
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          float ph = instanceMatrix[3].x * 0.7 + instanceMatrix[3].z * 1.3;
          transformed.z += sin(uTime * 1.5 + ph) * 0.06 * position.y;
          transformed.y += sin(uTime * 2.3 + ph * 2.0) * 0.04 + uFlash * 0.35;`);
    };
    const mesh = new THREE.InstancedMesh(geo, mat, count);
    const seats = seatLayout(count);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0), one = new THREE.Vector3(1, 1, 1);
    const col = new THREE.Color();
    for (let i = 0; i < count; i++) {
      const o = i * SEAT_STRIDE;
      toThree(seats[o], seats[o + 1], seats[o + 2], p);
      m.compose(p, q.setFromAxisAngle(up, seats[o + 3]), one);
      mesh.setMatrixAt(i, m);
      mesh.setColorAt(i, col.set(C.palette[seats[o + 4]]));
    }
    mesh.frustumCulled = false;
    return { mesh, geo, mat };
  }, [count, uTime, uFlash]);

  useEffect(() => () => { mesh.dispose(); geo.dispose(); mat.dispose(); }, [mesh, geo, mat]);
  useFrame((s) => {
    uTime.value = s.clock.elapsedTime;
    if (feedbackState.kind === 'goal' && !prefersReducedMotion()) {
      const elapsed = performance.now() - feedbackState.t0;
      uFlash.value = elapsed >= 0 && elapsed < FEEDBACK.crowdFlash.durationMs
        ? Math.sin((elapsed / FEEDBACK.crowdFlash.durationMs) * Math.PI) * FEEDBACK.crowdFlash.boost
        : 0;
    } else if (uFlash.value !== 0) {
      uFlash.value = 0;
    }
  });
  return <primitive object={mesh} />;
}
