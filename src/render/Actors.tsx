import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { DEFAULT_CONFIG, DT, HEAD, PART_COUNT, TORSO, PART_NAMES, PUCK, RINK, type PartName } from '../sim/config';
import { MAX_SKATERS, S_GOALIE, S_PARTS, S_PUCK, S_PUCK_TILT, S_SHOOTER, S_SKATERS, SKATER_FIELDS } from '../sim/snapshot';
import { session } from '../ui/session';
import { useStore } from '../ui/store';
import { toThree } from './coords';
import { prefersReducedMotion, PUCK_VISUAL } from './feedbackConfig';
import { armGeometry, torsoGeometry } from './figure';
import { gearShapes } from './gear';
import { gearColors, LOOK, lowColors } from './look';
import { applyPose, makeRig, type Rig } from './rig';
import { jumped, motionFrom, newMotion, newPose, newSkateSmooth, skatePose, smoothMotion, type Motion, type SkateSmooth } from './skate';
import { newStride, stepStride } from './stride';

const unitBox = new THREE.BoxGeometry(1, 1, 1);
const PAD = new THREE.MeshStandardMaterial({ color: '#f3f5f8', roughness: 0.55 });
const TRIM = new THREE.MeshStandardMaterial({ color: '#c9d3df', roughness: 0.6 });
const JERSEY = new THREE.MeshStandardMaterial({ color: '#2b3f5c', roughness: 0.8 });
const MASK = new THREE.MeshStandardMaterial({ color: '#dfe3e8', roughness: 0.4, metalness: 0.2 });
const STICK = new THREE.MeshStandardMaterial({ color: '#2a2d33', roughness: 0.6 });
const NAVY = new THREE.MeshStandardMaterial({ color: '#2f4d78', roughness: 0.7 });
/** Trim drawn inside each part's unit box (local X forward, Y up, Z to the goalie's right). */
const TRIM_BOXES: Partial<Record<PartName, [number, number, number, number, number, number][]>> = {
  glove: [[-0.52, 0.1, 0, 0.04, 0.6, 0.8], [0, -0.42, 0, 1.06, 0.18, 1.06]],
  blocker: [[-0.52, 0, 0, 0.04, 0.75, 0.55], [0, -0.45, 0, 1.06, 0.12, 1.06]],
  padL: [[0.51, 0.15, 0, 0.02, 0.06, 1.0], [0.51, -0.25, 0, 0.02, 0.06, 1.0], [0, 0.505, 0, 0.45, 0.02, 0.9]],
  padR: [[0.51, 0.15, 0, 0.02, 0.06, 1.0], [0.51, -0.25, 0, 0.02, 0.06, 1.0], [0, 0.505, 0, 0.45, 0.02, 0.9]],
  head: [[0.51, 0, 0, 0.02, 0.5, 0.8]],
};
/** Shaped gear carries its own vertex colors (Medium and High). */
const GEAR_MAT = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55 });
const GEAR_GHOST = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, transparent: true, opacity: 0.24, depthWrite: false });
const JERSEY_GHOST = new THREE.MeshStandardMaterial({ color: '#2b3f5c', roughness: 0.8, transparent: true, opacity: 0.24, depthWrite: false });
const MASK_GHOST = new THREE.MeshStandardMaterial({ color: '#dfe3e8', roughness: 0.4, metalness: 0.2, transparent: true, opacity: 0.24, depthWrite: false });
const PART_MAT: Record<PartName, THREE.Material> = {
  padL: PAD, padR: PAD, torso: JERSEY, head: MASK, glove: TRIM, blocker: PAD, blade: STICK, paddle: STICK,
};

