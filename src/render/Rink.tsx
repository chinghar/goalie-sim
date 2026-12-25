import { useFrame } from '@react-three/fiber';
import { useMemo, useRef } from 'react';
import * as THREE from 'three';
import { NET, RINK } from '../sim/config';
import type { Quality } from '../ui/store';
import { FEEDBACK, prefersReducedMotion } from './feedbackConfig';
import { feedbackState } from './feedbackState';

const ICE = '#e6eff7';
const RED = '#c41e2e';
const BLUE = '#1a4999';
const CREASE = '#72b8e8';

export function roundedRect(hl: number, hw: number, r: number, segs: number): THREE.Vector2[] {
  const pts: THREE.Vector2[] = [];
  const corners: [number, number, number][] = [
    [hl - r, hw - r, 0], [-(hl - r), hw - r, Math.PI / 2], [-(hl - r), -(hw - r), Math.PI], [hl - r, -(hw - r), (3 * Math.PI) / 2],
  ];
  for (const [cx, cy, a0] of corners) {
    for (let i = 0; i <= segs; i++) {
      const a = a0 + (i / segs) * (Math.PI / 2);
      pts.push(new THREE.Vector2(cx + r * Math.cos(a), cy + r * Math.sin(a)));
    }
  }
  return pts;
}

/** Flat shape in sim (x, y) laid on the ice at height h. */
function flat(shape: THREE.Shape, h: number): THREE.BufferGeometry {
  const g = new THREE.ShapeGeometry(shape, 24);
  g.rotateX(-Math.PI / 2);
  g.translate(0, h, 0);
  return g;
}

function rect(x0: number, y0: number, x1: number, y1: number): THREE.Shape {
  const s = new THREE.Shape();
  s.moveTo(x0, y0); s.lineTo(x1, y0); s.lineTo(x1, y1); s.lineTo(x0, y1); s.closePath();
  return s;
}

function ring(cx: number, cy: number, r0: number, r1: number): THREE.Shape {
  const s = new THREE.Shape();
  s.absarc(cx, cy, r1, 0, Math.PI * 2, false);
  const hole = new THREE.Path();
  hole.absarc(cx, cy, r0, 0, Math.PI * 2, true);
  s.holes.push(hole);
  return s;
}

function disc(cx: number, cy: number, r: number): THREE.Shape {
  const s = new THREE.Shape();
  s.absarc(cx, cy, r, 0, Math.PI * 2, false);
  return s;
}

/** Half width of the rink at a given x, accounting for the rounded corners. */
function halfWidthAt(x: number): number {
  const { halfLength: hl, halfWidth: hw, cornerRadius: r } = RINK;
  const dx = Math.abs(x) - (hl - r);
  return dx <= 0 ? hw : hw - r + Math.sqrt(r * r - dx * dx);
}

function crease(side: 1 | -1, grow: number): THREE.Shape {
  const gx = side * RINK.goalLineX;
  const s = new THREE.Shape();
  const r = 6 + grow, w = 4 + grow;
  const a = Math.asin(w / r);
  s.moveTo(gx, -w);
  for (let i = 0; i <= 24; i++) {
    const t = -a + (2 * a * i) / 24;
    s.lineTo(gx - side * r * Math.cos(t), r * Math.sin(t));
  }
  s.lineTo(gx, w);
  s.closePath();
  return s;
}

