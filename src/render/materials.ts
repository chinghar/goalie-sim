import * as THREE from 'three';

/**
 * Procedural PBR noise, tangent-space normal maps, roughness maps, and Fresnel rim materials
 * for skaters, goalie gear, helmets, visors, and steel runners.
 * Safe in Node tests (guards `typeof document`).
 */

function hash2(ix: number, iy: number, seed: number): number {
  let n = (ix * 374761393 + iy * 668265263 + seed * 1442695041) | 0;
  n = (n ^ (n >>> 13)) * 1274126177;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
}

/** Tileable value noise on a `period × period` grid (0..1). */
function tileNoise(x: number, y: number, period: number, seed: number): number {
  const fx = ((x % period) + period) % period;
  const fy = ((y % period) + period) % period;
  const x0 = Math.floor(fx), y0 = Math.floor(fy);
  const x1 = (x0 + 1) % period, y1 = (y0 + 1) % period;
  const tx = fx - x0, ty = fy - y0;
  const ux = tx * tx * (3 - 2 * tx), uy = ty * ty * (3 - 2 * ty);
  const a = hash2(x0, y0, seed), b = hash2(x1, y0, seed);
  const c = hash2(x0, y1, seed), d = hash2(x1, y1, seed);
  return (a + (b - a) * ux) + ((c + (d - c) * ux) - (a + (b - a) * ux)) * uy;
}

/** 3-octave tileable procedural fBM noise (0..1). */
export function fbmTile(u: number, v: number, baseFreq: number, seed: number): number {
  let sum = 0, amp = 0.55, freq = baseFreq, norm = 0;
  for (let o = 0; o < 3; o++) {
    sum += tileNoise(u * freq, v * freq, freq, seed + o * 19) * amp;
    norm += amp;
    amp *= 0.5;
    freq *= 2;
  }
  return sum / norm;
}

/**
 * Generate a paired tangent-space `normalMap` and `roughnessMap` from a tileable procedural heightfield.
 */