/** Goalie parts as boxes, sized and placed from the sim snapshot. */
export function Goalie() {
  const shaped = useStore((s) => s.settings.quality) !== 'low';
  const gear = useStore((s) => s.settings.gear);
  const colors = useMemo(() => gearColors(gear), [gear]);
  // Medium and High: shapes rebuilt in the design's colours (the old design's are disposed). Low: recoloured boxes.
  const shapes = useMemo(() => gearShapes(colors), [colors]); // useFrame below always runs the latest closure
  useEffect(() => {
    const c = lowColors(gear);
    PAD.color.set(c.main); TRIM.color.set(c.trim); NAVY.color.set(c.accent);
    MASK.color.set(c.mask); JERSEY.color.set(c.jersey);
    MASK_GHOST.color.set(c.mask); JERSEY_GHOST.color.set(c.jersey);
  }, [gear]);
  const refs = useRef<(THREE.Mesh | null)[]>(Array.from({ length: PART_COUNT }, () => null));
  useFrame(() => {
    const v = session.view;
    const yaw = Math.PI + v[S_GOALIE + 2];
    const st = useStore.getState();
    const shapedNow = st.settings.quality !== 'low';
    const creaseLive = !st.replayActive && st.settings.liveCamera === 'crease';
    const firstPerson = (!st.replayActive && !creaseLive) || (st.replayActive && st.camera === 'goalie');
    for (let i = 0; i < PART_COUNT; i++) {
      const m = refs.current[i];
      if (!m) continue;
      const o = S_PARTS + i * 6;
      toThree(v[o], v[o + 1], v[o + 2], m.position);
      m.rotation.y = yaw;
      m.scale.set(2 * v[o + 3], 2 * v[o + 5], 2 * v[o + 4]);
      // Pads swap to the lying variant when the lateral half extent exceeds the vertical (butterfly).
      if (shapedNow && i < 2) m.geometry = v[o + 4] > v[o + 5] ? shapes.lyingPad : shapes.parts.padL;
      // First person hides head & torso; Goalie POV ghosts them so they never block low shots or the five-hole.
      if (i === HEAD || i === TORSO) {
        m.visible = !firstPerson;
        m.material = creaseLive
          ? (shapedNow ? GEAR_GHOST : i === HEAD ? MASK_GHOST : JERSEY_GHOST)
          : (shapedNow ? GEAR_MAT : PART_MAT[PART_NAMES[i]!]);
        m.castShadow = !creaseLive;
      }
    }
  });
  return (
    <group>
      {PART_NAMES.map((n, i) => (
        <mesh key={n} ref={(el) => { refs.current[i] = el; }} geometry={shaped ? shapes.parts[n] : unitBox}
          material={shaped ? GEAR_MAT : PART_MAT[n]} castShadow>
          {!shaped && TRIM_BOXES[n]?.map(([x, y, z, sx, sy, sz], k) => (
            <mesh key={k} geometry={unitBox} material={NAVY} position={[x, y, z]} scale={[sx, sy, sz]} />
          ))}
        </mesh>
      ))}
    </group>
  );
}

const puckGeo = new THREE.CylinderGeometry(PUCK.radius, PUCK.radius, PUCK.halfThickness * 2, 24);
const puckMat = new THREE.MeshStandardMaterial({ color: '#0a0e14', roughness: 0.28, metalness: 0.18 });
const puckRimGeo = new THREE.RingGeometry(PUCK.radius * 0.72, PUCK.radius * 1.04, 24);
puckRimGeo.rotateX(-Math.PI / 2);
const puckRimMat = new THREE.MeshBasicMaterial({ color: '#cce6ff', transparent: true, opacity: 0.72, side: THREE.DoubleSide });
const puckShadowGeo = new THREE.PlaneGeometry(2, 2);
puckShadowGeo.rotateX(-Math.PI / 2);

function makeShadowTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext('2d');
  if (!ctx) return null;
  const g = ctx.createRadialGradient(32, 32, 3, 32, 32, 30);
  g.addColorStop(0, 'rgba(4, 10, 18, 0.92)');
  g.addColorStop(0.55, 'rgba(6, 14, 24, 0.45)');
  g.addColorStop(1, 'rgba(6, 14, 24, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(c);
  tex.needsUpdate = true;
  return tex;
}

const PUCK_SHADOW_TEX = makeShadowTexture();