/** `arena` leaves the boards, glass and ice surface to the broadcast stage. */
export function Rink({ quality, arena = false }: { quality: Quality; arena?: boolean }) {
  const geo = useMemo(() => {
    const segs = quality === 'low' ? 8 : quality === 'medium' ? 16 : 28;
    const { halfLength: hl, halfWidth: hw, cornerRadius: cr } = RINK;
    const inner = roundedRect(hl, hw, cr, segs);
    const outer = roundedRect(hl + 0.6, hw + 0.6, cr + 0.6, segs);
    const iceShape = new THREE.Shape(inner);

    const wallShape = (o: THREE.Vector2[]) => {
      const s = new THREE.Shape(o);
      s.holes.push(new THREE.Path(inner.slice().reverse()));
      return s;
    };
    const boards = new THREE.ExtrudeGeometry(wallShape(outer), { depth: RINK.boardHeight, bevelEnabled: false, curveSegments: segs });
    boards.rotateX(-Math.PI / 2);
    const glass = new THREE.ExtrudeGeometry(wallShape(roundedRect(hl + 0.2, hw + 0.2, cr + 0.2, segs)), { depth: RINK.glassHeight - RINK.boardHeight, bevelEnabled: false });
    glass.rotateX(-Math.PI / 2);
    glass.translate(0, RINK.boardHeight, 0);

    const red: THREE.Shape[] = [rect(-0.5, -hw, 0.5, hw)];
    const blue: THREE.Shape[] = [];
    for (const s of [-1, 1] as const) {
      const gx = s * RINK.goalLineX;
      const gw = halfWidthAt(gx);
      red.push(rect(gx - RINK.goalLineHalfWidth, -gw, gx + RINK.goalLineHalfWidth, gw));
      blue.push(rect(s * RINK.blueLineX - 0.5, -hw, s * RINK.blueLineX + 0.5, hw));
      for (const y of [-22, 22]) {
        red.push(ring(s * 69, y, 14.83, 15), disc(s * 69, y, 1), disc(s * 20, y, 1));
        // Faceoff circle exterior hashmarks (2 pairs per circle)
        for (const hx of [-2.8, 2.8]) {
          red.push(rect(s * 69 + hx - 0.09, y + 15, s * 69 + hx + 0.09, y + 17));
          red.push(rect(s * 69 + hx - 0.09, y - 17, s * 69 + hx + 0.09, y - 15));
        }
      }
      // NHL goalie trapezoid lines behind the goal line (from y = ±11 at goal line to y = ±14 at end boards)
      for (const ty of [-1, 1] as const) {
        const trap = new THREE.Shape();
        trap.moveTo(gx, ty * 11 - 0.09);
        trap.lineTo(s * hl, ty * 14 - 0.09);
        trap.lineTo(s * hl, ty * 14 + 0.09);
        trap.lineTo(gx, ty * 11 + 0.09);
        trap.closePath();
        red.push(trap);
      }
    }
    blue.push(ring(0, 0, 14.83, 15), ring(0, 0, 10.6, 11.4), disc(0, 0, 0.5));
    const creaseRed = [crease(1, 0.17), crease(-1, 0.17)];
    const creaseFill = [crease(1, 0), crease(-1, 0)];
    return {
      ice: flat(iceShape, 0),
      red: red.map((s) => flat(s, 0.006)),
      blue: blue.map((s) => flat(s, 0.006)),
      creaseRed: creaseRed.map((s) => flat(s, 0.004)),
      creaseFill: creaseFill.map((s) => flat(s, 0.008)),
      boards, glass,
    };
  }, [quality]);

  const lineMat = (color: string, opacity = 0.86) => (
    <meshStandardMaterial color={color} roughness={0.18} metalness={0.02} transparent opacity={opacity} polygonOffset polygonOffsetFactor={-1} />
  );
  return (
    <group>
      {!arena && (
        <mesh geometry={geo.ice} receiveShadow>
          <meshStandardMaterial color={ICE} roughness={0.14} metalness={0} />
        </mesh>
      )}
      {geo.red.map((g, i) => <mesh key={`r${i}`} geometry={g}>{lineMat(RED, 0.88)}</mesh>)}
      {geo.blue.map((g, i) => <mesh key={`b${i}`} geometry={g}>{lineMat(BLUE, 0.86)}</mesh>)}
      {geo.creaseRed.map((g, i) => <mesh key={`cr${i}`} geometry={g}>{lineMat(RED, 0.92)}</mesh>)}
      {geo.creaseFill.map((g, i) => (
        <mesh key={`cf${i}`} geometry={g}>
          <meshStandardMaterial color={CREASE} roughness={0.14} metalness={0.02} polygonOffset polygonOffsetFactor={-1} />
        </mesh>
      ))}
      {!arena && (
        <mesh geometry={geo.boards}>
          <meshStandardMaterial color="#f4f6f8" roughness={0.6} />
        </mesh>
      )}
      {quality !== 'low' && !arena && (
        <mesh geometry={geo.glass}>
          <meshStandardMaterial color="#cfe6f5" transparent opacity={0.1} roughness={0.05} depthWrite={false} side={THREE.DoubleSide} />
        </mesh>
      )}
      {/* Dark arena floor. */}
      <mesh rotation-x={-Math.PI / 2} position-y={-0.05}>
        <planeGeometry args={[600, 400]} />
        <meshStandardMaterial color="#10151c" />
      </mesh>
      <Net side={1} />
      <Net side={-1} />
    </group>
  );
}

