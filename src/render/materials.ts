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

const leatherMaps = makePbrMaps(96, 4, 2.8, 0.32, 0.58, (u, v, x, y) => {
  // Pebbled synthetic goalie-pad leather grain + recessed stitched panel border.
  const pebble = fbmTile(u, v, 12, 37) * 0.75 + tileNoise(u * 24, v * 24, 24, 53) * 0.25;
  const seam = (x <= 1 || y <= 1 || x >= 94 || y >= 94) ? 0.15 : 1.0;
  return Math.max(0, Math.min(1, pebble * seam));
});

/** Per-vertex occlusion and roughness (`aSurf`, see gear.ts). `scuffs`: faint puck marks on smooth leather. */
function withSurface<T extends THREE.MeshStandardMaterial>(mat: T, scuffs: boolean): T {
  mat.onBeforeCompile = (sh) => {
    sh.vertexShader = `attribute vec2 aSurf; varying vec2 vSurf; varying vec3 vGearPos;\n${sh.vertexShader}`
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n vSurf = aSurf; vGearPos = position;');
    sh.fragmentShader = `varying vec2 vSurf; varying vec3 vGearPos;\n${NOISE_GLSL}\n${sh.fragmentShader}`
      .replace('#include <color_fragment>', `#include <color_fragment>
        diffuseColor.rgb *= mix(vec3(0.24, 0.27, 0.34), vec3(1.0), vSurf.x);
        float scuff = 0.0;
        ${scuffs ? `float leather = step(0.3, vSurf.y) * step(vSurf.y, 0.5);
        scuff = leather * smoothstep(0.66, 0.8, noise3(vGearPos * vec3(9.0, 34.0, 9.0))) * smoothstep(0.45, 0.7, noise3(vGearPos * 5.0 + 7.0));
        diffuseColor.rgb *= 1.0 - 0.30 * scuff - leather * 0.07 * noise3(vGearPos * 3.0);` : ''}`)
      // Weave shows on cloth only: skin, gloves and boots stay smooth.
      .replace('#include <normal_fragment_maps>', THREE.ShaderChunk.normal_fragment_maps.replace('mapN.xy *= normalScale;', `mapN.xy *= normalScale${scuffs ? '' : ' * smoothstep(0.7, 0.8, vSurf.y)'};`))
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = clamp(vSurf.y + 0.25 * scuff, 0.05, 1.0);');
  };
  mat.customProgramCacheKey = () => `surface${scuffs}`;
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

/** Goalie gear: leather grain and puck marks. */
export const GOALIE_GEAR_MAT = withSurface(new THREE.MeshStandardMaterial({
  vertexColors: true,
  metalness: 0.02,
  normalMap: leatherMaps.normalMap,
  normalScale: new THREE.Vector2(0.14, 0.14),
}), true);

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
