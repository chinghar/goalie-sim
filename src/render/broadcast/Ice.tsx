import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { Reflector } from 'three/examples/jsm/objects/Reflector.js';
import { RINK } from '../../sim/config';
import { MAX_SKATERS, S_SHOOTER, S_SKATERS, SKATER_FIELDS } from '../../sim/snapshot';
import { session } from '../../ui/session';
import { LOOK } from '../look';
import { roundedRect } from '../Rink';
import { wearStrokes } from './iceWear';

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
    const grad = c.createRadialGradient(w * 0.68, h * 0.5, h * 0.14, w * 0.55, h * 0.5, w * 0.62);
    grad.addColorStop(0, '#ffffff');
    grad.addColorStop(0.62, '#f2f7fc');
    grad.addColorStop(1, '#dae6f2');
    c.fillStyle = grad;
    c.fillRect(0, 0, w, h);

    // 2) Varying roughness + bump canvas: glossy zamboni lanes (0.08) vs. scuffed crease/slot/circles (0.28)
    const rCanvas = document.createElement('canvas');
    rCanvas.width = w >> 1;
    rCanvas.height = h >> 1;
    const rc = rCanvas.getContext('2d')!;
    rc.fillStyle = '#181818';
    rc.fillRect(0, 0, rCanvas.width, rCanvas.height);
    // Subtle longitudinal Zamboni resurfacing passes for realistic specular ice sheen variation
    for (let lane = 0; lane < 8; lane++) {
      rc.fillStyle = lane % 2 === 0 ? 'rgba(255,255,255,0.035)' : 'rgba(0,0,0,0.025)';
      const ly = (lane / 8) * rCanvas.height;
      rc.fillRect(0, ly, rCanvas.width, rCanvas.height / 8);
    }

    c.strokeStyle = L.wearColor;
    c.lineCap = 'round';
    c.lineWidth = 1;
    rc.strokeStyle = '#787878';
    rc.lineCap = 'round';
    rc.lineWidth = 1.6;

    for (const s of wearStrokes(wearScale)) {
      c.globalAlpha = L.wearAlpha * s.alpha;
      const dx = Math.cos(s.angle) * s.len * 0.5 * k, dy = -Math.sin(s.angle) * s.len * 0.5 * k;
      const px = (s.x + hl) * k, py = (hw - s.y) * k;
      c.beginPath();
      c.moveTo(px - dx, py - dy);
      c.lineTo(px + dx, py + dy);
      c.stroke();

      rc.globalAlpha = 0.25 * s.alpha;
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

    const material = new THREE.MeshPhysicalMaterial({
      map,
      roughnessMap: roughMap,
      bumpMap: roughMap,
      bumpScale: 0.018,
      color: '#ecf3f9',
      roughness: 0.95, // modulated by roughMap (0.09 fresh .. 0.30 scuffed)
      metalness: 0.04,
      clearcoat: 0.72,
      clearcoatRoughness: 0.09,
      transparent: quality === 'high',
      opacity: quality === 'high' ? L.reflectorOpacity : 1,
    });
    const reflector = quality === 'high'
      ? new Reflector(geometry, { textureWidth: L.reflectorSize, textureHeight: L.reflectorSize, color: 0x9aa7b4 })
      : null;

    // Track last skater positions for dynamic skate-blade carve accumulation (zero allocations).
    const prevPos = new Float32Array((MAX_SKATERS + 1) * 2);
    prevPos.fill(1e9);
    return { geometry, map, roughMap, material, reflector, ctx: c, k, hl, hw, prevPos, frame: 0 };
  }, [quality, L, wearScale]);

  useEffect(() => () => {
    parts.geometry.dispose();
    parts.map.dispose();
    parts.roughMap.dispose();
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