function makePbrMaps(
  size: number,
  repeat: number,
  strength: number,
  rMin: number,
  rMax: number,
  sampleHeight: (u: number, v: number, x: number, y: number) => number,
): { normalMap?: THREE.CanvasTexture; roughnessMap?: THREE.CanvasTexture } {
  if (typeof document === 'undefined') return {};
  const h = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      h[y * size + x] = sampleHeight(x / size, v, x, y);
    }
  }

  const nc = document.createElement('canvas');
  nc.width = size; nc.height = size;
  const nctx = nc.getContext('2d');
  const rc = document.createElement('canvas');
  rc.width = size; rc.height = size;
  const rctx = rc.getContext('2d');
  if (!nctx || !rctx) return {};

  const nImg = nctx.createImageData(size, size);
  const rImg = rctx.createImageData(size, size);
  const nd = nImg.data;
  const rd = rImg.data;

  for (let y = 0; y < size; y++) {
    const ym = (y - 1 + size) % size;
    const yp = (y + 1) % size;
    for (let x = 0; x < size; x++) {
      const xm = (x - 1 + size) % size;
      const xp = (x + 1) % size;
      const dx = (h[y * size + xp]! - h[y * size + xm]!) * strength;
      const dy = (h[yp * size + x]! - h[ym * size + x]!) * strength;
      const invLen = 1 / Math.sqrt(dx * dx + dy * dy + 1);
      const nx = -dx * invLen;
      const ny = -dy * invLen;
      const nz = invLen;
      const p = (y * size + x) * 4;
      nd[p] = Math.round((nx * 0.5 + 0.5) * 255);
      nd[p + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      nd[p + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      nd[p + 3] = 255;

      // Higher weave ridges slightly smoother; recessed seams/pores rougher (micro-occlusion feel).
      const hv = h[y * size + x]!;
      const rv = Math.round((rMax - hv * (rMax - rMin)) * 255);
      rd[p] = rv; rd[p + 1] = rv; rd[p + 2] = rv; rd[p + 3] = 255;
    }
  }
  nctx.putImageData(nImg, 0, 0);
  rctx.putImageData(rImg, 0, 0);

  const normalMap = new THREE.CanvasTexture(nc);
  normalMap.wrapS = normalMap.wrapT = THREE.RepeatWrapping;
  normalMap.repeat.set(repeat, repeat);
  normalMap.anisotropy = 4;

  const roughnessMap = new THREE.CanvasTexture(rc);
  roughnessMap.wrapS = roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.repeat.set(repeat, repeat);
  roughnessMap.anisotropy = 4;

  return { normalMap, roughnessMap };
}

/** Smooth 3D value noise for shaders (0..1). */
export const NOISE_GLSL = `
  float hash3(vec3 p) { p = fract(p * vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yxz + 33.33); return fract((p.x + p.y) * p.z); }
  float noise3(vec3 p) {
    vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(mix(hash3(i), hash3(i + vec3(1, 0, 0)), f.x), mix(hash3(i + vec3(0, 1, 0)), hash3(i + vec3(1, 1, 0)), f.x), f.y),
      mix(mix(hash3(i + vec3(0, 0, 1)), hash3(i + vec3(1, 0, 1)), f.x), mix(hash3(i + vec3(0, 1, 1)), hash3(i + vec3(1, 1, 1)), f.x), f.y), f.z);
  }`;

const fabricMaps = makePbrMaps(96, 5, 2.2, 0.72, 0.90, (u, v, x, y) => {
  // Diagonal athletic jersey mesh knit + soft cloth micro-folds via procedural fBM noise.
  const knit = (((x + y) & 3) < 2 ? 0.58 : 0.42) + (((x - y) & 3) === 0 ? 0.12 : -0.06);
  const fold = fbmTile(u, v, 4, 11) * 0.35;
  return Math.max(0, Math.min(1, knit * 0.65 + fold));
});

// Pebbled synthetic goalie-pad leather grain. It tiles, so no line may show where the tiles meet.
const leatherMaps = makePbrMaps(96, 7, 2.2, 0.32, 0.58, (u, v) => fbmTile(u, v, 12, 37) * 0.75 + tileNoise(u * 24, v * 24, 24, 53) * 0.25);

/** Seams (`aSurf.zw`): a pressed groove with a row of stitches on each side. Thins out before it could flicker. */
const SEAM_GLSL = `
        float sd = abs(vSurf.z), sw = fwidth(vSurf.z) + 1e-5, near = 1.0 - smoothstep(0.004, 0.018, sw);
        float groove = (1.0 - smoothstep(0.0035, 0.0035 + sw * 1.3, sd)) * min(1.0, 0.007 / sw + 0.15) * step(sw, 0.05);
        float dash = abs(fract(vSurf.w * 24.0) - 0.5) * 2.0;
        float thread = (1.0 - smoothstep(0.0022, 0.0022 + sw, abs(sd - 0.015))) * smoothstep(0.28, 0.42, dash) * near * step(-50.0, vSurf.w);
        diffuseColor.rgb *= 1.0 - (vSurf.w < -50.0 ? 0.3 : 0.55) * groove;
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 0.45 + 0.06, 0.55 * thread);`;

/** Per-vertex occlusion, roughness and seams (`aSurf`, see gear.ts). `gear`: goalie leather, cloth and metal, with faint puck marks. */
function withSurface<T extends THREE.MeshStandardMaterial>(mat: T, gear: boolean): T {
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uCloth = { value: fabricMaps.normalMap ?? null };
    sh.vertexShader = `attribute vec4 aSurf; varying vec4 vSurf; varying vec3 vGearPos;\n${sh.vertexShader}`
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n vSurf = aSurf; vGearPos = position;');
    sh.fragmentShader = `varying vec4 vSurf; varying vec3 vGearPos; uniform sampler2D uCloth;\n${NOISE_GLSL}\n${sh.fragmentShader}`
      .replace('#include <color_fragment>', `#include <color_fragment>
        float metal = step(1.0, vSurf.y), rough = vSurf.y - metal, cloth = smoothstep(0.7, 0.8, rough);
        diffuseColor.rgb *= mix(vec3(0.24, 0.27, 0.34), vec3(1.0), vSurf.x);
        ${SEAM_GLSL}
        float scuff = 0.0;
        ${gear ? `// Pucks leave thin dark smears, a few to a panel.
        float leather = step(0.3, rough) * step(rough, 0.5) * (1.0 - metal);
        scuff = leather * smoothstep(0.74, 0.86, noise3(vGearPos * vec3(7.0, 46.0, 9.0) + 3.0)) * smoothstep(0.52, 0.72, noise3(vGearPos * 4.0 + 7.0));
        diffuseColor.rgb *= 1.0 - 0.42 * scuff - leather * 0.05 * noise3(vGearPos * 3.0);` : ''}`)
      // Weave shows on cloth only: skin, gloves and boots stay smooth.
      .replace('#include <normal_fragment_maps>', THREE.ShaderChunk.normal_fragment_maps
        .replace('mapN.xy *= normalScale;', gear
          ? 'mapN = mix(mapN, texture2D(uCloth, vNormalMapUv * 0.45).xyz * 2.0 - 1.0, cloth); mapN.xy *= normalScale * (1.0 + 0.5 * cloth) * (1.0 - metal);'
          : 'mapN.xy *= normalScale * cloth;'))
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = clamp(rough + 0.25 * scuff + 0.2 * groove, 0.05, 1.0);')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = metal;')
      .replace('#include <lights_physical_fragment>', `#include <lights_physical_fragment>
        #ifdef USE_CLEARCOAT
          material.clearcoat *= step(rough, 0.24) * (1.0 - metal); // lacquer on the painted shell only
        #endif`)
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
  normalMap: fabricMaps.normalMap,
  normalScale: new THREE.Vector2(0.16, 0.16),
}), false);
export const FABRIC_MAT = fabric();
/** The same fabric for numbers sewn on a jersey: drawn just in front of it. */
export const NUMBER_MAT = fabric();
NUMBER_MAT.polygonOffset = true;
NUMBER_MAT.polygonOffsetFactor = NUMBER_MAT.polygonOffsetUnits = -2;

/** Goalie gear: leather grain, jersey knit, bare steel, stitching and puck marks. */
const GRAIN = { vertexColors: true, normalMap: leatherMaps.normalMap, normalScale: new THREE.Vector2(0.1, 0.1) };
export const GOALIE_GEAR_MAT = withSurface(new THREE.MeshStandardMaterial(GRAIN), true);
/** The mask: the same, with lacquer over the painted shell. */
export const GOALIE_MASK_MAT = withSurface(new THREE.MeshPhysicalMaterial({ ...GRAIN, clearcoat: 0.9, clearcoatRoughness: 0.08 }), true);

/** Translucent ghosted goalie head/torso in Goalie POV. */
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
  color: '#b4dcff',
  roughness: 0.05,
  metalness: 0.15,
  clearcoat: 1.0,
  clearcoatRoughness: 0.05,
  ior: 1.52,
  reflectivity: 0.92,
  transparent: true,
  opacity: 0.18,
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
