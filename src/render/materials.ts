import * as THREE from 'three';
import { LOOK } from './look';
import { cells, perlin, surfaceMap } from './noise';

/**
 * Procedural PBR noise, tangent-space normal maps, roughness maps, and Fresnel rim materials
 * for skaters, goalie gear, helmets, visors, and steel runners.
 * Safe in Node tests (guards `typeof document`).
 */

/** A repeating surface map (see surfaceMap), painted the first time a material that uses it is compiled, so Low never pays for it. */
function lazyMap(size: number, feet: number, bump: number, sample: (u: number, v: number) => [height: number, mask: number]) {
  const map = new THREE.DataTexture(new Uint8Array(size * size * 4), size, size);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.repeat.setScalar(1 / feet);
  map.magFilter = THREE.LinearFilter;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.generateMipmaps = true;
  map.anisotropy = 4;
  let ready = false;
  const paint = () => {
    if (ready) return;
    ready = true;
    const height = new Float32Array(size * size), mask = new Float32Array(size * size);
    for (let y = 0, i = 0; y < size; y++) for (let x = 0; x < size; x++, i++) [height[i], mask[i]] = sample(x / size, y / size) as [number, number];
    surfaceMap(size, bump, height, mask, map.image.data as Uint8Array<ArrayBuffer>);
    map.needsUpdate = true;
  };
  return { map, paint };
}

/** Smooth 3D value noise for shaders (0..1). */
export const NOISE_GLSL = `
  float hash3(vec3 p) { p = fract(p * vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yxz + 33.33); return fract((p.x + p.y) * p.z); }
  float noise3(vec3 p) {
    vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(mix(hash3(i), hash3(i + vec3(1, 0, 0)), f.x), mix(hash3(i + vec3(0, 1, 0)), hash3(i + vec3(1, 1, 0)), f.x), f.y),
      mix(mix(hash3(i + vec3(0, 0, 1)), hash3(i + vec3(1, 0, 1)), f.x), mix(hash3(i + vec3(0, 1, 1)), hash3(i + vec3(1, 1, 1)), f.x), f.y), f.z);
  }`;

const T = LOOK.surface;
const K = LOOK.skin;
const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
/** Jersey cloth with soft pulled creases. Mask: where the cloth is worn thin. */
const cloth = lazyMap(T.size, T.clothFt, T.clothBump, (u, v) => {
  const bx = perlin(u * 2, v * 2, 2, 5) * 0.5, by = perlin(u * 2, v * 2, 2, 8) * 0.5;
  // Soft rolls, wide and shallow, with one side steeper than the other as pulled cloth has.
  const roll = perlin(u * 3 + bx, v * 5 + by, 15, 11), pull = perlin(u * 8 + bx, v * 5 - by, 40, 23);
  return [clamp01(0.86 + 0.34 * Math.min(0, roll + 0.1) + 0.16 * Math.min(0, pull)), clamp01(0.5 + 0.7 * perlin(u * 4, v * 4, 4, 31))];
});
/** Pad leather: fine pebbling, and creases where it has been bent. Mask: thin smears left by pucks. */
const leather = lazyMap(T.size, T.leatherFt, T.leatherBump, (u, v) => {
  const wx = perlin(u * 6, v * 6, 6, 3) * 0.55, wy = perlin(u * 6, v * 6, 6, 9) * 0.55;
  const worn = clamp01(0.35 + 1.1 * perlin(u * 3, v * 3, 3, 17)), crack = clamp01(1 - cells(u * 6 + wx, v * 6 + wy, 6, 41) / 0.13);
  const grain = Math.min(1, cells(u * 40, v * 40, 40, 53) * 2.2);
  const smear = clamp01((perlin(u * 3 + wy * 0.3, v * 26, 78, 67) - 0.34) * 5) * clamp01(perlin(u * 4, v * 4, 4, 71) * 4);
  return [clamp01(0.82 + 0.12 * grain - 0.55 * worn * crack * crack), smear];
});

/** Seams (`aSurf.zw`): a pressed groove with a row of stitches on each side. Thins out before it could flicker. */
const SEAM_GLSL = `
        float sd = abs(vSurf.z), sw = fwidth(vSurf.z) + 1e-5, near = 1.0 - smoothstep(0.004, 0.018, sw);
        float groove = (1.0 - smoothstep(0.0035, 0.0035 + sw * 1.3, sd)) * min(1.0, 0.007 / sw + 0.15) * step(sw, 0.05);
        float dash = abs(fract(vSurf.w * 24.0) - 0.5) * 2.0;
        float thread = (1.0 - smoothstep(0.0022, 0.0022 + sw, abs(sd - 0.015))) * smoothstep(0.28, 0.42, dash) * near * step(-50.0, vSurf.w);
        diffuseColor.rgb *= 1.0 - (vSurf.w < -50.0 ? 0.3 : 0.55) * groove;
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 0.45 + 0.06, 0.55 * thread);`;

