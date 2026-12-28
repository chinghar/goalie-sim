import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { NET, RINK } from '../sim/config';
import { session } from '../ui/session';
import { FEEDBACK, prefersReducedMotion } from './feedbackConfig';
import { feedbackState } from './feedbackState';
import { LOOK } from './look';
import { NOISE_GLSL } from './materials';
import { net, NET_POINTS, netShape, writeNet, writeRest } from './netCloth';
import { inGoal } from './netGoal';

export function roundedRect(hl: number, hw: number, r: number, segs: number): THREE.Vector2[] {
  const pts: THREE.Vector2[] = [];
  const corners: [number, number, number][] = [
    [hl - r, hw - r, 0], [-(hl - r), hw - r, Math.PI / 2], [-(hl - r), -(hw - r), Math.PI], [hl - r, -(hw - r), (3 * Math.PI) / 2],
  ];
  for (const [cx, cy, a0] of corners) {
    for (let i = 0; i <= segs; i++) {
      const a = a0 + (i / segs) * (Math.PI / 2);
      pts.push(new THREE.Vector2(cx + r * Math.cos(a), cy + r * Math.sin(a)));
    }
  }
  return pts;
}

/** Nets and the floor under everything. `lamp`: a goal light behind the player's net (the broadcast stage has its own). */
export function Rink({ lamp = false }: { lamp?: boolean }) {
  return (
    <group>
      <mesh rotation-x={-Math.PI / 2} position-y={-0.05}>
        <planeGeometry args={[600, 400]} />
        <meshStandardMaterial color="#10151c" />
      </mesh>
      <Net side={1} lamp={lamp} />
      <Net side={-1} />
    </group>
  );
}

