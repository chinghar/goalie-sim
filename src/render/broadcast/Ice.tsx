import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { Reflector } from 'three/examples/jsm/objects/Reflector.js';
import { RINK } from '../../sim/config';
import { MAX_SKATERS, S_SHOOTER, S_SKATERS, SKATER_FIELDS } from '../../sim/snapshot';
import { session } from '../../ui/session';
import { LOOK } from '../look';
import { fbmTile } from '../materials';
import { roundedRect } from '../Rink';
import { wearStrokes } from './iceWear';

/** Build a tileable tangent-space micro-crystalline ice normal map for grazing-angle overhead light shimmer. */
function makeIceNormalMap(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const S = 128;
  const h = new Float32Array(S * S);
  for (let y = 0; y < S; y++) {
    const v = y / S;
    for (let x = 0; x < S; x++) {
      const u = x / S;
      // Fine crystalline frost fBM + subtle longitudinal Zamboni resurfacing shimmer streaks.
      const crystal = fbmTile(u, v, 8, 71) * 0.72;
      const lane = fbmTile(u * 0.5, v * 2.0, 6, 97) * 0.28;
      h[y * S + x] = crystal + lane;
    }
  }
  const c = document.createElement('canvas');
  c.width = S; c.height = S;
  const ctx = c.getContext('2d');
  if (!ctx) return null;
  const img = ctx.createImageData(S, S);
  const d = img.data;
  const str = 1.65;
  for (let y = 0; y < S; y++) {
    const ym = (y - 1 + S) % S, yp = (y + 1) % S;
    for (let x = 0; x < S; x++) {
      const xm = (x - 1 + S) % S, xp = (x + 1) % S;
      const dx = (h[y * S + xp]! - h[y * S + xm]!) * str;
      const dy = (h[yp * S + x]! - h[ym * S + x]!) * str;
      const inv = 1 / Math.sqrt(dx * dx + dy * dy + 1);
      const p = (y * S + x) * 4;
      d[p] = Math.round((-dx * inv * 0.5 + 0.5) * 255);
      d[p + 1] = Math.round((-dy * inv * 0.5 + 0.5) * 255);
      d[p + 2] = Math.round((inv * 0.5 + 0.5) * 255);
      d[p + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(14, 6);
  tex.anisotropy = 4;
  return tex;
}

/**
 * Glossy NHL ice surface with varying roughness map (fresh outer ice vs. scuffed crease/slot),
 * dynamic skate-blade marks that accumulate as players skate, and High-quality planar Reflector.
 */
export function Ice({ quality, wearScale = 1 }: { quality: 'medium' | 'high'; wearScale?: number }) {
  const L = LOOK.ice;
  const parts = useMemo(() => {
    const { halfLength: hl, halfWidth: hw, cornerRadius: cr } = RINK;
    const geometry = new THREE.ShapeGeometry(new THREE.Shape(roundedRect(hl, hw, cr, 16)));
    const pos = geometry.attributes.position;
    const uv = geometry.attributes.uv;
    for (let i = 0; i < pos.count; i++) uv.setXY(i, (pos.getX(i) + hl) / (2 * hl), (pos.getY(i) + hw) / (2 * hw));

    const k = L.wearPxPerFt;
    const w = 2 * hl * k, h = 2 * hw * k;

    // 1) Diffuse wear canvas (with overhead arena spotlight falloff + initial blade scuffs)
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const c = canvas.getContext('2d')!;
    const grad = c.createRadialGradient(w * 0.68, h * 0.5, h * 0.16, w * 0.55, h * 0.5, w * 0.64);
    grad.addColorStop(0, '#f8fbff');
    grad.addColorStop(0.62, '#eef4fa');
    grad.addColorStop(1, '#dce7f2');
    c.fillStyle = grad;
    c.fillRect(0, 0, w, h);

    // 2) Varying roughness + bump canvas: glossy zamboni lanes (0.10) vs. subtly scuffed crease/slot (0.24)
    const rCanvas = document.createElement('canvas');
    rCanvas.width = w >> 1;
    rCanvas.height = h >> 1;
    const rc = rCanvas.getContext('2d')!;
    rc.fillStyle = '#1d1d1d';
    rc.fillRect(0, 0, rCanvas.width, rCanvas.height);
    // Subtle longitudinal Zamboni resurfacing passes for realistic grazing-angle specular sheen
    for (let lane = 0; lane < 8; lane++) {
      rc.fillStyle = lane % 2 === 0 ? 'rgba(255,255,255,0.028)' : 'rgba(0,0,0,0.02)';
      const ly = (lane / 8) * rCanvas.height;
      rc.fillRect(0, ly, rCanvas.width, rCanvas.height / 8);
    }

    c.strokeStyle = L.wearColor;
    c.lineCap = 'round';
    c.lineWidth = 0.85;
    rc.strokeStyle = '#606060';
    rc.lineCap = 'round';
    rc.lineWidth = 1.25;

    for (const s of wearStrokes(wearScale)) {
      c.globalAlpha = L.wearAlpha * s.alpha;
      const dx = Math.cos(s.angle) * s.len * 0.5 * k, dy = -Math.sin(s.angle) * s.len * 0.5 * k;
      const px = (s.x + hl) * k, py = (hw - s.y) * k;
      c.beginPath();
      c.moveTo(px - dx, py - dy);
      c.lineTo(px + dx, py + dy);
      c.stroke();

      rc.globalAlpha = 0.16 * s.alpha;
      rc.beginPath();
      rc.moveTo((px - dx) * 0.5, (py - dy) * 0.5);
      rc.lineTo((px + dx) * 0.5, (py + dy) * 0.5);
      rc.stroke();
    }
    c.globalAlpha = 1;

    const map = new THREE.CanvasTexture(canvas);
    map.colorSpace = THREE.SRGBColorSpace;
    map.anisotropy = 4;

    const roughMap = new THREE.CanvasTexture(rCanvas);
    roughMap.anisotropy = 4;
    const iceNormal = makeIceNormalMap();

    const material = new THREE.MeshPhysicalMaterial({
      map,
      roughnessMap: roughMap,
      normalMap: iceNormal ?? undefined,
      normalScale: new THREE.Vector2(0.18, 0.18),
      clearcoatNormalMap: iceNormal ?? undefined,
      clearcoatNormalScale: new THREE.Vector2(0.12, 0.12),
      color: '#eaf2f9',
      roughness: 0.90,
      metalness: 0.03,
      ior: 1.31, // physical index of refraction of frozen water ice
      clearcoat: 0.88,
      clearcoatRoughness: 0.08,
      sheen: 0.22,
      sheenRoughness: 0.35,
      sheenColor: new THREE.Color('#b8e0ff'), // cool frozen-ice subsurface depth sheen
      transparent: quality === 'high',
      opacity: quality === 'high' ? L.reflectorOpacity : 1,
    });
    const reflector = quality === 'high'
      ? new Reflector(geometry, { textureWidth: L.reflectorSize, textureHeight: L.reflectorSize, color: 0x9aa7b4 })
      : null;

    // Track last skater positions for dynamic skate-blade carve accumulation (zero allocations).
    const prevPos = new Float32Array((MAX_SKATERS + 1) * 2);
    prevPos.fill(1e9);
    return { geometry, map, roughMap, iceNormal, material, reflector, ctx: c, k, hl, hw, prevPos, frame: 0 };
  }, [quality, L, wearScale]);

  useEffect(() => () => {
    parts.geometry.dispose();
    parts.map.dispose();
    parts.roughMap.dispose();
    parts.iceNormal?.dispose();
    parts.material.dispose();
    parts.reflector?.dispose();
  }, [parts]);

  // Accumulate subtle live skate marks onto the ice canvas as players skate (throttled to ~12 Hz).
  useFrame(() => {
    if (session.mode === 'idle' || session.paused) return;
    if ((++parts.frame & 3) !== 0) return;
    const v = session.view;
    const { ctx, k, hl, hw, prevPos } = parts;
    let dirty = false;
    ctx.strokeStyle = '#9aa8b8';
    ctx.lineWidth = 1.1;
    ctx.globalAlpha = 0.14;

    for (let i = 0; i <= MAX_SKATERS; i++) {
      let sx: number, sy: number;
      if (i === 0) {
        sx = v[S_SHOOTER]; sy = v[S_SHOOTER + 1];
      } else {
        const o = S_SKATERS + (i - 1) * SKATER_FIELDS;
        if (v[o + 4] === 0) { prevPos[i * 2] = 1e9; continue; }
        sx = v[o]; sy = v[o + 1];
      }
      const ox = prevPos[i * 2], oy = prevPos[i * 2 + 1];
      prevPos[i * 2] = sx; prevPos[i * 2 + 1] = sy;
      if (ox > 1e8) continue;
      const dist = Math.hypot(sx - ox, sy - oy);
      if (dist > 0.35 && dist < 4.5) {
        ctx.beginPath();
        ctx.moveTo((ox + hl) * k, (hw - oy) * k);
        ctx.lineTo((sx + hl) * k, (hw - sy) * k);
        ctx.stroke();
        dirty = true;
      }
    }
    if (dirty) parts.map.needsUpdate = true;
  });

  return (
    <>
      <mesh geometry={parts.geometry} material={parts.material} rotation-x={-Math.PI / 2} receiveShadow renderOrder={1} />
      {parts.reflector && <primitive object={parts.reflector} rotation-x={-Math.PI / 2} position-y={-0.01} />}
    </>
  );
}
