import { useFrame } from '@react-three/fiber';
import { useEffect, useLayoutEffect, useMemo } from 'react';
import * as THREE from 'three';
import { DEFAULT_CONFIG, NET, RINK } from '../sim/config';
import { MAX_SKATERS, S_GOALIE, S_SHOOTER, S_SKATERS, SKATER_FIELDS } from '../sim/snapshot';
import { session } from '../ui/session';
import { useStore } from '../ui/store';
import { gearColors, LOOK } from './look';
import { skating } from './skating';

const PLAYERS = MAX_SKATERS + 2; // goalie, shooter, other skaters
const COUNT = PLAYERS + 4; // and the goal posts
const { carryForward, carryLateral } = DEFAULT_CONFIG.shooter;

/**
 * Blurred reflections of players and goal posts in the ice for Low and Medium, where a real mirror image costs too much.
 * Each is one soft upright shape in the wearer's colours, laid on the ice where its mirror image would be seen. One draw call.
 */
export function IceReflections({ strength }: { strength: number }) {
  const teamColors = useStore((s) => s.teamColors);
  const gear = useStore((s) => s.settings.gear);
  const state = useMemo(() => {
    const plane = new THREE.PlaneGeometry(2, 1, 1, 6);
    plane.translate(0, 0.5, 0);
    const g = new THREE.InstancedBufferGeometry();
    g.setIndex(plane.index);
    g.setAttribute('position', plane.attributes.position!);
    g.instanceCount = COUNT;
    const at = new THREE.InstancedBufferAttribute(new Float32Array(COUNT * 4), 4), shirt = new THREE.InstancedBufferAttribute(new Float32Array(COUNT * 3), 3), legs = new THREE.InstancedBufferAttribute(new Float32Array(COUNT * 3), 3);
    at.setUsage(THREE.DynamicDrawUsage); shirt.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('aAt', at); g.setAttribute('aShirt', shirt); g.setAttribute('aLegs', legs);
    const post = new THREE.Color('#c81a28');
    for (let i = 0; i < 4; i++) {
      const k = PLAYERS + i, side = i < 2 ? 1 : -1;
      at.setXYZW(k, side * RINK.goalLineX, (i % 2 ? 1 : -1) * NET.halfWidth, 0.13, NET.height);
      shirt.setXYZ(k, post.r, post.g, post.b); legs.setXYZ(k, post.r, post.g, post.b);
    }
    const m = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1, fog: false,
      uniforms: { uPower: { value: strength } },
      vertexShader: `attribute vec4 aAt; attribute vec3 aShirt, aLegs; varying vec3 vShirt, vLegs; varying vec2 vAt; varying float vPost, vFacing, vGoalie;
        void main() {
          // The mirror image stands below the ice: find where the line of sight to it crosses the surface.
          float h = position.y * aAt.w, high = max(cameraPosition.y, 0.05), k = high / (high + h);
          vec2 to = aAt.xy - cameraPosition.xz, side = normalize(vec2(-to.y, to.x));
          vec2 p = cameraPosition.xz + (to + side * position.x * aAt.z * (1.0 + 0.5 * position.y)) * k;
          vShirt = aShirt; vLegs = aLegs; vAt = vec2(position.x, position.y); vPost = step(aAt.z, 0.2); vGoalie = step(1.6, aAt.z);
          vFacing = high / length(vec3(to, high));
          gl_Position = projectionMatrix * viewMatrix * vec4(p.x, 0.012, p.y, 1.0);
        }`,
      fragmentShader: `varying vec3 vShirt, vLegs; varying vec2 vAt; varying float vPost, vFacing, vGoalie; uniform float uPower;
        void main() {
          float v = vAt.y, blur = 0.08 + 0.25 * v; // scraped ice blurs more the higher the thing it mirrors
          float wide = mix(0.42 + 0.34 * smoothstep(0.35, 0.6, v) - 0.45 * smoothstep(0.78, 0.92, v), 0.5, vPost);
          float shape = 1.0 - smoothstep(wide - blur, wide + blur, abs(vAt.x));
          vec3 pants = mix(vec3(0.04, 0.045, 0.055), vLegs, vGoalie); // the goalie's are behind the pads
          vec3 c = mix(mix(vLegs, pants, smoothstep(0.2, 0.3, v)), vShirt, smoothstep(0.38, 0.5, v));
          c = mix(c, vLegs, vPost);
          float a = shape * (1.0 - smoothstep(0.25, 1.0, v)) * uPower * (0.35 + 0.65 * pow(1.0 - vFacing, 3.0));
          gl_FragColor = vec4(c * 0.6, a);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    const mesh = new THREE.Mesh(g, m);
    mesh.frustumCulled = false;
    mesh.renderOrder = 1;
    return { mesh, g, m, at, shirt, legs, opp: new THREE.Color(), your: new THREE.Color() };
  }, [strength]);
  useLayoutEffect(() => {
    const { opp, your, shirt, legs } = state;
    opp.set(teamColors?.opp.base ?? LOOK.figure.attack);
    your.set(teamColors?.your.base ?? LOOK.figure.defend);
    const goalie = new THREE.Color(teamColors?.your.base ?? gearColors(gear).jersey), pads = new THREE.Color(gearColors(gear).main);
    shirt.setXYZ(0, goalie.r, goalie.g, goalie.b); legs.setXYZ(0, pads.r, pads.g, pads.b);
    for (let i = 1; i < PLAYERS; i++) legs.setXYZ(i, 0.09, 0.1, 0.12);
    legs.needsUpdate = true;
  }, [state, teamColors, gear]);
  useEffect(() => () => { state.g.dispose(); state.m.dispose(); }, [state]);
  useFrame(() => {
    const v = session.view, { at, shirt, opp, your } = state;
    at.setXYZW(0, v[S_GOALIE]!, -v[S_GOALIE + 1]!, 1.9, 5);
    const fc = v[S_SHOOTER + 2]!, fs = v[S_SHOOTER + 3]!, hand = v[S_SHOOTER + 6]!, ps = v[S_SHOOTER + 7] === 3 ? -hand : hand;
    const carry = carryForward + skating[0]!.drawn.back;
    at.setXYZW(1, v[S_SHOOTER]! - fc * carry - fs * ps * carryLateral, -(v[S_SHOOTER + 1]! - fs * carry + fc * ps * carryLateral), session.otActive ? 0 : 1.35, 5.6);
    shirt.setXYZ(1, opp.r, opp.g, opp.b);
    for (let i = 0; i < MAX_SKATERS; i++) {
      const o = S_SKATERS + i * SKATER_FIELDS, role = v[o + 4], c = role === 4 ? your : opp;
      const back = skating[i + 1]!.drawn.back;
      at.setXYZW(i + 2, v[o]! - v[o + 2]! * back, -(v[o + 1]! - v[o + 3]! * back), role === 0 ? 0 : 1.35, 5.6);
      shirt.setXYZ(i + 2, c.r, c.g, c.b);
    }
    at.needsUpdate = true;
    shirt.needsUpdate = true;
  });
  return <primitive object={state.mesh} />;
}
