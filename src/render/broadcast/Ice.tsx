import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { Reflector } from 'three/examples/jsm/objects/Reflector.js';
import { RINK } from '../../sim/config';
import { MAX_SKATERS, S_GOALIE, S_SHOOTER, S_SKATERS, SKATER_FIELDS } from '../../sim/snapshot';
import { session } from '../../ui/session';
import { LOOK } from '../look';
import { fbmTile } from '../materials';
import { roundedRect } from '../Rink';
import { skateSprayBuffer, SPRAY_FIELDS, SPRAY_SLOTS } from '../skateController';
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
      color: '#bfcbd6',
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

    // Track last skater + goalie positions for dynamic twin-blade carve & snow-scrape accumulation (zero allocations).
    const prevPos = new Float32Array((MAX_SKATERS + 2) * 2);
    prevPos.fill(1e9);
    return { geometry, map, roughMap, iceNormal, material, reflector, ctx: c, rCtx: rc, k, hl, hw, prevPos, frame: 0 };
  }, [quality, L, wearScale]);

  useEffect(() => () => {
    parts.geometry.dispose();
    parts.map.dispose();
    parts.roughMap.dispose();
    parts.iceNormal?.dispose();
    parts.material.dispose();
    parts.reflector?.dispose();
  }, [parts]);

  // Accumulate twin-blade skate grooves, goalie crease wear, and hard-stop snow scrapes onto BOTH diffuse & roughness maps (~12 Hz).
  useFrame(() => {
    if (session.mode === 'idle' || session.paused) return;
    if ((++parts.frame & 3) !== 0) return;
    const v = session.view;
    const { ctx, rCtx, k, hl, hw, prevPos } = parts;
    let dirty = false;
    let roughDirty = false;

    const totalSlots = MAX_SKATERS + 2; // 0 = shooter, 1..MAX_SKATERS = other skaters, MAX_SKATERS+1 = goalie
    for (let i = 0; i < totalSlots; i++) {
      let sx: number, sy: number;
      let stopIntensity = 0;
      if (i === 0) {
        if (session.otActive) { prevPos[0] = 1e9; continue; }
        sx = v[S_SHOOTER]; sy = v[S_SHOOTER + 1];
        stopIntensity = skateSprayBuffer[2] ?? 0;
      } else if (i <= MAX_SKATERS) {
        const o = S_SKATERS + (i - 1) * SKATER_FIELDS;
        if (v[o + 4] === 0) { prevPos[i * 2] = 1e9; continue; }
        sx = v[o]; sy = v[o + 1];
        if (i < SPRAY_SLOTS) stopIntensity = skateSprayBuffer[i * SPRAY_FIELDS + 2] ?? 0;
      } else {
        sx = v[S_GOALIE]; sy = v[S_GOALIE + 1];
      }
      const ox = prevPos[i * 2], oy = prevPos[i * 2 + 1];
      prevPos[i * 2] = sx; prevPos[i * 2 + 1] = sy;
      if (ox > 1e8) continue;
      const dx = sx - ox, dy = sy - oy;
      const dist = Math.hypot(dx, dy);
      if (dist > 0.25 && dist < 4.5) {
        // Perpendicular unit vector for twin parallel skate blades (~0.24 ft stance separation).
        const px = (-dy / dist) * 0.24, py = (dx / dist) * 0.24;
        const x0 = (ox + hl) * k, y0 = (hw - oy) * k;
        const x1 = (sx + hl) * k, y1 = (hw - sy) * k;
        const offX = px * k, offY = -py * k;

        // Diffuse twin blade scratches
        ctx.strokeStyle = '#9aa8b8';
        ctx.lineWidth = i === totalSlots - 1 ? 1.35 : 0.95;
        ctx.globalAlpha = i === totalSlots - 1 ? 0.16 : 0.13;
        ctx.beginPath();
        ctx.moveTo(x0 - offX, y0 - offY); ctx.lineTo(x1 - offX, y1 - offY);
        ctx.moveTo(x0 + offX, y0 + offY); ctx.lineTo(x1 + offX, y1 + offY);
        ctx.stroke();

        // Roughen carved ice on roughMap so overhead spotlights catch fresh scratches
        rCtx.strokeStyle = '#7c7c7c';
        rCtx.lineWidth = 1.35;
        rCtx.globalAlpha = 0.14;
        rCtx.beginPath();
        rCtx.moveTo(x0 * 0.5, y0 * 0.5);
        rCtx.lineTo(x1 * 0.5, y1 * 0.5);
        rCtx.stroke();

        // Localized powdery snow-scrape patch during hard hockey stops or aggressive cuts
        if (stopIntensity > 0.48) {
          ctx.fillStyle = '#f8fcff';
          ctx.globalAlpha = Math.min(0.24, (stopIntensity - 0.4) * 0.35);
          ctx.beginPath();
          ctx.arc(x1, y1, (0.55 + stopIntensity * 0.55) * k, 0, Math.PI * 2);
          ctx.fill();

          rCtx.fillStyle = '#a8a8a8';
          rCtx.globalAlpha = 0.22;
          rCtx.beginPath();
          rCtx.arc(x1 * 0.5, y1 * 0.5, (0.55 + stopIntensity * 0.55) * k * 0.5, 0, Math.PI * 2);
          rCtx.fill();
        }
        dirty = true;
        roughDirty = true;
      }
    }
    if (dirty) parts.map.needsUpdate = true;
    if (roughDirty) parts.roughMap.needsUpdate = true;
  });

  return (
    <>
      <mesh geometry={parts.geometry} material={parts.material} rotation-x={-Math.PI / 2} receiveShadow renderOrder={1} />
      {parts.reflector && <primitive object={parts.reflector} rotation-x={-Math.PI / 2} position-y={-0.01} />}
    </>
  );
}