/** Goal frame and mesh. The playable net is at x = +89. */
function Net({ side, lamp = false }: { side: 1 | -1; lamp?: boolean }) {
  const twine = useMemo(() => {
    const g = new THREE.BufferGeometry();
    const pos = new THREE.BufferAttribute(new Float32Array(NET_POINTS * 3), 3), normal = new THREE.BufferAttribute(new Float32Array(NET_POINTS * 3), 3);
    pos.setUsage(THREE.DynamicDrawUsage); normal.setUsage(THREE.DynamicDrawUsage);
    writeRest(pos.array as Float32Array, normal.array as Float32Array);
    g.setAttribute('position', pos); g.setAttribute('normal', normal);
    g.setAttribute('uv', new THREE.BufferAttribute(netShape.uv, 2));
    g.setIndex(netShape.index);
    g.computeBoundingSphere();
    g.boundingSphere!.radius += LOOK.net.limitFt;
    const m = new THREE.MeshStandardMaterial({ color: '#eef2f6', roughness: 0.9, transparent: true, depthWrite: false, side: THREE.DoubleSide });
    m.defines = { USE_UV: '' };
    m.onBeforeCompile = (sh) => {
      // Diamond mesh of twisted cord with knots. Box-filtered, so far away it fades to an even haze instead of flickering.
      sh.fragmentShader = sh.fragmentShader.replace('#include <map_fragment>', `
        vec2 w = vec2(vUv.x + vUv.y, vUv.x - vUv.y) * 4.6;
        vec2 fw = max(fwidth(w), 1e-4), f = abs(fract(w) - 0.5);
        vec2 cord = clamp((0.055 - (0.5 - f)) / fw + 0.5, 0.0, 1.0) * min(vec2(1.0), 0.11 / fw * 1.4);
        float knot = clamp((0.11 - length(0.5 - f)) / max(fw.x, fw.y) + 0.5, 0.0, 1.0) * step(max(fw.x, fw.y), 0.4);
        float cover = max(max(cord.x, cord.y), knot);
        float twist = 0.82 + 0.18 * sin((w.x + w.y) * 40.0) * step(max(fw.x, fw.y), 0.08);
        diffuseColor.rgb *= twist; diffuseColor.a *= min(cover, 0.92);`);
    };
    return { g, m, pos, normal, moved: false };
  }, []);
  const paint = useMemo(() => {
    const m = new THREE.MeshStandardMaterial({ color: '#c81a28', roughness: 0.28, metalness: 0.05 });
    // Chipped, puck-marked enamel.
    m.onBeforeCompile = (sh) => {
      sh.vertexShader = `varying vec3 vFrame;\n${sh.vertexShader}`.replace('#include <begin_vertex>', '#include <begin_vertex>\n vFrame = (modelMatrix * vec4(position, 1.0)).xyz;');
      sh.fragmentShader = `varying vec3 vFrame;\n${NOISE_GLSL}\n${sh.fragmentShader}`
        .replace('#include <color_fragment>', `
          float chip = smoothstep(0.86, 0.88, noise3(vFrame * vec3(21.0, 12.0, 21.0))) * 0.7 * step(0.5, noise3(vFrame * 2.1));
          float mark = smoothstep(0.62, 0.85, noise3(vFrame * vec3(6.0, 14.0, 6.0) + 4.0)) * 0.55;
          diffuseColor.rgb = mix(mix(diffuseColor.rgb, vec3(0.05, 0.04, 0.045), mark), vec3(0.78, 0.76, 0.74), chip);`)
        .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = roughness + 0.3 * max(chip, mark);');
    };
    return m;
  }, []);
  useEffect(() => () => { twine.g.dispose(); twine.m.dispose(); paint.dispose(); }, [twine, paint]);
  const { halfWidth: hw, height: h, depth: d, shelfDepth: sd, postRadius: pr } = NET;
  const lampRef = useRef<THREE.MeshStandardMaterial>(null);
  const lampLightRef = useRef<THREE.PointLight>(null);

  useFrame(() => {
    const isGoal = feedbackState.kind === 'goal' && (feedbackState.hitX === 0 ? side === 1 : feedbackState.hitX * side > 0);
    const elapsed = isGoal ? performance.now() - feedbackState.t0 : -1;
    // The netting: written while it moves, and once more to put it back at rest.
    const moving = net.moving && net.side === side && inGoal();
    if (moving || twine.moved) {
      if (moving) writeNet(session.alpha, twine.pos.array as Float32Array, twine.normal.array as Float32Array);
      else writeRest(twine.pos.array as Float32Array, twine.normal.array as Float32Array);
      twine.pos.needsUpdate = true; twine.normal.needsUpdate = true;
      twine.moved = moving;
    }
    // Red goal light pulse (< 380ms) behind the net.
    const lm = lampRef.current;
    const pl = lampLightRef.current;
    if (lm && pl) {
      if (isGoal && elapsed >= 0 && elapsed < FEEDBACK.goalLight.durationMs) {
        const u = elapsed / FEEDBACK.goalLight.durationMs;
        const pulse = Math.sin(u * Math.PI) * (prefersReducedMotion() ? 0.55 : 1);
        lm.emissiveIntensity = 0.25 + pulse * 3.2;
        pl.intensity = pulse * FEEDBACK.goalLight.intensity;
      } else if (pl.intensity !== 0) {
        lm.emissiveIntensity = 0.15;
        pl.intensity = 0;
      }
    }
  });

  return (
    <group position={[side * RINK.goalLineX, 0, 0]} rotation-y={side === 1 ? 0 : Math.PI}>
      {[-1, 1].map((s) => (
        <mesh material={paint} key={s} position={[0, (h + pr) / 2, -s * (hw + pr)]} castShadow>
          <cylinderGeometry args={[pr, pr, h + pr, 20]} />
        </mesh>
      ))}
      <mesh material={paint} position={[0, h + pr, 0]} rotation-x={Math.PI / 2} castShadow>
        <cylinderGeometry args={[pr, pr, 2 * (hw + 2 * pr), 20]} />
      </mesh>
      {/* Top shelf connected frame & bottom base frame for real 3D net depth. */}
      <mesh material={paint} position={[sd, h + pr * 0.65, 0]} rotation-x={Math.PI / 2}>
        <cylinderGeometry args={[pr * 0.6, pr * 0.6, 2 * hw, 20]} />
      </mesh>
      {[-1, 1].map((s) => (
        <mesh material={paint} key={`top${s}`} position={[sd * 0.5, h + pr * 0.65, -s * hw]} rotation-z={Math.PI / 2}>
          <cylinderGeometry args={[pr * 0.6, pr * 0.6, sd, 20]} />
        </mesh>
      ))}
      <mesh material={paint} position={[d, pr * 0.7, 0]} rotation-x={Math.PI / 2}>
        <cylinderGeometry args={[pr * 0.7, pr * 0.7, 2 * hw * 0.95, 20]} />
      </mesh>
      {[-1, 1].map((s) => (
        <mesh material={paint} key={`base${s}`} position={[d * 0.5, pr * 0.7, -s * hw * 0.975]} rotation-z={Math.PI / 2}>
          <cylinderGeometry args={[pr * 0.65, pr * 0.65, d, 20]} />
        </mesh>
      ))}
      {/* White nylon bottom skirt padding around the back of the net. */}
      <mesh position={[d - 0.04, 0.22, 0]}>
        <boxGeometry args={[0.14, 0.44, 2 * hw * 0.94]} />
        <meshStandardMaterial color="#dce4ec" roughness={0.65} />
      </mesh>
      {/* Subtle dark ground shadow inside the net floor. */}
      <mesh rotation-x={-Math.PI / 2} position={[d * 0.5, 0.011, 0]}>
        <planeGeometry args={[d, 2 * hw * 0.96]} />
        <meshBasicMaterial color="#091320" transparent opacity={0.14} depthWrite={false} />
      </mesh>
      <mesh geometry={twine.g} material={twine.m} renderOrder={1} />
      {/* Red goal light mounted behind the playable net. */}
      {lamp && (
        <group position={[d + 1.6, h + 0.55, 0]}>
          <mesh>
            <cylinderGeometry args={[0.24, 0.28, 0.22, 12]} />
            <meshStandardMaterial color="#141922" roughness={0.5} metalness={0.4} />
          </mesh>
          <mesh position={[0, 0.26, 0]}>
            <cylinderGeometry args={[0.2, 0.22, 0.34, 12]} />
            <meshStandardMaterial ref={lampRef} color="#6b0f18" emissive="#ff2a38" emissiveIntensity={0.15} roughness={0.2} />
          </mesh>
          <pointLight ref={lampLightRef} position={[0, 0.35, 0]} color="#ff2a38" intensity={0} distance={22} decay={2} />
        </group>
      )}
    </group>
  );
}
