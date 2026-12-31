import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { S_LIGHT } from '../sim/snapshot';
import { session } from '../ui/session';
import { toThree } from './coords';
import { LOOK } from './look';

const L = LOOK.party.light;

/** The light that follows a goal scorer through the celebration: a beam from the roof and its pool on the ice. */
export function GoalLight() {
  const parts = useMemo(() => {
    const uniforms = { uAt: { value: new THREE.Vector3() }, uPower: { value: 0 }, uColor: { value: new THREE.Color(L.color) } };
    const mat = (vertexShader: string, fragmentShader: string) => new THREE.ShaderMaterial({
      uniforms, vertexShader, fragmentShader, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    });
    // A tube one foot long and wide, bent in the shader to run from the lamp to the scorer.
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 1, 40, 1, true), mat(`
      uniform vec3 uAt; varying float vDown, vFace;
      void main() {
        vec3 lamp = vec3(sign(uAt.x) * ${L.from.x.toFixed(1)}, ${L.from.y.toFixed(1)}, ${L.from.z.toFixed(1)});
        vDown = 0.5 - position.y;
        vec3 p = mix(lamp, uAt, vDown) + vec3(position.x, 0.0, position.z) * mix(0.6, ${L.radius.toFixed(1)}, vDown);
        vec3 v = normalize(cameraPosition - p);
        vFace = abs(dot(normalize(vec3(position.x, 0.0, position.z)), normalize(vec3(v.x, 0.0, v.z))));
        gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
      }`, `
      uniform vec3 uColor; uniform float uPower; varying float vDown, vFace;
      void main() { gl_FragColor = vec4(uColor * vFace * vFace * mix(1.0, 0.55, vDown) * uPower * ${L.beam.toFixed(2)}, 1.0); }`));
    const pool = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat(`
      uniform vec3 uAt; varying vec2 vAt;
      void main() { vAt = position.xy; gl_Position = projectionMatrix * viewMatrix * vec4(uAt + vec3(position.x, 0.0, -position.y) * ${(L.radius * 1.25).toFixed(2)} + vec3(0.0, 0.02, 0.0), 1.0); }`, `
      uniform vec3 uColor; uniform float uPower; varying vec2 vAt;
      void main() { gl_FragColor = vec4(uColor * smoothstep(1.0, 0.55, length(vAt)) * uPower * ${L.pool.toFixed(2)}, 1.0); }`));
    for (const m of [beam, pool]) { m.frustumCulled = false; m.renderOrder = 3; }
    return { beam, pool, uniforms };
  }, []);
  useEffect(() => () => { for (const m of [parts.beam, parts.pool]) { m.geometry.dispose(); m.material.dispose(); } }, [parts]);
  useFrame(() => {
    const v = session.view, on = v[S_LIGHT + 2]!;
    parts.beam.visible = parts.pool.visible = on > 0.01;
    parts.uniforms.uPower.value = on;
    toThree(v[S_LIGHT]!, v[S_LIGHT + 1]!, 0, parts.uniforms.uAt.value);
  });
  return <><primitive object={parts.beam} /><primitive object={parts.pool} /></>;
}
