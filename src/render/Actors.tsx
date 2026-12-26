import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { DEFAULT_CONFIG, DT, HEAD, PART_COUNT, TORSO, PART_NAMES, PUCK, RINK, type PartName } from '../sim/config';
import { MAX_SKATERS, S_GOALIE, S_PARTS, S_PUCK, S_PUCK_TILT, S_SHOOTER, S_SKATERS, SKATER_FIELDS } from '../sim/snapshot';
import { session } from '../ui/session';
import { useStore } from '../ui/store';
import { onMenuCam, toThree } from './coords';
import { prefersReducedMotion, PUCK_VISUAL } from './feedbackConfig';
import { goalPuck, inGoal } from './netGoal';
import { NUMBERS, forearmGeometry, helmetShellGeometry, numberGeometry, shinGeometry, thighGeometry, torsoGeometry, upperArmGeometry } from './figure';
import { gearShapes } from './gear';
import { makeGoalieLinks } from './goalieLinks';
import { gearColors, LOOK, lowColors } from './look';
import { FABRIC_MAT, GOALIE_GEAR_MAT } from './materials';
import { applyPose, makeRig, setDetail, solveArmIK } from './rig';
import {
  createSkateController, evaluateStatePose, publishSkateSpray, resetSkateController, stepSkateController,
} from './skateController';
import { skaterDebugRef } from './skaterDebugState';
import { BLADE_MAT, bladeGeoL, bladeGeoR, makeHockeyStick, STICK_SPEC } from './stick';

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
/** Shaped goalie gear uses pebbled synthetic leather PBR material; always solid outside first-person POV. */
const GEAR_MAT = GOALIE_GEAR_MAT;
const PART_MAT: Record<PartName, THREE.Material> = {
  padL: PAD, padR: PAD, torso: JERSEY, head: MASK, glove: TRIM, blocker: PAD, blade: STICK, paddle: STICK,
};