/** Skin: light that went in comes out redder, past the edge of the shade. Eyes: a wet glint of the lamps overhead. Reads `skin`, `eye` and `vSurf.x` (shade). */
export const SKIN_LIGHT = `#include <lights_fragment_end>
        #if NUM_DIR_LIGHTS > 0
        if (skin + eye > 0.5) {
          vec3 lamp = directionalLights[0].direction, see = normalize(vViewPosition);
          float facing = dot(normal, lamp), past = smoothstep(-0.6, 0.25, facing) - 0.8 * smoothstep(0.1, 0.8, facing);
          reflectedLight.directDiffuse += skin * vSurf.x * past * ${K.through.toFixed(2)} * RECIPROCAL_PI * diffuseColor.rgb * directionalLights[0].color * vec3(${K.tint.map((v) => v.toFixed(2)).join(', ')});
          vec3 up = normalize((viewMatrix * vec4(0.0, 0.55, 0.0, 0.0)).xyz + see * 0.9);
          reflectedLight.directSpecular += eye * ${K.glint.toFixed(2)} * smoothstep(0.93, 0.985, dot(normal, up));
        }
        #endif`;

/**
 * Per-vertex occlusion, roughness and seams (`aSurf`, see gear.ts), over a cloth or leather surface map: the same height
 * gives the bumps, the shine and the shading of every crease. `gear`: goalie leather, cloth and metal, with faint puck marks.
 */
function withSurface<T extends THREE.MeshStandardMaterial>(mat: T, gear: boolean): T {
  mat.onBeforeCompile = (sh) => {
    cloth.paint();
    if (gear) leather.paint();
    sh.uniforms.uCloth = { value: cloth.map };
    sh.vertexShader = `attribute vec4 aSurf; varying vec4 vSurf;\n${sh.vertexShader}`.replace('#include <begin_vertex>', '#include <begin_vertex>\n vSurf = aSurf;');
    sh.fragmentShader = `varying vec4 vSurf; uniform sampler2D uCloth;\n${sh.fragmentShader}`
      .replace('#include <color_fragment>', `#include <color_fragment>
        float kind = floor(vSurf.y), metal = step(0.5, kind) * step(kind, 1.5), skin = step(1.5, kind) * step(kind, 2.5), eye = step(2.5, kind), rough = vSurf.y - kind, cloth = smoothstep(0.7, 0.8, rough);
        diffuseColor.rgb *= mix(vec3(0.24, 0.27, 0.34), vec3(1.0), vSurf.x);
        ${SEAM_GLSL}
        // One height map for the surface: flat (blue 0.86) on paint, skin and metal.
        vec4 weave = texture2D(uCloth, vNormalMapUv${gear ? ` * ${(T.leatherFt / T.clothFt).toFixed(4)}` : ''}), surf = mix(vec4(0.5, 0.5, 0.86, 0.0), weave, cloth);
        float scuff = 0.0;
        ${gear ? `float hide = step(0.37, rough) * step(rough, 0.6) * step(kind, 0.5);
        // A second, larger look at the same map picks which panels are worn, so nothing repeats.
        vec4 grain = texture2D(normalMap, vNormalMapUv);
        float patchy = smoothstep(0.25, 0.75, texture2D(uCloth, vNormalMapUv * 0.17 + 0.3).a);
        surf = mix(surf, vec4(mix(vec2(0.5), grain.rg, 0.35 + 0.65 * patchy), mix(0.88, grain.b, 0.3 + 0.7 * patchy), grain.a), hide);
        scuff = hide * grain.a * patchy;` : ''}
        float dip = clamp((0.86 - surf.b) * 1.6, 0.0, 1.0), worn = cloth * (1.0 - metal);
        diffuseColor.rgb *= (1.0 - ${T.dip.toFixed(2)} * dip) * (1.0 - ${T.scuff.toFixed(2)} * scuff);
        diffuseColor.rgb *= 1.0 - ${T.wear.toFixed(2)} * worn * (1.0 - weave.a);`)
      .replace('#include <normal_fragment_maps>', THREE.ShaderChunk.normal_fragment_maps
        .replace('vec3 mapN = texture2D( normalMap, vNormalMapUv ).xyz * 2.0 - 1.0;', 'vec3 mapN = vec3(surf.rg * 2.0 - 1.0, 0.0); mapN.z = sqrt(max(0.0, 1.0 - dot(mapN.xy, mapN.xy)));')
        .replace('mapN.xy *= normalScale;', 'mapN.xy *= normalScale * (1.0 - metal);'))
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = clamp(rough + 0.25 * scuff + 0.2 * groove + 0.3 * dip, 0.05, 1.0);')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = metal;')
      .replace('#include <lights_physical_fragment>', `#include <lights_physical_fragment>
        #ifdef USE_CLEARCOAT
          material.clearcoat *= step(rough, 0.24) * (1.0 - metal); // lacquer on the painted shell only
        #endif`)
      .replace('#include <lights_fragment_end>', SKIN_LIGHT)
      // Cloth catches light at its edges, where the nap shows.
      .replace('#include <opaque_fragment>', `${gear ? 'outgoingLight += diffuseColor.rgb * cloth * 0.22 * pow(1.0 - clamp(dot(normalize(vViewPosition), normal), 0.0, 1.0), 3.0);' : ''}
        #include <opaque_fragment>`);
  };
  mat.customProgramCacheKey = () => `surface${gear}`;
  return mat;
}

