import * as THREE from 'three';
import { LOOK } from '../look';
import { snowTexture } from './snow';

// Every particle on the ice, in one draw call. An effect is a row of settings (LOOK.effects): the page writes each particle
// once, when it is born, and the graphics card works out its whole path, size and fade from its age.

type Range = readonly [number, number];
/** How one burst looks: how many, seconds alive, size (ft), sideways and upward speed (ft/s), fan (radians either side), air drag and gravity. */
export type Burst = { kind: 'flake' | 'cloud' | 'spark'; count: number; life: Range; size: Range; speed: Range; up: Range; fan: number; drag: number; gravity: number };

const KIND = { flake: 0, cloud: 1, spark: 2 } as const;
const POOL = LOOK.effects.pool;
/** Red light from the goal lamp, 0 to 1: shared by the snow and the glass. */
export const goalGlow = { value: 0 };

const VERTEX = `
  attribute vec4 aFrom, aGo, aLook; uniform float uTime, uHeight; uniform vec3 uPuck;
  varying vec2 vUv2; varying float vKind, vAlpha, vHigh, vTone; varying vec3 vView, vPuck, vWorld;
  #include <fog_pars_vertex>
  void main() {
    float t = uTime - aFrom.w, life = aGo.w, u = t / life, kind = mod(aLook.w, 4.0), gravity = floor(aLook.w / 4.0) * 0.25, drag = aLook.y;
    if (t < 0.0 || u >= 1.0) { gl_Position = vec4(0.0, 0.0, 2.0, 1.0); return; }
    float slow = exp(-drag * t);
    vec3 at = aFrom.xyz + aGo.xyz * (1.0 - slow) / drag, go = aGo.xyz * slow;
    at.y -= 0.5 * gravity * t * t; go.y -= gravity * t;
    at.y = max(at.y, 0.03); // flakes lie where they land
    vec4 mv = viewMatrix * vec4(at, 1.0);
    float size = aLook.x * (kind == 1.0 ? 0.6 + 1.1 * sqrt(u) : 1.0);
    // Never thinner than a pixel and a half: smaller ones get fainter, not flickery.
    float least = -mv.z * 3.0 / (projectionMatrix[1][1] * uHeight), drawn = max(size, least);
    vec2 corner = position.xy * drawn;
    if (kind == 2.0) { // sparks stretch along their flight
      vec2 way = (viewMatrix * vec4(go, 0.0)).xy; float fast = length(way) + 1e-4; way /= fast;
      corner = way * position.x * (drawn + fast * 0.028) + vec2(-way.y, way.x) * position.y * drawn;
    }
    mv.xy += corner;
    vAlpha = min(1.0, size / least) * (kind == 1.0 ? smoothstep(0.0, 0.12, u) * (1.0 - u) * (1.0 - u) : 1.0 - u * u);
    vTone = aLook.z; vKind = kind; vUv2 = uv; vView = mv.xyz; vPuck = (viewMatrix * vec4(uPuck, 1.0)).xyz; vWorld = at;
    vHigh = (vec4(mv.xyz - viewMatrix[3].xyz, 0.0) * viewMatrix).y; // height above the ice
    vec4 mvPosition = mv;
    gl_Position = projectionMatrix * mv;
    #include <fog_vertex>
  }`;
const FRAGMENT = `
  uniform sampler2D uPuff; uniform vec3 uSnow, uShade, uSpark; uniform float uGlow;
  varying vec2 vUv2; varying float vKind, vAlpha, vHigh, vTone; varying vec3 vView, vPuck, vWorld;
  #include <fog_pars_fragment>
  void main() {
    vec2 c = vUv2 * 2.0 - 1.0;
    float disc = 1.0 - smoothstep(0.35, 1.0, length(c)), a = vAlpha;
    if (vKind == 1.0) a *= texture2D(uPuff, vUv2).a * ${LOOK.effects.cloudAlpha.toFixed(2)} * smoothstep(-0.02, 0.3, vHigh); // melts into the ice
    else a *= disc;
    // The puck always shows through whatever is in front of it.
    if (vView.z > vPuck.z - 0.3 && vPuck.z < -0.1) a *= smoothstep(0.2, 0.9, length(vView.xy / vView.z - vPuck.xy / vPuck.z) * -vPuck.z);
    if (a < 0.004) discard;
    vec3 lamp = vWorld - vec3(98.8, 11.0, 0.0);
    // Lit from above, blue in its own shade: that is what shows against white ice. Each flake turns a different face to the light.
    vec3 snow = mix(uShade, uSnow, vKind == 1.0 ? smoothstep(0.25, 0.95, vUv2.y + 0.25 * vTone) : vTone);
    vec3 color = vKind == 2.0 ? uSpark : snow + vec3(1.0, 0.07, 0.1) * uGlow * 60.0 / (30.0 + dot(lamp, lamp));
    gl_FragColor = vec4(color, a);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    #include <fog_fragment>
    gl_FragColor = vec4(gl_FragColor.rgb * a, vKind == 2.0 ? 0.0 : a); // snow covers, sparks add light
  }`;

