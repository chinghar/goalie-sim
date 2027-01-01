import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { DEFAULT_CONFIG, DT, GLOVE, HEAD, PART_COUNT, TORSO, PART_NAMES, PUCK, RINK, type PartName } from '../sim/config';
import { puckCarrier } from '../sim/sim';
import { MAX_SKATERS, S_CATCHES_RIGHT, S_GOALIE, S_MOOD, S_PARTS, S_PUCK, S_PUCK_TILT, S_SHOOTER, S_SKATERS, SKATER_FIELDS } from '../sim/snapshot';
import { session } from '../ui/session';
import { useStore } from '../ui/store';
import { onMenuCam, toThree } from './coords';
import { prefersReducedMotion, PUCK_VISUAL } from './feedbackConfig';
import { goalPuck, inGoal } from './netGoal';
import { NUMBERS, accentFor, trimFor, forearmGeometry, helmetShellGeometry, numberGeometry, shinGeometry, thighGeometry, torsoGeometry, upperArmGeometry } from './figure';
import { gearShapes } from './gear';
import { useHuman, wearGoalie, wearHuman, type GoalieSuit } from './human';
import { makeGoalieLinks } from './goalieLinks';
import { gearColors, LOOK } from './look';
import { FABRIC_MAT, GOALIE_GEAR_MAT, GOALIE_MASK_MAT, LOW_MAT } from './materials';
import { applyMood, applyPose, gripStick, makeRig, noteBlades, pressCloth, setDetail, solveArmIK } from './rig';
import { evaluateStatePose } from './skateController';
import { skaterDebugRef } from './skaterDebugState';
import { hop, overBoards, readShot, shooterBody, skating, tap } from './skating';
import { BLADE_MAT, bladeGeoL, bladeGeoR, makeHockeyStick, STICK_SPEC } from './stick';

/** Low draws every player in one plain material. */
const partMat = (shaped: boolean, n: PartName) => (!shaped ? LOW_MAT : n === 'head' ? GOALIE_MASK_MAT : GOALIE_GEAR_MAT);