export function Puck() {
  const groupRef = useRef<THREE.Group>(null);
  const shadowRef = useRef<THREE.Mesh>(null);
  const shadowMat = useMemo(
    () => new THREE.MeshBasicMaterial({
      map: PUCK_SHADOW_TEX ?? undefined,
      color: '#050a12',
      transparent: true,
      opacity: PUCK_VISUAL.shadowBaseOpacity,
      depthWrite: false,
    }),
    [],
  );

  // Pre-allocated ribbon trail geometry (zero per-frame allocations).
  const trail = useMemo(() => {
    const N = PUCK_VISUAL.trailPoints;
    const pos = new Float32Array(N * 2 * 3);
    const col = new Float32Array(N * 2 * 4);
    const idx = new Uint16Array((N - 1) * 6);
    for (let i = 0; i < N - 1; i++) {
      const b = i * 2, o = i * 6;
      idx[o] = b; idx[o + 1] = b + 1; idx[o + 2] = b + 2;
      idx[o + 3] = b + 1; idx[o + 4] = b + 3; idx[o + 5] = b + 2;
    }
    const geo = new THREE.BufferGeometry();
    const posAttr = new THREE.BufferAttribute(pos, 3);
    posAttr.setUsage(THREE.DynamicDrawUsage);
    const colAttr = new THREE.BufferAttribute(col, 4);
    colAttr.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('position', posAttr);
    geo.setAttribute('color', colAttr);
    geo.setIndex(new THREE.BufferAttribute(idx, 1));
    const mat = new THREE.MeshBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const baseCol = new THREE.Color(PUCK_VISUAL.trailColor);
    const hist = new Float32Array(N * 3); // world Three.js xyz ring, index 0 = newest
    return {
      N, pos, col, geo, posAttr, colAttr, mat, baseCol, hist,
      count: 0, lastSim: null as unknown, lastTick: -1,
      p0: new THREE.Vector3(), dir: new THREE.Vector3(), camDir: new THREE.Vector3(), side: new THREE.Vector3(),
    };
  }, []);

  useEffect(() => () => {
    shadowMat.dispose();
    trail.geo.dispose();
    trail.mat.dispose();
  }, [shadowMat, trail]);

  useFrame((state) => {
    const v = session.view;
    const g = groupRef.current;
    if (!g) return;
    const sx = v[S_PUCK], sy = v[S_PUCK + 1], sz = v[S_PUCK + 2];
    toThree(sx, sy, sz, g.position);
    g.rotation.set(v[S_PUCK_TILT], 0, v[S_PUCK_TILT + 1]);

    // Subtle visual-only distance scale: 1.0x near the crease, gently larger at blue-line range.
    const dist = Math.max(0, RINK.goalLineX - sx);
    const tDist = Math.min(1, Math.max(0, (dist - PUCK_VISUAL.distScaleStartFt) / (PUCK_VISUAL.distScaleEndFt - PUCK_VISUAL.distScaleStartFt)));
    const visScale = 1 + tDist * PUCK_VISUAL.distScaleMaxAdd;
    g.scale.setScalar(visScale);

    // Ice contact shadow directly beneath the puck: widens and softens as height sz grows.
    const sh = shadowRef.current;
    if (sh) {
      const h = Math.max(0, sz);
      sh.position.set(g.position.x, 0.016, g.position.z);
      const r = PUCK_VISUAL.shadowBaseRadius * visScale * (1 + h * PUCK_VISUAL.shadowHeightExpand);
      sh.scale.set(r, 1, r);
      shadowMat.opacity = Math.max(PUCK_VISUAL.shadowMinOpacity, PUCK_VISUAL.shadowBaseOpacity - h * PUCK_VISUAL.shadowHeightFade);
    }

    // Short speed-reactive motion trail (skipped when reduced-motion is enabled).
    const sim = session.sim;
    const tick = sim ? sim.tick : 0;
    const prev = session.prev, cur = session.cur;
    const dvx = (cur[S_PUCK] - prev[S_PUCK]) / DT;
    const dvy = (cur[S_PUCK + 1] - prev[S_PUCK + 1]) / DT;
    const dvz = (cur[S_PUCK + 2] - prev[S_PUCK + 2]) / DT;
    const speed = Math.sqrt(dvx * dvx + dvy * dvy + dvz * dvz);

    const jumpedDist = trail.count > 0
      ? Math.hypot(g.position.x - trail.hist[0], g.position.y - trail.hist[1], g.position.z - trail.hist[2])
      : 0;
    if (sim !== trail.lastSim || tick < trail.lastTick || jumpedDist > 8 || session.mode === 'idle') {
      trail.count = 0;
      trail.lastSim = sim;
      trail.lastTick = tick;
    } else if (tick !== trail.lastTick) {
      trail.lastTick = tick;
    }

    const reduced = prefersReducedMotion();
    if (reduced || speed < PUCK_VISUAL.trailMinSpeedFtS || session.mode === 'idle') {
      if (trail.count > 0 && (reduced || session.mode === 'idle')) trail.count = 0;
      trail.mat.opacity = Math.max(0, trail.mat.opacity - 0.08);
      return;
    }

    // Shift history back by 1 and push newest position at index 0.
    const N = trail.N;
    const nextCount = Math.min(N, trail.count + 1);
    for (let i = nextCount - 1; i > 0; i--) {
      trail.hist[i * 3] = trail.hist[(i - 1) * 3];
      trail.hist[i * 3 + 1] = trail.hist[(i - 1) * 3 + 1];
      trail.hist[i * 3 + 2] = trail.hist[(i - 1) * 3 + 2];
    }
    trail.hist[0] = g.position.x;
    trail.hist[1] = g.position.y;
    trail.hist[2] = g.position.z;
    trail.count = nextCount;

    if (nextCount < 2) {
      trail.mat.opacity = 0;
      return;
    }

    const speedT = Math.min(1, Math.max(0, (speed - PUCK_VISUAL.trailMinSpeedFtS) / (PUCK_VISUAL.trailFullSpeedFtS - PUCK_VISUAL.trailMinSpeedFtS)));
    trail.mat.opacity = PUCK_VISUAL.trailMaxOpacity * (0.35 + 0.65 * speedT);

    const camPos = state.camera.position;
    for (let i = 0; i < N; i++) {
      const idx = Math.min(i, nextCount - 1);
      const px = trail.hist[idx * 3], py = trail.hist[idx * 3 + 1], pz = trail.hist[idx * 3 + 2];
      const nextIdx = Math.min(idx + 1, nextCount - 1);
      const prevIdx = Math.max(idx - 1, 0);
      trail.dir.set(
        trail.hist[prevIdx * 3] - trail.hist[nextIdx * 3],
        trail.hist[prevIdx * 3 + 1] - trail.hist[nextIdx * 3 + 1],
        trail.hist[prevIdx * 3 + 2] - trail.hist[nextIdx * 3 + 2],
      );
      if (trail.dir.lengthSq() < 1e-6) trail.dir.set(1, 0, 0);
      else trail.dir.normalize();
      trail.camDir.set(camPos.x - px, camPos.y - py, camPos.z - pz).normalize();
      trail.side.crossVectors(trail.dir, trail.camDir);
      if (trail.side.lengthSq() < 1e-6) trail.side.set(0, 1, 0);
      else trail.side.normalize();

      const frac = 1 - i / (N - 1);
      const halfW = PUCK_VISUAL.trailMaxWidthFt * visScale * frac * frac;
      const v0 = i * 6;
      trail.pos[v0] = px + trail.side.x * halfW;
      trail.pos[v0 + 1] = py + trail.side.y * halfW;
      trail.pos[v0 + 2] = pz + trail.side.z * halfW;
      trail.pos[v0 + 3] = px - trail.side.x * halfW;
      trail.pos[v0 + 4] = py - trail.side.y * halfW;
      trail.pos[v0 + 5] = pz - trail.side.z * halfW;

      const fade = frac * frac;
      const c0 = i * 8;
      trail.col[c0] = trail.baseCol.r;
      trail.col[c0 + 1] = trail.baseCol.g;
      trail.col[c0 + 2] = trail.baseCol.b;
      trail.col[c0 + 3] = fade;
      trail.col[c0 + 4] = trail.baseCol.r;
      trail.col[c0 + 5] = trail.baseCol.g;
      trail.col[c0 + 6] = trail.baseCol.b;
      trail.col[c0 + 7] = fade;
    }
    trail.posAttr.needsUpdate = true;
    trail.colAttr.needsUpdate = true;
  });

  return (
    <>
      <group ref={groupRef}>
        <mesh geometry={puckGeo} material={puckMat} castShadow />
        <mesh geometry={puckRimGeo} material={puckRimMat} position={[0, PUCK.halfThickness + 0.004, 0]} />
      </group>
      <mesh ref={shadowRef} geometry={puckShadowGeo} material={shadowMat} renderOrder={2} />
      <mesh geometry={trail.geo} material={trail.mat} frustumCulled={false} renderOrder={3} />
    </>
  );
}

