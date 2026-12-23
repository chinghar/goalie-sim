import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { Reflector } from 'three/examples/jsm/objects/Reflector.js';
import { RINK } from '../../sim/config';
import { LOOK } from '../look';
import { roundedRect } from '../Rink';
import { wearStrokes } from './iceWear';

/** Wear texture over white ice. Medium: low roughness, so the environment shows soft reflections. High adds a planar Reflector below. */
export function Ice({ quality, wearScale = 1 }: { quality: 'medium' | 'high'; wearScale?: number }) {
  const L = LOOK.ice;
  const parts = useMemo(() => {
    const { halfLength: hl, halfWidth: hw, cornerRadius: cr } = RINK;
    const geometry = new THREE.ShapeGeometry(new THREE.Shape(roundedRect(hl, hw, cr, 16)));
    const pos = geometry.attributes.position;
    const uv = geometry.attributes.uv;
    for (let i = 0; i < pos.count; i++) uv.setXY(i, (pos.getX(i) + hl) / (2 * hl), (pos.getY(i) + hw) / (2 * hw));

    const k = L.wearPxPerFt;
    const canvas = document.createElement('canvas');
    canvas.width = 2 * hl * k;
    canvas.height = 2 * hw * k;
    const c = canvas.getContext('2d')!;
    // Subtle overhead arena spotlight falloff: crisp white in the attacking zone & center, gently cooler at the perimeter.
    const grad = c.createRadialGradient(
      canvas.width * 0.68, canvas.height * 0.5, canvas.height * 0.15,
      canvas.width * 0.55, canvas.height * 0.5, canvas.width * 0.62,
    );
    grad.addColorStop(0, '#ffffff');
    grad.addColorStop(0.65, '#f2f7fc');
    grad.addColorStop(1, '#dde8f2');
    c.fillStyle = grad;
    c.fillRect(0, 0, canvas.width, canvas.height);
    c.strokeStyle = L.wearColor;
    c.lineCap = 'round';
    c.lineWidth = 1;
    for (const s of wearStrokes(wearScale)) {
      c.globalAlpha = L.wearAlpha * s.alpha;
      const dx = Math.cos(s.angle) * s.len * 0.5 * k, dy = -Math.sin(s.angle) * s.len * 0.5 * k;
      const px = (s.x + hl) * k, py = (hw - s.y) * k;
      c.beginPath();
      c.moveTo(px - dx, py - dy);
      c.lineTo(px + dx, py + dy);
      c.stroke();
    }
    const map = new THREE.CanvasTexture(canvas);
    map.colorSpace = THREE.SRGBColorSpace;
    map.anisotropy = 4;
    const material = new THREE.MeshStandardMaterial({
      map, color: '#eef4f8', roughness: L.roughness, metalness: 0,
      transparent: quality === 'high', opacity: quality === 'high' ? L.reflectorOpacity : 1,
    });
    const reflector = quality === 'high'
      ? new Reflector(geometry, { textureWidth: L.reflectorSize, textureHeight: L.reflectorSize, color: 0x9aa7b4 })
      : null;
    return { geometry, map, material, reflector };
  }, [quality, L, wearScale]);

  useEffect(() => () => {
    parts.geometry.dispose();
    parts.map.dispose();
    parts.material.dispose();
    parts.reflector?.dispose();
  }, [parts]);

  return (
    <>
      <mesh geometry={parts.geometry} material={parts.material} rotation-x={-Math.PI / 2} receiveShadow renderOrder={1} />
      {parts.reflector && <primitive object={parts.reflector} rotation-x={-Math.PI / 2} position-y={-0.01} />}
    </>
  );
}