/** The goalie's sculpted gear, sized and placed from the sim snapshot. */
export function Goalie() {
  const shaped = useStore((s) => s.settings.quality) !== 'low';
  const gear = useStore((s) => s.settings.gear);
  const teamColors = useStore((s) => s.teamColors);
  const body = useHuman(shaped);
  const colors = useMemo(() => {
    const base = { ...gearColors(gear), open: !!body };
    return teamColors ? { ...base, jersey: teamColors.your.base, trim: teamColors.your.trim } : base;
  }, [gear, teamColors, body]);
  // Shapes rebuilt in the design's colours (the old design's are disposed).
  const shapes = useMemo(() => gearShapes(colors), [colors]); // useFrame below always runs the latest closure
  const links = useMemo(() => makeGoalieLinks(shapes.links, partMat(shaped, 'torso')), [shapes, shaped]);
  const refs = useRef<(THREE.Mesh | null)[]>(Array.from({ length: PART_COUNT }, () => null));
  const suit = useRef<GoalieSuit>(undefined);
  useEffect(() => {
    if (!body) return;
    const worn = suit.current = wearGoalie(links, body, { base: colors.jersey, trim: colors.trim, accent: teamColors?.your.accent ?? colors.accent, num: 35 }, LOOK.human.goalies[0]!);
    return () => { suit.current = undefined; worn.off(); };
  }, [links, body, colors, teamColors]);
  useFrame(() => {
    const v = session.view;
    const yaw = Math.PI + v[S_GOALIE + 2];
    const st = useStore.getState();
    const creaseLive = !st.replayActive && st.settings.liveCamera === 'crease';
    const lift = session.gone ? overBoards(v[S_GOALIE + 1]) : 0;
    const firstPerson = !onMenuCam(st) && !session.gone && ((!st.replayActive && !creaseLive) || (st.replayActive && st.camera === 'goalie'));
    const right = v[S_CATCHES_RIGHT] === 1;
    for (let i = 0; i < PART_COUNT; i++) {
      const m = refs.current[i];
      if (!m) continue;
      const o = S_PARTS + i * 6;
      toThree(v[o], v[o + 1], v[o + 2] + lift, m.position);
      m.rotation.y = yaw;
      m.scale.set(2 * v[o + 3], 2 * v[o + 5], 2 * v[o + 4]);
      // Pads swap to the lying variant when the lateral half extent exceeds the vertical (butterfly).
      // One pad mesh serves both legs: the right one is mirrored.
      if (i < 2) {
        m.geometry = v[o + 4] > v[o + 5] ? shapes.lyingPad : shapes.parts.padL;
        if (i === 1) m.scale.z = -m.scale.z;
      } else if (right && i >= GLOVE) m.scale.z = -m.scale.z; // glove, blocker and stick for the other hand
      // First person hides head & torso; Crease POV and replays render the full solid goalie body.
      if (i === HEAD || i === TORSO) {
        m.visible = !firstPerson && !(i === TORSO && suit.current);
        m.castShadow = !firstPerson;
      }
    }
    // Sleeves, pants and stick shaft join the parts, in the goalie's own frame.
    toThree(v[S_GOALIE], v[S_GOALIE + 1], lift, links.group.position);
    links.group.rotation.y = yaw;
    const cy = Math.cos(yaw), sy = Math.sin(yaw);
    for (let i = 0; i < PART_COUNT; i++) {
      const o = S_PARTS + i * 6, k = i * 6, dx = v[o] - v[S_GOALIE], dz = v[S_GOALIE + 1] - v[o + 1];
      links.parts[k] = dx * cy - dz * sy; links.parts[k + 1] = v[o + 2]; links.parts[k + 2] = dx * sy + dz * cy;
      links.parts[k + 3] = v[o + 3]; links.parts[k + 4] = v[o + 5]; links.parts[k + 5] = v[o + 4];
    }
    links.catchesRight = right;
    links.place();
    // First person (live POV & 1-Goalie replay): hide arms and neck/collar so no floating peg-sleeves or collar clip the view.
    for (let i = 0; i < links.arms.length; i++) links.arms[i]!.visible = !firstPerson;
    links.body[2]!.visible = !firstPerson;
    if (suit.current) suit.current.jersey.visible = suit.current.face.visible = !firstPerson;
  });
  return (
    <group>
      {PART_NAMES.map((n, i) => (
        <mesh key={n} ref={(el) => { refs.current[i] = el; }} geometry={shapes.parts[n]} material={partMat(shaped, n)} castShadow receiveShadow />
      ))}
      <primitive object={links.group} />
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

const SHAFT = new THREE.MeshStandardMaterial({ color: '#1b1f27', roughness: 0.38, metalness: 0.25 });
// Shooter: built in its own frame (X forward, Y up, Z to its right).
const { carryForward, carryLateral } = DEFAULT_CONFIG.shooter;
const STICK_DOWN = new THREE.Vector3(0, -1, 0);

export function Shooter() {
  const root = useRef<THREE.Group>(null);
  const shaped = useStore((s) => s.settings.quality) !== 'low';
  const teamColors = useStore((s) => s.teamColors);
  const attackBase = teamColors?.opp.base ?? LOOK.figure.attack;
  const attackTrim = teamColors?.opp.trim;
  const attackAcc = teamColors?.opp.accent;
  const skate = useMemo(() => ({
    rig: makeRig(attackBase, shaped ? FABRIC_MAT : LOW_MAT, 'shooter', attackTrim, attackAcc),
    stick: makeHockeyStick(),
    showcasePhase: 0,
  }), [shaped, attackBase, attackTrim, attackAcc]);
  const tmp = useMemo(() => ({
    topHand: new THREE.Vector3(), botHand: new THREE.Vector3(),
    heel: new THREE.Vector3(), butt: new THREE.Vector3(), dir: new THREE.Vector3(), q: new THREE.Quaternion(),
    pocket: new THREE.Vector3(), pocketOff: new THREE.Vector3(), heelOff: new THREE.Vector3(),
  }), []);

  const body = useHuman(shaped);
  useEffect(() => (body
    ? wearHuman(skate.rig, body, { base: attackBase, trim: attackTrim ?? trimFor(attackBase), accent: attackAcc ?? accentFor(attackBase), num: 9 }, LOOK.human.people[0]!)
    : undefined), [skate, body, attackBase, attackTrim, attackAcc]);

  useEffect(() => {
    skaterDebugRef.rig = skate.rig;
    skaterDebugRef.stick = skate.stick;
    return () => {
      skate.stick.dispose();
      if (skaterDebugRef.rig === skate.rig) skaterDebugRef.rig = null;
      if (skaterDebugRef.stick === skate.stick) skaterDebugRef.stick = null;
    };
  }, [skate]);

  useFrame((state) => {
    const v = session.view;
    const g = root.current;
    if (!g) return;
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
    setDetail(skate.rig, state.camera.position.distanceTo(g.position) > LOOK.detail.farFt);
    g.rotation.y = Math.atan2(fs, fc);

    // 4-phase shot (load, drive, release, follow through) for the stick. The body's part is already in the skating pose.
    const maxFlex = type === 2 ? 1.0 : type === 1 ? 0.85 : 0.62;
    const liftMax = type === 2 ? -1.45 : type === 1 ? -0.62 : -0.28;
    const dragMax = type === 2 ? -0.18 : type === 1 ? -0.32 : -0.68;
    const { load, drive, follow, flex: bend } = readShot(v), flex = bend * maxFlex;
    let pose = skating[0]!.drawn;

    const { rig, stick } = skate, ctrl = skating[0]!.ctrl;
    // The puck replay camera sits on the blade, which would fill the view.
    const st = useStore.getState();
    stick.root.visible = !(st.replayActive && st.camera === 'puck');
    const sim = session.sim, tick = sim ? sim.tick : 0;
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

    const mood = v[S_MOOD], cheer = Math.max(0, mood), P = LOOK.party;
    g.position.y = hop(0, mood) + overBoards(by);
    applyPose(rig, pose);
    if (mood !== 0) applyMood(rig, pose, mood);
    noteBlades(0, rig);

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
    const lpCarrier = phase === 3 && sim ? puckCarrier(sim) : -1;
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
    if (cheer > 0) { // the stick goes up in the top hand
      const len = stick.pocketLocal.length();
      tmp.butt.lerp(tmp.topHand.set(P.hand.x, P.hand.y - 0.3, -hand * P.hand.z), cheer);
      tmp.pocket.lerp(tmp.topHand.set(P.hand.x + P.stickTilt * len, P.hand.y - 0.3 + len * 0.95, -hand * P.hand.z), cheer);
    }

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
    if (cheer > 0) {
      const down = tap(0, mood);
      tmp.dir.set(P.hand.x + (P.tap.x - P.hand.x) * down, P.hand.y + (P.tap.y - P.hand.y) * down, hand * P.hand.z * (1 - down * 0.6));
      tmp.botHand.lerp(g.localToWorld(tmp.dir), cheer);
    }
    rig.torso.worldToLocal(tmp.botHand);

    solveArmIK(rig, topArmIdx, tmp.topHand);
    solveArmIK(rig, botArmIdx, tmp.botHand);
    if (rig.human) {
      gripStick(rig, topArmIdx, tmp.dir.copy(tmp.botHand).sub(tmp.topHand).normalize());
      if (cheer === 0) gripStick(rig, botArmIdx, tmp.dir);
      pressCloth(rig, tmp.topHand, tmp.botHand);
    }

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

  return (
    <group ref={root}>
      <primitive object={skate.rig.root} />
      <primitive object={skate.stick.root} />
    </group>
  );
}

// Other skaters (screen, tip, passer, defender): sticks reach to a blade point.
const UP = new THREE.Vector3(0, 1, 0);

function Skater({ slot }: { slot: number }) {
  const root = useRef<THREE.Group>(null);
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
  const walk = useMemo(() => ({
    role: 0,
    rig: makeRig(oppBase, shaped ? FABRIC_MAT : LOW_MAT, 'skater', oppTrim, oppAcc, NUMBERS[slot % NUMBERS.length]),
  }), [shaped, slot, oppBase, oppTrim, oppAcc]);
  const figs = useMemo(() => {
    const kit = (base: string, trim?: string, acc?: string) => ({
      torso: torsoGeometry(base, trim, acc), number: numberGeometry(NUMBERS[slot % NUMBERS.length]!, base, trim, acc), shell: helmetShellGeometry(base),
      upper: upperArmGeometry(base, trim), fore: forearmGeometry(base, acc), thigh: thighGeometry(base), shin: shinGeometry(base, trim, acc),
    });
    return { attack: kit(oppBase, oppTrim, oppAcc), defend: kit(yourBase, yourTrim, yourAcc) };
  }, [slot, oppBase, oppTrim, oppAcc, yourBase, yourTrim, yourAcc]);
  const kits = useMemo(() => {
    const kit = (base: string, trim?: string, accent?: string) => ({ base, trim: trim ?? trimFor(base), accent: accent ?? accentFor(base), num: NUMBERS[slot % NUMBERS.length]! });
    return { attack: kit(oppBase, oppTrim, oppAcc), defend: kit(yourBase, yourTrim, yourAcc) };
  }, [slot, oppBase, oppTrim, oppAcc, yourBase, yourTrim, yourAcc]);
  const body = useHuman(shaped);
  useEffect(() => {
    if (!body) return;
    walk.role = 0; // dressed for its side on the next frame
    return wearHuman(walk.rig, body, kits.attack, LOOK.human.people[(slot + 1) % LOOK.human.people.length]!);
  }, [walk, body, slot, kits]);
  // Reset cached role whenever team jersey kits change so skaters immediately re-apply updated geometries.
  useEffect(() => {
    walk.role = 0;
  }, [figs, walk]);
  const tmp = useMemo(() => ({
    hands: new THREE.Vector3(), botHand: new THREE.Vector3(), tip: new THREE.Vector3(), dir: new THREE.Vector3(), local: new THREE.Vector3(), grip: new THREE.Vector3(), shaft: new THREE.Vector3(),
  }), []);
  useFrame((state) => {
    const v = session.view;
    const o = S_SKATERS + slot * SKATER_FIELDS;
    const role = v[o + 4];
    const g = root.current, st = stick.current, bl = blade.current, rig = walk.rig, j = rig.torsoMesh;
    if (!g || !st || !bl) return;
    const on = role !== 0;
    g.visible = on; st.visible = on; bl.visible = on;
    if (!on) return;
    const pose = skating[slot + 1]!.drawn;
    const fc = v[o + 2], fs = v[o + 3];
    toThree(v[o], v[o + 1], 0, g.position);
    setDetail(rig, state.camera.position.distanceTo(g.position) > LOOK.detail.farFt);
    g.rotation.y = Math.atan2(fs, fc);
    if (walk.role !== role) { // swap geometry only when the role changes
      walk.role = role;
      const set = role === 4 ? figs.defend : figs.attack;
      j.geometry = set.torso;
      rig.armL.upperMesh.geometry = rig.armR.upperMesh.geometry = set.upper;
      rig.armL.forearmMesh.geometry = rig.armR.forearmMesh.geometry = set.fore;
      rig.numberMesh.geometry = set.number;
      rig.shellMesh.geometry = set.shell;
      rig.legL.thighMesh.geometry = rig.legR.thighMesh.geometry = set.thigh;
      rig.legL.shinMesh.geometry = rig.legR.shinMesh.geometry = set.shin;
      rig.human?.dress(role === 4 ? kits.defend : kits.attack);
    }
    const mood = v[S_MOOD + 1 + slot], cheer = Math.max(0, mood), P = LOOK.party;
    g.position.y = hop(slot + 1, mood) + overBoards(v[o + 1]);
    applyPose(rig, pose);
    if (mood !== 0) applyMood(rig, pose, mood);
    noteBlades(slot + 1, rig);
    // Stick: from the top hand (in front of the chest) to the blade heel, offset so the mid-blade pocket
    // sits directly on the target puck/blade point (v[o+6..o+8]) with zero visual gap.
    const anim = v[o + 5]!;
    const handSign = slot % 2 === 0 ? 1 : -1;
    toThree(v[o] + fc * (0.65 + 0.22 * anim), v[o + 1] + fs * (0.65 + 0.22 * anim), 2.95 + 0.18 * anim, tmp.hands);
    if (rig.human) { // in front of the chest, not in it
      rig.torso.worldToLocal(tmp.hands);
      tmp.hands.x = Math.max(tmp.hands.x, LOOK.human.reach);
      rig.torso.localToWorld(tmp.hands);
    }
    toThree(v[o + 6] + fc * 0.45 * anim, v[o + 7] + fs * 0.45 * anim, Math.max(0.03, v[o + 8] + 0.95 * anim), tmp.tip);
    const bladeRotY = g.rotation.y + (handSign > 0 ? Math.PI / 2 : -Math.PI / 2) + handSign * 0.35 * anim;
    const pocketOff = STICK_SPEC.bladeLen * 0.45;
    // Blade local +X runs in Three.js world (cos(bladeRotY), 0, -sin(bladeRotY)); shift heel back by pocketOff.
    tmp.tip.x -= Math.cos(bladeRotY) * pocketOff;
    tmp.tip.z += Math.sin(bladeRotY) * pocketOff;
    if (cheer > 0) { // the stick goes up in the top hand
      tmp.dir.subVectors(tmp.tip, tmp.hands);
      const len = tmp.dir.length();
      g.localToWorld(tmp.local.set(P.hand.x, P.hand.y - 0.3, -P.hand.z));
      tmp.hands.lerp(tmp.local, cheer);
      g.localToWorld(tmp.local.set(P.hand.x + P.stickTilt * len, P.hand.y - 0.3 + len * 0.95, -P.hand.z));
      tmp.tip.lerp(tmp.local, cheer);
    }
    tmp.dir.subVectors(tmp.tip, tmp.hands);
    const len = tmp.dir.length();
    // Top hand at butt end, bottom hand ~35% down the shaft solved via 2-bone arm IK.
    rig.torso.worldToLocal(tmp.local.copy(tmp.hands));
    solveArmIK(rig, 0, tmp.local);
    tmp.botHand.copy(tmp.hands).lerp(tmp.tip, rig.human ? LOOK.human.lowHand : 0.35);
    if (cheer > 0) {
      const down = tap(slot + 1, mood);
      tmp.local.set(P.hand.x + (P.tap.x - P.hand.x) * down, P.hand.y + (P.tap.y - P.hand.y) * down, P.hand.z * (1 - down * 0.6));
      tmp.botHand.lerp(g.localToWorld(tmp.local), cheer);
    }
    rig.torso.worldToLocal(tmp.local.copy(tmp.botHand));
    solveArmIK(rig, 1, tmp.local);
    if (rig.human) {
      rig.torso.worldToLocal(tmp.grip.copy(tmp.hands));
      tmp.shaft.subVectors(tmp.local, tmp.grip).normalize();
      gripStick(rig, 0, tmp.shaft);
      if (cheer <= 0) gripStick(rig, 1, tmp.shaft);
      pressCloth(rig, tmp.grip, tmp.local);
    }
    st.position.addVectors(tmp.hands, tmp.tip).multiplyScalar(0.5);
    st.scale.set(1, len, 1);
    st.quaternion.setFromUnitVectors(UP, tmp.dir.normalize());
    bl.position.copy(tmp.tip);
    bl.rotation.y = bladeRotY;
  });
  return (
    <>
      <group ref={root}><primitive object={walk.rig.root} /></group>
      <mesh ref={stick} castShadow>
        <boxGeometry args={[0.09, 1, 0.062]} />
        <primitive object={SHAFT} attach="material" />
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