// Shooter: built in its own frame (X forward, Y up, Z to its right).
const SH = {
  jersey: new THREE.MeshStandardMaterial({ color: '#8f2430', roughness: 0.8 }),
  pants: new THREE.MeshStandardMaterial({ color: '#23262b', roughness: 0.8 }),
  helmet: new THREE.MeshStandardMaterial({ color: '#15171a', roughness: 0.35 }),
  skin: new THREE.MeshStandardMaterial({ color: '#c9d0d8', roughness: 0.7 }),
  stick: new THREE.MeshStandardMaterial({ color: '#d8c49a', roughness: 0.6 }),
  tape: new THREE.MeshStandardMaterial({ color: '#f5f5f5', roughness: 0.6 }),
};
const FIG_MAT = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7 });
const DOWN = new THREE.Vector3(0, -1, 0);
const ARM_REACH = 1.42; // shoulder-to-glove length
/** Point one arm of a rig from its shoulder at a hand point given in the rig torso's local frame; stretch clamped. */
function aimArm(rig: Rig, k: 0 | 1, hand: THREE.Vector3, dir: THREE.Vector3, max: number): void {
  const arm = k === 0 ? rig.armL : rig.armR;
  dir.subVectors(hand, k === 0 ? rig.shoulderL : rig.shoulderR);
  const len = dir.length();
  arm.quaternion.setFromUnitVectors(DOWN, dir.divideScalar(len));
  arm.scale.y = Math.min(max, Math.max(LOOK.skate.armStretchMin, len / ARM_REACH));
}
/** Shooter body point in one snapshot: puck carry point minus the carry offset. Right of facing (fc, fs) is (fs, -fc). */
// Last sim and tick seen by one player's smoothing: the pose eases per elapsed sim tick, never per frame.
type Clock = { sim: unknown; tick: number };
const newClock = (): Clock => ({ sim: null, tick: 0 });
function smoothTicks(k: Clock, s: SkateSmooth, raw: Motion, jump: boolean, out: Motion): void {
  const sim = session.sim, tick = sim ? sim.tick : 0;
  // A new sim (restart, replay), a tick going back or a position jump snaps to the raw motion.
  if (sim !== k.sim || tick < k.tick || jump) s.has = false;
  smoothMotion(s, raw, tick - k.tick, out);
  k.sim = sim; k.tick = tick;
}

