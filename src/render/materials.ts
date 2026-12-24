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

/** Matte woven hockey fabric with tangent-space normal/roughness maps and cool broadcast Fresnel rim sheen. */
export const FABRIC_MAT = new THREE.MeshPhysicalMaterial({
  vertexColors: true,
  roughness: 1.0, // modulated by roughnessMap (0.72..0.90)
  metalness: 0.02,
  sheen: 0.42,
  sheenRoughness: 0.58,
  sheenColor: new THREE.Color('#c8e2ff'),
  normalMap: fabricMaps.normalMap,
  normalScale: new THREE.Vector2(0.45, 0.45),
  roughnessMap: fabricMaps.roughnessMap,
});

/** Pebbled synthetic leather & protective padding (goalie pads, blocker, glove, mask) with normal/roughness & subtle sheen. */
export const GOALIE_GEAR_MAT = new THREE.MeshPhysicalMaterial({
  vertexColors: true,
  roughness: 1.0, // modulated by roughnessMap (0.32..0.58)
  metalness: 0.06,
  clearcoat: 0.24,
  clearcoatRoughness: 0.46,
  sheen: 0.18,
  sheenRoughness: 0.65,
  sheenColor: new THREE.Color('#d6eaff'),
  normalMap: leatherMaps.normalMap,
  normalScale: new THREE.Vector2(0.55, 0.55),
  roughnessMap: leatherMaps.roughnessMap,
});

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
  color: '#14181f',
  roughness: 0.15,
  metalness: 0.12,
  clearcoat: 0.9,
  clearcoatRoughness: 0.12,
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
  opacity: 0.42,
  depthWrite: false,
});

/** Polished stainless-steel skate blade runner. */
export const STEEL_RUNNER_MAT = new THREE.MeshStandardMaterial({
  color: '#e2ebf5',
  roughness: 0.14,
  metalness: 0.92,
});