export type Particles = ReturnType<typeof createParticles>;
/** The particle pool. `burst` starts an effect at a point, thrown towards (dx, dz) and scattered over a box of the given half sizes. */
export function createParticles() {
  const plane = new THREE.PlaneGeometry(1, 1), geo = new THREE.InstancedBufferGeometry();
  geo.index = plane.index;
  geo.setAttribute('position', plane.attributes.position!);
  geo.setAttribute('uv', plane.attributes.uv!);
  const attribute = (name: string) => { const a = new THREE.InstancedBufferAttribute(new Float32Array(POOL * 4), 4).setUsage(THREE.DynamicDrawUsage); geo.setAttribute(name, a); return a; };
  const from = attribute('aFrom'), go = attribute('aGo'), look = attribute('aLook');
  from.array.fill(-1e3);
  geo.instanceCount = POOL;
  const puff = snowTexture();
  const uniforms = {
    ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog),
    uTime: { value: 0 }, uHeight: { value: 720 }, uPuck: { value: new THREE.Vector3(0, -100, 0) }, uPuff: { value: puff }, uGlow: goalGlow,
    uSnow: { value: new THREE.Color(LOOK.effects.snow).multiplyScalar(LOOK.effects.snowGlow) }, uShade: { value: new THREE.Color(LOOK.effects.shade) }, uSpark: { value: new THREE.Color(LOOK.effects.spark).multiplyScalar(LOOK.effects.sparkGlow) },
  };
  const mat = new THREE.ShaderMaterial({
    vertexShader: VERTEX, fragmentShader: FRAGMENT, uniforms, transparent: true, depthWrite: false, fog: true,
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  let head = 0, seed = 1, until = 0;
  const rnd = (r: Range) => { seed = Math.imul(seed, 1103515245) + 12345; return r[0] + (r[1] - r[0]) * (((seed >>> 8) & 0xffff) / 65536); };
  const both: Range = [-1, 1], unit: Range = [0, 1];
  return {
    mesh, uniforms,
    burst(b: Burst, count: number, x: number, y: number, z: number, dx: number, dz: number, strength = 1, wx = 0.08, wy = 0.03, wz = 0.08): void {
      const now = uniforms.uTime.value;
      for (let k = 0; k < count; k++) {
        const i = head * 4, a = b.fan * rnd(both), c = Math.cos(a), s = Math.sin(a), v = rnd(b.speed) * strength, life = rnd(b.life);
        head = (head + 1) % POOL;
        from.array[i] = x + wx * rnd(both); from.array[i + 1] = Math.max(0.03, y + wy * rnd(both)); from.array[i + 2] = z + wz * rnd(both); from.array[i + 3] = now;
        go.array[i] = (dx * c - dz * s) * v; go.array[i + 1] = rnd(b.up) * strength; go.array[i + 2] = (dx * s + dz * c) * v; go.array[i + 3] = life;
        look.array[i] = rnd(b.size); look.array[i + 1] = b.drag; look.array[i + 2] = rnd(unit); look.array[i + 3] = KIND[b.kind] + 4 * Math.round(b.gravity * 4); // both packed in one number
        until = Math.max(until, now + life);
      }
      from.needsUpdate = go.needsUpdate = look.needsUpdate = true;
    },
    /** Moves the clock on; the mesh is skipped while nothing is in the air. */
    step(dt: number): void { uniforms.uTime.value += dt; mesh.visible = uniforms.uTime.value < until; },
    dispose(): void { geo.dispose(); plane.dispose(); mat.dispose(); puff?.dispose(); },
  };
}