function shooterBody(b: Float64Array, axis: 0 | 1): number {
  const fc = b[S_SHOOTER + 2], fs = b[S_SHOOTER + 3], hand = b[S_SHOOTER + 6];
  const ps = b[S_SHOOTER + 7] === 3 ? -hand : hand;
  return axis === 0 ? b[S_SHOOTER] - fc * carryForward - fs * ps * carryLateral : b[S_SHOOTER + 1] + fc * ps * carryLateral;
}
const HANDS_FWD = 0.7, HANDS_UP = 3.0, HANDS_LAT = 0.45;
const { carryForward, carryLateral } = DEFAULT_CONFIG.shooter;

const ease = (t: number) => t * t * (3 - 2 * t);

export function Shooter() {
  const root = useRef<THREE.Group>(null);
  const torso = useRef<THREE.Group>(null);
  const swing = useRef<THREE.Group>(null);
  const aim = useRef<THREE.Group>(null);
  const shaft = useRef<THREE.Mesh>(null);
  const blade = useRef<THREE.Mesh>(null);
  const legL = useRef<THREE.Mesh>(null);
  const legR = useRef<THREE.Mesh>(null);
  const shaped = useStore((s) => s.settings.quality) !== 'low';
  const stride = useMemo(() => newStride(), []);
  // The rig is built only on Medium and High; Low draws box players.
  const skate = useMemo(() => (shaped ? { rig: makeRig(LOOK.figure.attack, FIG_MAT, 'shooter'), motion: newMotion(), raw: newMotion(), smooth: newSkateSmooth(), clock: newClock(), pose: newPose() } : null), [shaped]);
  const tmp = useMemo(() => ({ hand: new THREE.Vector3(), dir: new THREE.Vector3(), down: new THREE.Vector3() }), []);

  // Stick rest pose for each (hand side, puck side): direction from the hands to the puck.
  const rest = useMemo(() => {
    const out: { q: THREE.Quaternion; len: number }[] = [];
    for (const hand of [-1, 1]) for (const ps of [-1, 1]) {
      const d = new THREE.Vector3(carryForward - HANDS_FWD, 0.05 - HANDS_UP, ps * carryLateral - hand * HANDS_LAT);
      const len = d.length();
      out.push({ q: new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, -1, 0), d.normalize()), len });
    }
    return out;
  }, []);

  useFrame(() => {
    const v = session.view;
    const g = root.current;
    if (!g || !torso.current || !swing.current || !aim.current || !shaft.current || !blade.current) return;
    const fc = v[S_SHOOTER + 2], fs = v[S_SHOOTER + 3];
    const phase = v[S_SHOOTER + 4], prog = v[S_SHOOTER + 5];
    const hand = v[S_SHOOTER + 6];
    const backhand = v[S_SHOOTER + 7] === 3;
    const type = v[S_SHOOTER + 7];
    const ps = backhand ? -hand : hand; // side the puck is carried on
    const bx = shooterBody(v, 0), by = shooterBody(v, 1);
    toThree(bx, by, 0, g.position);
    g.rotation.y = Math.atan2(fs, fc);

    // Stick orientation.
    const r = rest[(hand > 0 ? 2 : 0) + (ps > 0 ? 1 : 0)];
    aim.current.position.set(0, 0, hand * HANDS_LAT);
    aim.current.quaternion.copy(r.q);
    shaft.current.scale.set(1, r.len, 1);
    shaft.current.position.set(0, -r.len / 2, 0);
    blade.current.position.set(0.25, -r.len + 0.08, 0);

    // Windup and release, readable from the crease: slap lifts high, wrist and backhand drag back, snap is short.
    const liftMax = type === 2 ? -1.9 : type === 1 ? -0.7 : -0.3;
    const dragMax = type === 2 ? -0.1 : type === 1 ? -0.25 : -0.7;
    let w = 0, follow = 0;
    if (phase === 2) w = ease(prog);
    else if (phase === 3) { w = 1 - ease(Math.min(1, prog * 6)); follow = ease(Math.min(1, prog * 4)); }
    swing.current.rotation.set(0, ps * dragMax * w + ps * 0.6 * follow, liftMax * w + (type === 2 ? 1.2 : 0.9) * follow);
    torso.current.rotation.y = -ps * 0.35 * w + ps * 0.3 * follow;

    if (!skate) {
      // Low: legs swing while skating in (a one-timer shooter stands and waits for the pass).
      if (!legL.current || !legR.current) return;
      const swingLeg = phase === 1 && v[S_SHOOTER + 8] === 1 ? Math.sin(prog * 14) * 0.35 : 0;
      legL.current.rotation.z = swingLeg;
      legR.current.rotation.z = -swingLeg;
      return;
    }
    // Skating pose from the last two sim ticks; the rig torso adds the windup twist. Sticks stay on the torso group.
    const { rig, motion, pose } = skate;
    const p = session.prev, c = session.cur;
    const x0 = shooterBody(p, 0), y0 = shooterBody(p, 1), x1 = shooterBody(c, 0), y1 = shooterBody(c, 1);
    motionFrom(x0, y0, p[S_SHOOTER + 2], p[S_SHOOTER + 3], x1, y1, c[S_SHOOTER + 2], c[S_SHOOTER + 3], skate.raw);
    smoothTicks(skate.clock, skate.smooth, skate.raw, jumped(x0, y0, x1, y1), motion);
    skatePose(stepStride(stride, bx, by), motion, pose);
    pose.twist += torso.current.rotation.y;
    applyPose(rig, pose);
    torso.current.updateWorldMatrix(false, false);

    // Arms reach the stick's hand points (top hand at the grip, lower hand 1 ft down the shaft).
    for (let k = 0; k < 2; k++) {
      tmp.hand.set(0, 0, hand * HANDS_LAT);
      if ((k === 0 ? -1 : 1) !== hand) tmp.hand.addScaledVector(tmp.down.set(0, -1, 0).applyQuaternion(r.q), 1);
      tmp.hand.applyQuaternion(swing.current.quaternion).add(swing.current.position);
      rig.torso.worldToLocal(torso.current.localToWorld(tmp.hand));
      aimArm(rig, k === 0 ? 0 : 1, tmp.hand, tmp.dir, LOOK.skate.shooterArmStretchMax);
    }
  });

  const sticks = (
    <group ref={swing} position={[HANDS_FWD, HANDS_UP, 0]}>
      <group ref={aim}>
        <mesh ref={shaft} castShadow>
          <boxGeometry args={[0.1, 1, 0.07]} />
          <primitive object={SH.stick} attach="material" />
        </mesh>
        <mesh ref={blade} castShadow>
          <boxGeometry args={[0.95, 0.25, 0.06]} />
          <primitive object={SH.tape} attach="material" />
        </mesh>
      </group>
    </group>
  );
  if (shaped) {
    return (
      <group ref={root}>
        {skate && <primitive object={skate.rig.root} />}
        <group ref={torso}>{sticks}</group>
      </group>
    );
  }
  return (
    <group ref={root}>
      <mesh ref={legL} position={[0, 1.3, -0.35]} castShadow>
        <boxGeometry args={[0.45, 2.6, 0.4]} />
        <primitive object={SH.pants} attach="material" />
      </mesh>
      <mesh ref={legR} position={[0, 1.3, 0.35]} castShadow>
        <boxGeometry args={[0.45, 2.6, 0.4]} />
        <primitive object={SH.pants} attach="material" />
      </mesh>
      <group ref={torso}>
        <mesh position={[0.1, 3.55, 0]} rotation-z={-0.25} castShadow>
          <boxGeometry args={[0.85, 1.9, 1.45]} />
          <primitive object={SH.jersey} attach="material" />
        </mesh>
        <mesh position={[0.4, 4.85, 0]} castShadow>
          <sphereGeometry args={[0.42, 16, 12]} />
          <primitive object={SH.helmet} attach="material" />
        </mesh>
        <mesh position={[0.78, 4.75, 0]}>
          <boxGeometry args={[0.08, 0.42, 0.5]} />
          <primitive object={SH.skin} attach="material" />
        </mesh>
        <mesh position={[0.45, 3.6, -0.75]} rotation-z={0.6} castShadow>
          <boxGeometry args={[0.3, 1.4, 0.3]} />
          <primitive object={SH.jersey} attach="material" />
        </mesh>
        <mesh position={[0.45, 3.6, 0.75]} rotation-z={0.6} castShadow>
          <boxGeometry args={[0.3, 1.4, 0.3]} />
          <primitive object={SH.jersey} attach="material" />
        </mesh>
        {sticks}
      </group>
    </group>
  );
}