/** Woven hockey fabric with a soft edge sheen; also gloves, boots and skin through per-vertex roughness. */
const fabric = () => withSurface(new THREE.MeshPhysicalMaterial({
  vertexColors: true,
  metalness: 0.0,
  sheen: 0.25,
  sheenRoughness: 0.6,
  sheenColor: new THREE.Color('#c8e2ff'),
  normalMap: cloth.map,
}), false);
export const FABRIC_MAT = fabric();
/** The same fabric for numbers sewn on a jersey: drawn just in front of it. */
export const NUMBER_MAT = fabric();
NUMBER_MAT.polygonOffset = true;
NUMBER_MAT.polygonOffsetFactor = NUMBER_MAT.polygonOffsetUnits = -2;

/** Goalie gear: leather grain, jersey knit, bare steel, stitching and puck marks. */
const GRAIN = { vertexColors: true, normalMap: leather.map };
export const GOALIE_GEAR_MAT = withSurface(new THREE.MeshStandardMaterial(GRAIN), true);
/** The mask: the same, with lacquer over the painted shell. */
export const GOALIE_MASK_MAT = withSurface(new THREE.MeshPhysicalMaterial({ ...GRAIN, clearcoat: 0.9, clearcoatRoughness: 0.08 }), true);

/** Translucent ghosted goalie head/torso in the Behind goalie view. */
export const GOALIE_GHOST_MAT = new THREE.MeshStandardMaterial({
  vertexColors: true,
  roughness: 0.5,
  transparent: true,
  opacity: 0.22,
  depthWrite: false,
});

/** Glossy polycarbonate pro hockey helmet shell. */
export const HELMET_SHELL_MAT = new THREE.MeshPhysicalMaterial({
  vertexColors: true,
  roughness: 0.28,
  metalness: 0.0,
  clearcoat: 0.7,
  clearcoatRoughness: 0.16,
  ior: 1.58,
});

/** Clear/tinted reflective polycarbonate half-shield visor with realistic Fresnel sheen. */
export const VISOR_GLASS_MAT = new THREE.MeshPhysicalMaterial({
  color: '#8ea3b6',
  roughness: 0.05,
  metalness: 0.15,
  clearcoat: 1.0,
  clearcoatRoughness: 0.05,
  ior: 1.52,
  reflectivity: 0.92,
  transparent: true,
  opacity: 0.2,
  depthWrite: false,
});

/** Polished stainless-steel skate blade runner. */
export const STEEL_RUNNER_MAT = new THREE.MeshStandardMaterial({
  color: '#e2ebf5',
  roughness: 0.14,
  metalness: 0.92,
});

/** Low graphics: one plain lit material for players and gear, with the baked creases and a soft cool edge. No maps. */
const plain = () => {
  const m = new THREE.MeshLambertMaterial({ vertexColors: true });
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = `attribute vec4 aSurf; varying float vCrease;\n${sh.vertexShader}`.replace('#include <begin_vertex>', '#include <begin_vertex>\n vCrease = aSurf.x;');
    sh.fragmentShader = `varying float vCrease;\n${sh.fragmentShader}`
      .replace('#include <color_fragment>', '#include <color_fragment>\n diffuseColor.rgb *= mix(vec3(0.3, 0.34, 0.42), vec3(1.0), vCrease);')
      .replace('#include <opaque_fragment>', 'outgoingLight += vec3(0.05, 0.065, 0.085) * pow(1.0 - clamp(dot(normalize(vViewPosition), normal), 0.0, 1.0), 2.5);\n #include <opaque_fragment>');
  };
  m.customProgramCacheKey = () => 'plain';
  return m;
};
export const LOW_MAT = plain();
export const LOW_NUMBER_MAT = plain();
LOW_NUMBER_MAT.polygonOffset = true;
LOW_NUMBER_MAT.polygonOffsetFactor = LOW_NUMBER_MAT.polygonOffsetUnits = -2;
export const LOW_VISOR_MAT = new THREE.MeshBasicMaterial({ color: '#cfe4f5', transparent: true, opacity: 0.16, depthWrite: false });