/** Goal frame and mesh. The playable net is at x = +89. */
function Net({ side }: { side: 1 | -1 }) {
  const mesh = useMemo(() => {
    const { halfWidth: hw, height: h, depth: d, shelfDepth: sd } = NET;
    // Sim-local (dx behind the goal line, y, z) -> three, mirrored for the far net in the parent group.
    const v = (dx: number, y: number, z: number) => [dx, z, -y];
    const quads: number[][] = [
      [...v(0, -hw, h), ...v(sd, -hw, h), ...v(sd, hw, h), ...v(0, hw, h)], // top shelf
      [...v(sd, -hw, h), ...v(d, -hw * 0.95, 0), ...v(d, hw * 0.95, 0), ...v(sd, hw, h)], // back
      [...v(0, -hw, 0), ...v(d, -hw * 0.95, 0), ...v(sd, -hw, h), ...v(0, -hw, h)], // left side
      [...v(0, hw, 0), ...v(d, hw * 0.95, 0), ...v(sd, hw, h), ...v(0, hw, h)], // right side
    ];
    const pos: number[] = [];
    const lines: number[] = [];
    const lerp = (a: number[], b: number[], t: number) => [0, 1, 2].map((k) => a[k] + (b[k] - a[k]) * t);
    for (const q of quads) {
      const p = (i: number) => q.slice(i * 3, i * 3 + 3);
      pos.push(...p(0), ...p(1), ...p(2), ...p(0), ...p(2), ...p(3));
      const n = 10;
      for (let i = 0; i <= n; i++) {
        const t = i / n;
        lines.push(...lerp(p(0), p(3), t), ...lerp(p(1), p(2), t), ...lerp(p(0), p(1), t), ...lerp(p(3), p(2), t));
      }
    }
    const fill = new THREE.BufferGeometry();
    fill.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    fill.computeVertexNormals();
    const grid = new THREE.BufferGeometry();
    grid.setAttribute('position', new THREE.Float32BufferAttribute(lines, 3));
    return { fill, grid };
  }, []);
  const { halfWidth: hw, height: h, depth: d, shelfDepth: sd, postRadius: pr } = NET;
  const meshGroupRef = useRef<THREE.Group>(null);
  const lampRef = useRef<THREE.MeshStandardMaterial>(null);
  const lampLightRef = useRef<THREE.PointLight>(null);

  useFrame(() => {
    const isGoal = feedbackState.kind === 'goal' && (feedbackState.hitX === 0 ? side === 1 : feedbackState.hitX * side > 0);
    const elapsed = isGoal ? performance.now() - feedbackState.t0 : -1;
    // Net mesh ripple on goal impact (works for both nets in 3-on-3 OT and main net in standard modes).
    const mg = meshGroupRef.current;
    if (mg) {
      if (isGoal && !prefersReducedMotion() && elapsed >= 0 && elapsed < FEEDBACK.netRipple.durationMs) {
        const u = elapsed / FEEDBACK.netRipple.durationMs;
        const env = (1 - u) * (1 - u);
        const wave = Math.sin(u * FEEDBACK.netRipple.frequency) * FEEDBACK.netRipple.amplitudeFt * env;
        mg.position.x = Math.max(0, wave * 0.45);
        mg.scale.set(1 + wave * 0.08, 1, 1 + Math.abs(wave) * 0.04);
      } else if (mg.position.x !== 0 || mg.scale.x !== 1) {
        mg.position.x = 0;
        mg.scale.set(1, 1, 1);
      }
    }
    // Red goal light pulse (< 380ms) behind the net.
    const lm = lampRef.current;
    const pl = lampLightRef.current;
    if (lm && pl) {
      if (isGoal && elapsed >= 0 && elapsed < FEEDBACK.goalLight.durationMs) {
        const u = elapsed / FEEDBACK.goalLight.durationMs;
        const pulse = Math.sin(u * Math.PI) * (prefersReducedMotion() ? 0.55 : 1);
        lm.emissiveIntensity = 0.25 + pulse * 3.2;
        pl.intensity = pulse * FEEDBACK.goalLight.intensity;
      } else if (pl.intensity !== 0) {
        lm.emissiveIntensity = 0.15;
        pl.intensity = 0;
      }
    }
  });

  return (
    <group position={[side * RINK.goalLineX, 0, 0]} rotation-y={side === 1 ? 0 : Math.PI}>
      {[-1, 1].map((s) => (
        <mesh key={s} position={[0, (h + pr) / 2, -s * (hw + pr)]} castShadow>
          <cylinderGeometry args={[pr, pr, h + pr, 12]} />
          <meshStandardMaterial color="#cc1f2c" roughness={0.24} metalness={0.35} />
        </mesh>
      ))}
      <mesh position={[0, h + pr, 0]} rotation-x={Math.PI / 2} castShadow>
        <cylinderGeometry args={[pr, pr, 2 * (hw + 2 * pr), 12]} />
        <meshStandardMaterial color="#cc1f2c" roughness={0.24} metalness={0.35} />
      </mesh>
      {/* Top shelf connected frame & bottom base frame for real 3D net depth. */}
      <mesh position={[sd, h + pr * 0.65, 0]} rotation-x={Math.PI / 2}>
        <cylinderGeometry args={[pr * 0.6, pr * 0.6, 2 * hw, 10]} />
        <meshStandardMaterial color="#b31b27" roughness={0.32} metalness={0.3} />
      </mesh>
      {[-1, 1].map((s) => (
        <mesh key={`top${s}`} position={[sd * 0.5, h + pr * 0.65, -s * hw]} rotation-z={Math.PI / 2}>
          <cylinderGeometry args={[pr * 0.6, pr * 0.6, sd, 10]} />
          <meshStandardMaterial color="#b31b27" roughness={0.32} metalness={0.3} />
        </mesh>
      ))}
      <mesh position={[d, pr * 0.7, 0]} rotation-x={Math.PI / 2}>
        <cylinderGeometry args={[pr * 0.7, pr * 0.7, 2 * hw * 0.95, 10]} />
        <meshStandardMaterial color="#b31b27" roughness={0.32} metalness={0.3} />
      </mesh>
      {[-1, 1].map((s) => (
        <mesh key={`base${s}`} position={[d * 0.5, pr * 0.7, -s * hw * 0.975]} rotation-z={Math.PI / 2}>
          <cylinderGeometry args={[pr * 0.65, pr * 0.65, d, 10]} />
          <meshStandardMaterial color="#b31b27" roughness={0.32} metalness={0.3} />
        </mesh>
      ))}
      {/* White nylon bottom skirt padding around the back of the net. */}
      <mesh position={[d - 0.04, 0.22, 0]}>
        <boxGeometry args={[0.14, 0.44, 2 * hw * 0.94]} />
        <meshStandardMaterial color="#dce4ec" roughness={0.65} />
      </mesh>
      {/* Subtle dark ground shadow inside the net floor. */}
      <mesh rotation-x={-Math.PI / 2} position={[d * 0.5, 0.011, 0]}>
        <planeGeometry args={[d, 2 * hw * 0.96]} />
        <meshBasicMaterial color="#091320" transparent opacity={0.14} depthWrite={false} />
      </mesh>
      <group ref={meshGroupRef}>
        <mesh geometry={mesh.fill}>
          <meshStandardMaterial color="#e6eef7" transparent opacity={0.08} side={THREE.DoubleSide} depthWrite={false} />
        </mesh>
        <lineSegments geometry={mesh.grid}>
          <lineBasicMaterial color="#d8e4f0" transparent opacity={0.48} />
        </lineSegments>
      </group>
      {/* Red goal light mounted behind the playable net. */}
      {side === 1 && (
        <group position={[d + 1.6, h + 0.55, 0]}>
          <mesh>
            <cylinderGeometry args={[0.24, 0.28, 0.22, 12]} />
            <meshStandardMaterial color="#141922" roughness={0.5} metalness={0.4} />
          </mesh>
          <mesh position={[0, 0.26, 0]}>
            <cylinderGeometry args={[0.2, 0.22, 0.34, 12]} />
            <meshStandardMaterial ref={lampRef} color="#6b0f18" emissive="#ff2a38" emissiveIntensity={0.15} roughness={0.2} />
          </mesh>
          <pointLight ref={lampLightRef} position={[0, 0.35, 0]} color="#ff2a38" intensity={0} distance={22} decay={2} />
        </group>
      )}
    </group>
  );
}