// Other skaters (screen, tip, passer, defender): static bodies, sticks reaching to a blade point.
const DEFENDER = new THREE.MeshStandardMaterial({ color: '#e9edf2', roughness: 0.8 });
const UP = new THREE.Vector3(0, 1, 0);

function Skater({ slot }: { slot: number }) {
  const root = useRef<THREE.Group>(null);
  const jersey = useRef<THREE.Mesh>(null);
  const stick = useRef<THREE.Mesh>(null);
  const blade = useRef<THREE.Mesh>(null);
  const shaped = useStore((s) => s.settings.quality) !== 'low';
  // The rig is built only on Medium and High; Low draws box players.
  const walk = useMemo(() => ({
    stride: newStride(), role: 0, rig: shaped ? makeRig(LOOK.figure.attack, FIG_MAT, 'skater') : null, motion: newMotion(), pose: newPose(),
    raw: newMotion(), smooth: newSkateSmooth(), clock: newClock(),
  }), [shaped]);
  const figs = useMemo(() => ({
    attack: { torso: torsoGeometry(LOOK.figure.attack), arm: armGeometry(LOOK.figure.attack) },
    defend: { torso: torsoGeometry(LOOK.figure.defend), arm: armGeometry(LOOK.figure.defend) },
  }), []);
  const tmp = useMemo(() => ({
    hands: new THREE.Vector3(), tip: new THREE.Vector3(), dir: new THREE.Vector3(), local: new THREE.Vector3(),
  }), []);
  useFrame(() => {
    const v = session.view;
    const o = S_SKATERS + slot * SKATER_FIELDS;
    const role = v[o + 4];
    const g = root.current, st = stick.current, bl = blade.current, j = walk.rig ? walk.rig.torsoMesh : jersey.current;
    if (!g || !st || !bl || !j) return;
    const on = role !== 0;
    g.visible = on; st.visible = on; bl.visible = on;
    if (!on) { walk.smooth.has = false; return; } // a slot filled later starts from its own motion
    const fc = v[o + 2], fs = v[o + 3];
    toThree(v[o], v[o + 1], 0, g.position);
    g.rotation.y = Math.atan2(fs, fc);
    const rig = walk.rig;
    if (rig) {
      if (walk.role !== role) { // swap geometry only when the role changes
        walk.role = role;
        const set = role === 4 ? figs.defend : figs.attack;
        j.geometry = set.torso;
        rig.armL.geometry = rig.armR.geometry = set.arm;
      }
      // Skating pose from the last two sim ticks; phase advances with distance travelled.
      const p = session.prev, c = session.cur;
      motionFrom(p[o], p[o + 1], p[o + 2], p[o + 3], c[o], c[o + 1], c[o + 2], c[o + 3], walk.raw);
      smoothTicks(walk.clock, walk.smooth, walk.raw, jumped(p[o], p[o + 1], c[o], c[o + 1]), walk.motion);
      skatePose(stepStride(walk.stride, v[o], v[o + 1]), walk.motion, walk.pose);
      applyPose(rig, walk.pose);
    } else j.material = role === 4 ? DEFENDER : SH.jersey;
    // Stick: from the hands (in front of the chest) to the blade point.
    toThree(v[o] + fc * 0.7, v[o + 1] + fs * 0.7, 3.0, tmp.hands);
    if (rig) { // both arms reach the hands point
      rig.torso.worldToLocal(tmp.local.copy(tmp.hands));
      aimArm(rig, 0, tmp.local, tmp.dir, LOOK.skate.armStretchMax);
      aimArm(rig, 1, tmp.local, tmp.dir, LOOK.skate.armStretchMax);
    }
    toThree(v[o + 6], v[o + 7], v[o + 8], tmp.tip);
    tmp.dir.subVectors(tmp.tip, tmp.hands);
    const len = tmp.dir.length();
    st.position.addVectors(tmp.hands, tmp.tip).multiplyScalar(0.5);
    st.scale.set(1, len, 1);
    st.quaternion.setFromUnitVectors(UP, tmp.dir.normalize());
    bl.position.copy(tmp.tip);
    bl.rotation.y = g.rotation.y + Math.PI / 2;
  });
  return (
    <>
      {shaped ? (
        <group ref={root}>
          {walk.rig && <primitive object={walk.rig.root} />}
        </group>
      ) : (
      <group ref={root}>
          <mesh position={[0, 1.3, -0.35]} castShadow>
            <boxGeometry args={[0.45, 2.6, 0.4]} />
            <primitive object={SH.pants} attach="material" />
          </mesh>
          <mesh position={[0, 1.3, 0.35]} castShadow>
            <boxGeometry args={[0.45, 2.6, 0.4]} />
            <primitive object={SH.pants} attach="material" />
          </mesh>
          <mesh ref={jersey} position={[0.05, 3.55, 0]} rotation-z={-0.15} castShadow material={SH.jersey}>
            <boxGeometry args={[0.85, 1.9, 1.45]} />
          </mesh>
          <mesh position={[0.2, 4.85, 0]} castShadow>
            <sphereGeometry args={[0.42, 16, 12]} />
            <primitive object={SH.helmet} attach="material" />
          </mesh>
        </group>
      )}
      <mesh ref={stick} castShadow>
        <boxGeometry args={[0.1, 1, 0.07]} />
        <primitive object={SH.stick} attach="material" />
      </mesh>
      <mesh ref={blade} castShadow>
        <boxGeometry args={[0.95, 0.25, 0.06]} />
        <primitive object={SH.tape} attach="material" />
      </mesh>
    </>
  );
}

export function Skaters() {
  return (
    <>
      {Array.from({ length: MAX_SKATERS }, (_, i) => <Skater key={i} slot={i} />)}
    </>
  );
}