/** Goalie parts as boxes/sculpted gear, sized and placed from the sim snapshot. */
export function Goalie() {
  const shaped = useStore((s) => s.settings.quality) !== 'low';
  const gear = useStore((s) => s.settings.gear);
  const teamColors = useStore((s) => s.teamColors);
  const colors = useMemo(() => {
    const base = gearColors(gear);
    return teamColors ? { ...base, jersey: teamColors.your.base, trim: teamColors.your.trim } : base;
  }, [gear, teamColors]);
  // Medium and High: shapes rebuilt in the design's colours (the old design's are disposed). Low: recoloured boxes.
  const shapes = useMemo(() => (shaped ? gearShapes(colors) : null), [shaped, colors]); // useFrame below always runs the latest closure
  useEffect(() => {
    const c = lowColors(gear);
    PAD.color.set(c.main); TRIM.color.set(teamColors ? teamColors.your.trim : c.trim); NAVY.color.set(c.accent);
    MASK.color.set(c.mask); JERSEY.color.set(teamColors ? teamColors.your.base : c.jersey);
  }, [gear, teamColors]);
  const links = useMemo(() => (shapes ? makeGoalieLinks(shapes.links, GEAR_MAT) : null), [shapes]);
  const refs = useRef<(THREE.Mesh | null)[]>(Array.from({ length: PART_COUNT }, () => null));
  useFrame(() => {
    const v = session.view;
    const yaw = Math.PI + v[S_GOALIE + 2];
    const st = useStore.getState();
    const shapedNow = shapes !== null;
    const creaseLive = !st.replayActive && st.settings.liveCamera === 'crease';
    const firstPerson = !onMenuCam(st) && ((!st.replayActive && !creaseLive) || (st.replayActive && st.camera === 'goalie'));
    for (let i = 0; i < PART_COUNT; i++) {
      const m = refs.current[i];
      if (!m) continue;
      const o = S_PARTS + i * 6;
      toThree(v[o], v[o + 1], v[o + 2], m.position);
      m.rotation.y = yaw;
      m.scale.set(2 * v[o + 3], 2 * v[o + 5], 2 * v[o + 4]);
      // Pads swap to the lying variant when the lateral half extent exceeds the vertical (butterfly).
      // One pad mesh serves both legs: the right one is mirrored.
      if (shapes && i < 2) {
        m.geometry = v[o + 4] > v[o + 5] ? shapes.lyingPad : shapes.parts.padL;
        if (i === 1) m.scale.z = -m.scale.z;
      }
      // First person hides head & torso; Crease POV and replays render the full solid goalie body.
      if (i === HEAD || i === TORSO) {
        m.visible = !firstPerson;
        m.material = shapedNow ? GEAR_MAT : PART_MAT[PART_NAMES[i]!];
        m.castShadow = !firstPerson;
      }
    }
    if (!links) return;
    // Sleeves, pants and stick shaft join the parts, in the goalie's own frame.
    toThree(v[S_GOALIE], v[S_GOALIE + 1], 0, links.group.position);
    links.group.rotation.y = yaw;
    const cy = Math.cos(yaw), sy = Math.sin(yaw);
    for (let i = 0; i < PART_COUNT; i++) {
      const o = S_PARTS + i * 6, k = i * 6, dx = v[o] - v[S_GOALIE], dz = v[S_GOALIE + 1] - v[o + 1];
      links.parts[k] = dx * cy - dz * sy; links.parts[k + 1] = v[o + 2]; links.parts[k + 2] = dx * sy + dz * cy;
      links.parts[k + 3] = v[o + 3]; links.parts[k + 4] = v[o + 5]; links.parts[k + 5] = v[o + 4];
    }
    links.place();
    // First person (live POV & 1-Goalie replay): hide arms and neck/collar so no floating peg-sleeves or collar clip the view.
    for (let i = 0; i < links.arms.length; i++) links.arms[i]!.visible = !firstPerson;
    links.body[2]!.visible = !firstPerson;
  });
  return (
    <group>
      {PART_NAMES.map((n, i) => (
        <mesh key={n} ref={(el) => { refs.current[i] = el; }} geometry={shapes ? shapes.parts[n] : unitBox}
          material={shaped ? GEAR_MAT : PART_MAT[n]} castShadow receiveShadow={shaped}>
          {!shaped && TRIM_BOXES[n]?.map(([x, y, z, sx, sy, sz], k) => (
            <mesh key={k} geometry={unitBox} material={NAVY} position={[x, y, z]} scale={[sx, sy, sz]} />
          ))}
        </mesh>
      ))}
      {links && <primitive object={links.group} />}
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
    const sx = v[S_PUCK], sy = v[S_PUCK + 1];
    if (inGoal()) goalPuck(g.position); // held by the netting
    else toThree(sx, sy, v[S_PUCK + 2], g.position);
    g.rotation.set(v[S_PUCK_TILT], 0, v[S_PUCK_TILT + 1]);

    // Subtle visual-only distance scale: 1.0x near the crease, gently larger at blue-line range.
    const dist = Math.max(0, RINK.goalLineX - sx);
    const tDist = Math.min(1, Math.max(0, (dist - PUCK_VISUAL.distScaleStartFt) / (PUCK_VISUAL.distScaleEndFt - PUCK_VISUAL.distScaleStartFt)));
    const visScale = 1 + tDist * PUCK_VISUAL.distScaleMaxAdd;
    g.scale.setScalar(visScale);

    // Ice contact shadow directly beneath the puck: widens and softens as height sz grows.
    const sh = shadowRef.current;
    if (sh) {
      const h = Math.max(0, g.position.y);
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
  stick: new THREE.MeshStandardMaterial({ color: '#1b1f27', roughness: 0.38, metalness: 0.25 }),
  tape: new THREE.MeshStandardMaterial({ color: '#edf1f5', roughness: 0.72 }),
};
const FIG_MAT = FABRIC_MAT;
/** Shooter body point in one snapshot: puck carry point minus the carry offset. Right of facing (fc, fs) is (fs, -fc). */
function shooterBody(b: Float64Array, axis: 0 | 1): number {
  const fc = b[S_SHOOTER + 2], fs = b[S_SHOOTER + 3], hand = b[S_SHOOTER + 6];
  const ps = b[S_SHOOTER + 7] === 3 ? -hand : hand;
  return axis === 0
    ? b[S_SHOOTER] - fc * carryForward - fs * ps * carryLateral
    : b[S_SHOOTER + 1] - fs * carryForward + fc * ps * carryLateral;
}
const HANDS_FWD = 0.72, HANDS_UP = 3.05, HANDS_LAT = 0.42;
const { carryForward, carryLateral } = DEFAULT_CONFIG.shooter;

const ease = (t: number) => t * t * (3 - 2 * t);
const STICK_DOWN = new THREE.Vector3(0, -1, 0);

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
  const teamColors = useStore((s) => s.teamColors);
  const attackBase = teamColors?.opp.base ?? LOOK.figure.attack;
  const attackTrim = teamColors?.opp.trim;
  const attackAcc = teamColors?.opp.accent;
  useEffect(() => {
    SH.jersey.color.set(attackBase);
  }, [attackBase]);
  // The rig and curved flexing hockey stick are built on Medium and High; Low draws box players.
  const skate = useMemo(() => (shaped ? {
    rig: makeRig(attackBase, FIG_MAT, 'shooter', attackTrim, attackAcc),
    stick: makeHockeyStick(),
    ctrl: createSkateController(0),
    showcasePhase: 0,
  } : null), [shaped, attackBase, attackTrim, attackAcc]);
  const tmp = useMemo(() => ({
    topHand: new THREE.Vector3(), botHand: new THREE.Vector3(),
    heel: new THREE.Vector3(), butt: new THREE.Vector3(), dir: new THREE.Vector3(), q: new THREE.Quaternion(),
    pocket: new THREE.Vector3(), pocketOff: new THREE.Vector3(), heelOff: new THREE.Vector3(),
  }), []);

  useEffect(() => {
    if (!skate) return;
    skaterDebugRef.rig = skate.rig;
    skaterDebugRef.stick = skate.stick;
    return () => {
      skate.stick.dispose();
      if (skaterDebugRef.rig === skate.rig) skaterDebugRef.rig = null;
      if (skaterDebugRef.stick === skate.stick) skaterDebugRef.stick = null;
    };
  }, [skate]);

  // Low-quality fallback stick rest pose.
  const rest = useMemo(() => {
    const out: { q: THREE.Quaternion; len: number }[] = [];
    for (const hand of [-1, 1]) for (const ps of [-1, 1]) {
      const d = new THREE.Vector3(carryForward - HANDS_FWD, 0.05 - HANDS_UP, ps * carryLateral - hand * HANDS_LAT);
      const len = d.length();
      out.push({ q: new THREE.Quaternion().setFromUnitVectors(STICK_DOWN, d.normalize()), len });
    }
    return out;
  }, []);

  useFrame((state) => {
    const v = session.view;
    const g = root.current;
    if (!g || !torso.current) return;
    if (session.otActive) { g.visible = false; return; }
    g.visible = true;
    const fc = v[S_SHOOTER + 2], fs = v[S_SHOOTER + 3];
    const phase = v[S_SHOOTER + 4], prog = v[S_SHOOTER + 5];
    const hand: -1 | 1 = v[S_SHOOTER + 6] >= 0 ? 1 : -1;
    const backhand = v[S_SHOOTER + 7] === 3;
    const type = v[S_SHOOTER + 7];
    const ps = backhand ? -hand : hand; // side the puck is carried on
    const bx = shooterBody(v, 0), by = shooterBody(v, 1);
    toThree(bx, by, 0, g.position);
    if (skate?.rig) setDetail(skate.rig, state.camera.position.distanceTo(g.position) > LOOK.detail.farFt);
    g.rotation.y = Math.atan2(fs, fc);

    // 4-phase shooting envelope blended over the skating stride (Load -> Drive -> Release -> Follow-through).
    const maxFlex = type === 2 ? 1.0 : type === 1 ? 0.85 : 0.62;
    const liftMax = type === 2 ? -1.45 : type === 1 ? -0.62 : -0.28;
    const dragMax = type === 2 ? -0.18 : type === 1 ? -0.32 : -0.68;
    let load = 0, drive = 0, follow = 0, flex = 0;
    if (phase === 2) {
      if (prog < 0.72) {
        load = ease(prog / 0.72);
      } else {
        const d = ease((prog - 0.72) / 0.28);
        load = 1 - d * 0.55;
        drive = d;
        flex = d * maxFlex;
      }
    } else if (phase === 3) {
      const rel = ease(Math.min(1, prog / 0.18));
      flex = (1 - rel) * maxFlex;
      const hold = prog < 0.38 ? ease(prog / 0.38) : 1 - ease(Math.min(1, (prog - 0.38) / 0.62));
      follow = hold;
    }

    if (!skate) {
      // Low graphics fallback.
      if (!swing.current || !aim.current || !shaft.current || !blade.current || !legL.current || !legR.current) return;
      const r = rest[(hand > 0 ? 2 : 0) + (ps > 0 ? 1 : 0)];
      aim.current.position.set(0, 0, hand * HANDS_LAT);
      aim.current.quaternion.copy(r.q);
      shaft.current.scale.set(1, r.len, 1);
      shaft.current.position.set(0, -r.len / 2, 0);
      blade.current.position.set(0.25, -r.len + 0.08, 0);
      swing.current.rotation.set(0, ps * dragMax * load + ps * 0.6 * follow, liftMax * load + (type === 2 ? 1.1 : 0.85) * follow);
      torso.current.rotation.y = -ps * 0.35 * load + ps * 0.32 * follow;
      const swingLeg = phase === 1 && v[S_SHOOTER + 8] === 1 ? Math.sin(prog * 14) * 0.35 : 0;
      legL.current.rotation.z = swingLeg;
      legR.current.rotation.z = -swingLeg;
      return;
    }

    // Unified skating animation controller with hysteresis, speed-adaptive strides, turns & hockey stops.
    const { rig, stick, ctrl } = skate;
    // The puck replay camera sits on the blade, which would fill the view.
    const st = useStore.getState();
    stick.root.visible = !(st.replayActive && st.camera === 'puck');
    const p = session.prev, c = session.cur;
    const x0 = shooterBody(p, 0), y0 = shooterBody(p, 1), x1 = shooterBody(c, 0), y1 = shooterBody(c, 1);
    const sim = session.sim, tick = sim ? sim.tick : 0;
    let pose = stepSkateController(
      ctrl, sim, tick,
      x0, y0, p[S_SHOOTER + 2], p[S_SHOOTER + 3],
      x1, y1, c[S_SHOOTER + 2], c[S_SHOOTER + 3],
      bx, by,
    );
    // Optional developer-only ?debugSkater=1 showcase state override so every state can be inspected cleanly.
    const sc = skaterDebugRef.showcaseState;
    if (sc) {
      const demoSpeed = sc === 'idle' ? 0 : sc === 'fast' ? 16 : sc === 'accelerate' ? 9 : sc === 'glide' ? 10 : sc === 'hockeyStop' ? 10 : 11;
      const demoTurn = sc === 'turnLeft' ? 1.1 : sc === 'turnRight' ? -1.1 : sc === 'crossover' ? 2.1 : 0;
      const demoTravel = sc === 'backward' ? Math.PI : sc === 'shuffle' ? 1.3 : 0;
      skate.showcasePhase = (skate.showcasePhase + 0.14) % (Math.PI * 2);
      ctrl.raw.speed = demoSpeed; ctrl.raw.turn = demoTurn; ctrl.raw.travel = demoTravel;
      pose = evaluateStatePose(sc, skate.showcasePhase, ctrl.raw, ctrl.targetPose, 0, 0, skate.showcasePhase);
    }

    // Publish blade-level ice spray telemetry (active only on stops, hard brakes, sharp cuts, or explosive starts).
    publishSkateSpray(0, bx, by, ctrl.sprayIntensity, ctrl.sprayDirX, ctrl.sprayDirY);

    // Blend shooting weight transfer and torso windup over the lower-body skating state.
    const savedShift = pose.shift, savedTwist = pose.twist, savedLean = pose.lean;
    pose.shift += -ps * 0.22 * load + ps * 0.26 * (drive + follow * 0.6);
    pose.twist += -ps * 0.42 * load + ps * (0.28 * drive + 0.36 * follow);
    pose.lean += 0.1 * drive;
    applyPose(rig, pose);
    pose.shift = savedShift; pose.twist = savedTwist; pose.lean = savedLean;

    // Position the curved L-shaped stick by locking its mid-blade pocket directly to the puck when carrying,
    // solving backward from blade pocket -> butt so the puck never floats detached from the blade.
    const sway = -pose.twist * 0.25;
    const buttX = 0.95 - 0.14 * load + 0.22 * drive + 0.26 * follow;
    const buttY = 2.65 - 0.16 * drive + 0.18 * follow;
    const buttZ = -hand * 0.36 + sway * 0.3 + ps * (0.12 * drive);
    tmp.butt.set(buttX, buttY, buttZ);

    // Transform the interpolated world puck into shooter-local Three.js space:
    // local +X = forward (fc, fs), local +Z = right (fs, -fc), local +Y = up (z).
    const dxPuck = v[S_PUCK] - bx, dyPuck = v[S_PUCK + 1] - by;
    const pLocX = dxPuck * fc + dyPuck * fs;
    const pLocZ = dxPuck * fs - dyPuck * fc;
    const pLocY = Math.max(0.06, v[S_PUCK + 2]);
    const puckInReach = pLocX > -0.6 && pLocX < 3.6 && Math.abs(pLocZ) < 2.8 && pLocY < 2.2;

    const cp = sim?.shot.play;
    const ttPlay = cp ? Math.min(tick, cp.releaseTick) : 0;
    const lpCarrier = phase === 3 && sim?.loosePuck && (sim.loosePuck.controlState === 'corral' || sim.loosePuck.controlState === 'controlled')
      ? sim.loosePuck.carrier
      : -1;
    const shooterCarrying = cp
      ? (phase < 3 ? cp.holder[ttPlay] === cp.shooter : lpCarrier === cp.shooter)
      : (phase < 3 && v[S_SHOOTER + 8] === 1);

    // Default ready-stance pocket sits at the exact sim carry spot (carryForward, 0.08, ps * carryLateral).
    let pktX = carryForward + 0.45 * follow;
    let pktY = Math.max(0.06, 0.08 + 0.65 * follow);
    let pktZ = ps * carryLateral + sway * 0.14 - ps * 0.24 * follow;

    if (shooterCarrying && puckInReach) {
      // Lock mid-blade pocket directly to the actual puck; only lift back during a slapshot backswing.
      const slapLift = type === 2 ? Math.max(0, load - drive * 0.85) : 0;
      pktX = pLocX - 0.75 * slapLift;
      pktY = Math.max(0.06, pLocY + 1.85 * slapLift);
      pktZ = pLocZ;
    } else if (phase < 3 && puckInReach) {
      // Waiting for an arriving pass / one-timer: smoothly meet the incoming puck with the blade.
      const reachDist = Math.hypot(pLocX - carryForward, pLocZ - ps * carryLateral);
      const blend = Math.max(0, Math.min(1, 1 - reachDist / 3.2));
      pktX += (pLocX - pktX) * blend;
      pktY += (pLocY - pktY) * blend;
      pktZ += (pLocZ - pktZ) * blend;
    }
    tmp.pocket.set(pktX, pktY, pktZ);

    // Orient shaft from desired butt toward target blade pocket, then anchor root so pocketLocal lands on tmp.pocket.
    tmp.dir.subVectors(tmp.pocket, tmp.butt);
    const dLen = tmp.dir.length();
    if (dLen > 1e-4) tmp.dir.divideScalar(dLen);
    else tmp.dir.set(0.55, -0.83, 0).normalize();

    stick.update(flex, hand);
    // The puck is carried close in: fit the shaft between it and the hands, or the butt end would run through the chest.
    const fit = Math.max(0.68, Math.min(1, dLen / stick.pocketLocal.length()));
    stick.root.scale.set(1, fit, 1);
    stick.root.quaternion.setFromUnitVectors(STICK_DOWN, tmp.dir);
    // Subtle wrist roll on release & follow-through + slapshot windup.
    stick.root.rotateY(ps * (dragMax * 0.22 * load + 0.48 * follow));
    stick.root.rotateZ(liftMax * 0.12 * load + 0.2 * follow);

    tmp.pocketOff.copy(stick.pocketLocal).multiply(stick.root.scale).applyQuaternion(stick.root.quaternion);
    stick.root.position.copy(tmp.pocket).sub(tmp.pocketOff);
    // Guarantee heel never penetrates below y = 0.02 above the ice.
    tmp.heelOff.copy(stick.heelLocal).multiply(stick.root.scale).applyQuaternion(stick.root.quaternion);
    const heelEndY = stick.root.position.y + tmp.heelOff.y;
    if (heelEndY < 0.02) stick.root.position.y += 0.02 - heelEndY;
    stick.root.updateMatrixWorld(true);

    // Solve 2-bone arm IK: top hand (butt end) = opposite of shot hand; bottom hand (36% down) = shot hand.
    const topArmIdx: 0 | 1 = hand > 0 ? 0 : 1;
    const botArmIdx: 0 | 1 = hand > 0 ? 1 : 0;
    tmp.topHand.copy(stick.topHand);
    stick.root.localToWorld(tmp.topHand);
    rig.torso.worldToLocal(tmp.topHand);
    tmp.botHand.copy(stick.bottomHand);
    stick.root.localToWorld(tmp.botHand);
    rig.torso.worldToLocal(tmp.botHand);

    solveArmIK(rig, topArmIdx, tmp.topHand);
    solveArmIK(rig, botArmIdx, tmp.botHand);

    // Publish lightweight telemetry for optional ?debugSkater=1 overlay.
    skaterDebugRef.phase = phase;
    skaterDebugRef.prog = prog;
    skaterDebugRef.speed = ctrl.motion.speed;
    skaterDebugRef.accel = ctrl.accel;
    skaterDebugRef.turn = ctrl.motion.turn;
    skaterDebugRef.flex = flex;
    skaterDebugRef.stop = ctrl.state === 'hockeyStop' ? 1 : ctrl.state === 'brake' ? 0.5 : 0;
    skaterDebugRef.strideLen = ctrl.strideLenFt;
    skaterDebugRef.edgeAngle = ctrl.edgeAngle;
    skaterDebugRef.skateState = sc ?? ctrl.state;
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
        {skate && <primitive object={skate.stick.root} />}
        <group ref={torso} />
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
  const teamColors = useStore((s) => s.teamColors);
  const oppBase = teamColors?.opp.base ?? LOOK.figure.attack;
  const oppTrim = teamColors?.opp.trim;
  const oppAcc = teamColors?.opp.accent;
  const yourBase = teamColors?.your.base ?? LOOK.figure.defend;
  const yourTrim = teamColors?.your.trim;
  const yourAcc = teamColors?.your.accent;
  useEffect(() => {
    DEFENDER.color.set(yourBase);
  }, [yourBase]);
  // The rig is built only on Medium and High; Low draws box players.
  const walk = useMemo(() => ({
    role: 0,
    rig: shaped ? makeRig(oppBase, FIG_MAT, 'skater', oppTrim, oppAcc, NUMBERS[slot % NUMBERS.length]) : null,
    ctrl: createSkateController(slot + 1),
  }), [shaped, slot, oppBase, oppTrim, oppAcc]);
  const figs = useMemo(() => {
    if (!shaped) return null;
    const kit = (base: string, trim?: string, acc?: string) => ({
      torso: torsoGeometry(base, trim, acc), number: numberGeometry(NUMBERS[slot % NUMBERS.length]!, base, trim, acc), shell: helmetShellGeometry(base),
      upper: upperArmGeometry(base, trim), fore: forearmGeometry(base, acc), thigh: thighGeometry(base), shin: shinGeometry(base, trim, acc),
    });
    return { attack: kit(oppBase, oppTrim, oppAcc), defend: kit(yourBase, yourTrim, yourAcc) };
  }, [shaped, slot, oppBase, oppTrim, oppAcc, yourBase, yourTrim, yourAcc]);
  // Reset cached role whenever team jersey kits change so skaters immediately re-apply updated geometries.
  useEffect(() => {
    walk.role = 0;
  }, [figs, walk]);
  const tmp = useMemo(() => ({
    hands: new THREE.Vector3(), botHand: new THREE.Vector3(), tip: new THREE.Vector3(), dir: new THREE.Vector3(), local: new THREE.Vector3(),
  }), []);
  useFrame((state) => {
    const v = session.view;
    const o = S_SKATERS + slot * SKATER_FIELDS;
    const role = v[o + 4];
    const g = root.current, st = stick.current, bl = blade.current, j = walk.rig ? walk.rig.torsoMesh : jersey.current;
    if (!g || !st || !bl || !j) return;
    const on = role !== 0;
    g.visible = on; st.visible = on; bl.visible = on;
    if (!on) {
      resetSkateController(walk.ctrl);
      publishSkateSpray(slot + 1, 0, 0, 0, 0, 0);
      return;
    } // a slot filled later starts from its own motion
    const fc = v[o + 2], fs = v[o + 3];
    toThree(v[o], v[o + 1], 0, g.position);
    if (walk.rig) setDetail(walk.rig, state.camera.position.distanceTo(g.position) > LOOK.detail.farFt);
    g.rotation.y = Math.atan2(fs, fc);
    const rig = walk.rig;
    if (rig) {
      if (figs && walk.role !== role) { // swap geometry only when the role changes
        walk.role = role;
        const set = role === 4 ? figs.defend : figs.attack;
        j.geometry = set.torso;
        rig.armL.upperMesh.geometry = rig.armR.upperMesh.geometry = set.upper;
        rig.armL.forearmMesh.geometry = rig.armR.forearmMesh.geometry = set.fore;
        rig.numberMesh.geometry = set.number;
        rig.shellMesh.geometry = set.shell;
        rig.legL.thighMesh.geometry = rig.legR.thighMesh.geometry = set.thigh;
        rig.legL.shinMesh.geometry = rig.legR.shinMesh.geometry = set.shin;
      }
      // Unified skating animation controller shared across every skater and every game mode.
      const p = session.prev, c = session.cur;
      const sim = session.sim, tick = sim ? sim.tick : 0;
      const pose = stepSkateController(
        walk.ctrl, sim, tick,
        p[o], p[o + 1], p[o + 2], p[o + 3],
        c[o], c[o + 1], c[o + 2], c[o + 3],
        v[o], v[o + 1],
      );
      // Blend shot/pass follow-through twist & drive lean onto lower-body skating pose across all modes.
      const anim = v[o + 5]!;
      if (anim > 0.01) {
        const handSign = slot % 2 === 0 ? 1 : -1;
        const savedTwist = pose.twist, savedLean = pose.lean, savedShift = pose.shift;
        pose.twist += handSign * 0.42 * anim;
        pose.lean += 0.12 * anim;
        pose.shift += handSign * 0.16 * anim;
        applyPose(rig, pose);
        pose.twist = savedTwist; pose.lean = savedLean; pose.shift = savedShift;
      } else {
        applyPose(rig, pose);
      }
      publishSkateSpray(slot + 1, v[o], v[o + 1], walk.ctrl.sprayIntensity, walk.ctrl.sprayDirX, walk.ctrl.sprayDirY);
    } else j.material = role === 4 ? DEFENDER : SH.jersey;
    // Stick: from the top hand (in front of the chest) to the blade heel, offset so the mid-blade pocket
    // sits directly on the target puck/blade point (v[o+6..o+8]) with zero visual gap.
    const anim = v[o + 5]!;
    const handSign = slot % 2 === 0 ? 1 : -1;
    toThree(v[o] + fc * (0.65 + 0.22 * anim), v[o + 1] + fs * (0.65 + 0.22 * anim), 2.95 + 0.18 * anim, tmp.hands);
    toThree(v[o + 6] + fc * 0.45 * anim, v[o + 7] + fs * 0.45 * anim, Math.max(0.03, v[o + 8] + 0.95 * anim), tmp.tip);
    const bladeRotY = g.rotation.y + (handSign > 0 ? Math.PI / 2 : -Math.PI / 2) + handSign * 0.35 * anim;
    const pocketOff = STICK_SPEC.bladeLen * 0.45;
    // Blade local +X runs in Three.js world (cos(bladeRotY), 0, -sin(bladeRotY)); shift heel back by pocketOff.
    tmp.tip.x -= Math.cos(bladeRotY) * pocketOff;
    tmp.tip.z += Math.sin(bladeRotY) * pocketOff;
    tmp.dir.subVectors(tmp.tip, tmp.hands);
    const len = tmp.dir.length();
    if (rig) {
      // Top hand at butt end, bottom hand ~35% down the shaft solved via 2-bone arm IK.
      rig.torso.worldToLocal(tmp.local.copy(tmp.hands));
      solveArmIK(rig, 0, tmp.local);
      tmp.botHand.copy(tmp.hands).lerp(tmp.tip, 0.35);
      rig.torso.worldToLocal(tmp.local.copy(tmp.botHand));
      solveArmIK(rig, 1, tmp.local);
    }
    st.position.addVectors(tmp.hands, tmp.tip).multiplyScalar(0.5);
    st.scale.set(1, len, 1);
    st.quaternion.setFromUnitVectors(UP, tmp.dir.normalize());
    bl.position.copy(tmp.tip);
    bl.rotation.y = bladeRotY;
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
        <boxGeometry args={[0.09, 1, 0.062]} />
        <primitive object={SH.stick} attach="material" />
      </mesh>
      <mesh ref={blade} geometry={slot % 2 === 0 ? bladeGeoR : bladeGeoL} material={BLADE_MAT} castShadow />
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
