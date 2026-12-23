import * as THREE from 'three';

/**
 * Procedural PBR micro-textures & surface-specific materials for skaters and goalies.
 * Safe in Node tests (guards `typeof document`).
 */
function makeRepeatCanvas(size: number, draw: (ctx: CanvasRenderingContext2D, s: number) => void, repeat: number): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = size; c.height = size;
  const ctx = c.getContext('2d');
  if (!ctx) return null;
  draw(ctx, size);
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeat, repeat);
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

const fabricBump = makeRepeatCanvas(64, (ctx, s) => {
  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, s, s);
  // Subtle diagonal hockey-jersey mesh knit weave + micro-folds
  for (let y = 0; y < s; y += 4) {
    for (let x = 0; x < s; x += 4) {
      const bright = ((x + y) & 4) === 0;
      ctx.fillStyle = bright ? '#9c9c9c' : '#646464';
      ctx.fillRect(x, y, 2, 2);
      ctx.fillStyle = bright ? '#707070' : '#909090';
      ctx.fillRect(x + 2, y + 2, 2, 2);
    }
  }
}, 4);

const leatherBump = makeRepeatCanvas(64, (ctx, s) => {
  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, s, s);
  // Synthetic goalie-pad pebbled leather grain + subtle seam lines
  for (let y = 0; y < s; y += 3) {
    for (let x = 0; x < s; x += 3) {
      const h = (((x * 37 + y * 17) ^ (x * 13)) & 31) - 16;
      const v = Math.max(40, Math.min(220, 128 + h * 2));
      ctx.fillStyle = `rgb(${v},${v},${v})`;
      ctx.fillRect(x, y, 2, 2);
    }
  }
  ctx.strokeStyle = '#484848';
  ctx.lineWidth = 1;
  ctx.strokeRect(1, 1, s - 2, s - 2);
}, 3);

/** Matte woven hockey fabric (jerseys, socks, breezers). */
export const FABRIC_MAT = new THREE.MeshStandardMaterial({
  vertexColors: true,
  roughness: 0.78,
  metalness: 0.02,
  bumpMap: fabricBump ?? undefined,
  bumpScale: 0.022,
});

/** Pebbled synthetic leather & protective padding (goalie pads, blocker, glove, mask). */
export const GOALIE_GEAR_MAT = new THREE.MeshStandardMaterial({
  vertexColors: true,
  roughness: 0.42,
  metalness: 0.08,
  bumpMap: leatherBump ?? undefined,
  bumpScale: 0.028,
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
  roughness: 0.16,
  metalness: 0.12,
  clearcoat: 0.85,
  clearcoatRoughness: 0.14,
});

/** Clear/tinted reflective polycarbonate half-shield visor. */
export const VISOR_GLASS_MAT = new THREE.MeshPhysicalMaterial({
  color: '#b4dcff',
  roughness: 0.06,
  metalness: 0.15,
  clearcoat: 1.0,
  clearcoatRoughness: 0.06,
  transparent: true,
  opacity: 0.42,
  depthWrite: false,
});

/** Polished stainless-steel skate blade runner. */
export const STEEL_RUNNER_MAT = new THREE.MeshStandardMaterial({
  color: '#dce5f0',
  roughness: 0.16,
  metalness: 0.88,
});
