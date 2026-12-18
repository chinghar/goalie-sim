import { useFrame } from '@react-three/fiber';
import { useMemo, useRef } from 'react';
import * as THREE from 'three';
import { DEFAULT_CONFIG, HEAD, PART_COUNT, TORSO, PART_NAMES, PUCK, type PartName } from '../sim/config';
import { MAX_SKATERS, S_GOALIE, S_PARTS, S_PUCK, S_PUCK_TILT, S_SHOOTER, S_SKATERS, SKATER_FIELDS } from '../sim/snapshot';
import { session } from '../ui/session';
import { useStore } from '../ui/store';
import { toThree } from './coords';
import { armGeometry, helmetGeometry, legGeometry, torsoGeometry } from './figure';
import { gearGeometry, lyingPadGeometry } from './gear';
import { LOOK } from './look';
import { legSwing, newStride, stepStride } from './stride';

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
const PART_MAT: Record<PartName, THREE.Material> = {
  padL: PAD, padR: PAD, torso: JERSEY, head: MASK, glove: TRIM, blocker: PAD, blade: STICK, paddle: STICK,
};

/** Goalie parts as boxes, sized and placed from the sim snapshot. */
const padUpright = gearGeometry('padL');
const padLying = lyingPadGeometry();

export function Goalie() {
  const shaped = useStore((s) => s.settings.quality) !== 'low';
  const refs = useRef<(THREE.Mesh | null)[]>(Array.from({ length: PART_COUNT }, () => null));
  useFrame(() => {
    const v = session.view;
    const yaw = Math.PI + v[S_GOALIE + 2];
    const st = useStore.getState();
    const shapedNow = st.settings.quality !== 'low';
    const firstPerson = !st.replayActive || st.camera === 'goalie';
    for (let i = 0; i < PART_COUNT; i++) {
      const m = refs.current[i];
      if (!m) continue;
      const o = S_PARTS + i * 6;
      toThree(v[o], v[o + 1], v[o + 2], m.position);
      m.rotation.y = yaw;
      m.scale.set(2 * v[o + 3], 2 * v[o + 5], 2 * v[o + 4]);
      // Pads swap to the lying variant when the lateral half extent exceeds the vertical (butterfly).
      if (shapedNow && i < 2) m.geometry = v[o + 4] > v[o + 5] ? padLying : padUpright;
      // In first person the head and torso are hidden, so looking down shows the pads.
      if (i === HEAD || i === TORSO) m.visible = !firstPerson;
    }
  });
  return (
    <group>
      {PART_NAMES.map((n, i) => (
        <mesh key={n} ref={(el) => { refs.current[i] = el; }} geometry={shaped ? gearGeometry(n) : unitBox}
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
const puckMat = new THREE.MeshStandardMaterial({ color: '#050505', roughness: 0.6 });

export function Puck() {
  const ref = useRef<THREE.Mesh>(null);
  useFrame(() => {
    const v = session.view;
    const m = ref.current;
    if (!m) return;
    toThree(v[S_PUCK], v[S_PUCK + 1], v[S_PUCK + 2], m.position);
    // Wobble tilt (zero for a clean puck).
    m.rotation.set(v[S_PUCK_TILT], 0, v[S_PUCK_TILT + 1]);
  });
  return <mesh ref={ref} geometry={puckGeo} material={puckMat} castShadow />;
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
/** Static arm pose: pivot at the shoulder, hanging toward the hands (a fixed point in the torso frame). */
function armQuats(shoulderX: number, shoulderY: number, handX: number, handY: number) {
  return [-1, 1].map((side) => new THREE.Quaternion().setFromUnitVectors(
    DOWN, new THREE.Vector3(handX - shoulderX, handY - shoulderY, -side * ARM_Z).normalize()));
}
const ARM_Z = 0.62, ARM_REACH = 1.42; // shoulder offset from the spine, shoulder-to-glove length
const ARM_SCALE = Math.hypot(0.53, 1.3, ARM_Z) / ARM_REACH; // skater shoulder to stick hands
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
  const armL = useRef<THREE.Mesh>(null);
  const armR = useRef<THREE.Mesh>(null);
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
    if (!g || !torso.current || !swing.current || !aim.current || !shaft.current || !blade.current || !legL.current || !legR.current) return;
    const fc = v[S_SHOOTER + 2], fs = v[S_SHOOTER + 3];
    const phase = v[S_SHOOTER + 4], prog = v[S_SHOOTER + 5];
    const hand = v[S_SHOOTER + 6];
    const backhand = v[S_SHOOTER + 7] === 3;
    const type = v[S_SHOOTER + 7];
    const ps = backhand ? -hand : hand; // side the puck is carried on
    // Body: puck carry point minus the carry offset. Right of facing (fc, fs) is (fs, -fc).
    const bx = v[S_SHOOTER] - fc * carryForward - fs * ps * carryLateral;
    const by = v[S_SHOOTER + 1] + fc * ps * carryLateral;
    const cycle = stepStride(stride, bx, by);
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

    // Stride while skating in (a one-timer shooter stands and waits for the pass).
    const skating = phase === 1 && v[S_SHOOTER + 8] === 1;
    const swingLeg = shaped ? (skating ? legSwing(cycle) : 0) : (skating ? Math.sin(prog * 14) * 0.35 : 0);
    legL.current.rotation.z = swingLeg;
    legR.current.rotation.z = -swingLeg;

    // Arms reach the stick's hand points (top hand at the grip, lower hand 1 ft down the shaft).
    if (shaped && armL.current && armR.current) {
      for (let k = 0; k < 2; k++) {
        const side = k === 0 ? -1 : 1;
        const arm = k === 0 ? armL.current : armR.current;
        tmp.hand.set(0, 0, hand * HANDS_LAT);
        if (side !== hand) tmp.hand.addScaledVector(tmp.down.set(0, -1, 0).applyQuaternion(r.q), 1);
        tmp.hand.applyQuaternion(swing.current.quaternion).add(swing.current.position);
        tmp.dir.set(tmp.hand.x - 0.3, tmp.hand.y - 4.25, tmp.hand.z - side * ARM_Z);
        const len = tmp.dir.length();
        arm.quaternion.setFromUnitVectors(DOWN, tmp.dir.divideScalar(len));
        arm.scale.y = len / ARM_REACH;
      }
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
    const red = LOOK.figure.attack;
    return (
      <group ref={root}>
        <mesh ref={legL} position={[0, 2.6, -0.35]} geometry={legGeometry()} material={FIG_MAT} castShadow />
        <mesh ref={legR} position={[0, 2.6, 0.35]} geometry={legGeometry()} material={FIG_MAT} castShadow />
        <group ref={torso}>
          <mesh position={[0.1, 3.55, 0]} rotation-z={-0.25} geometry={torsoGeometry(red)} material={FIG_MAT} castShadow />
          <mesh position={[0.4, 4.85, 0]} geometry={helmetGeometry()} material={FIG_MAT} castShadow />
          <mesh ref={armL} position={[0.3, 4.25, -ARM_Z]} geometry={armGeometry(red)} material={FIG_MAT} castShadow />
          <mesh ref={armR} position={[0.3, 4.25, ARM_Z]} geometry={armGeometry(red)} material={FIG_MAT} castShadow />
          {sticks}
        </group>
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
  const legL = useRef<THREE.Mesh>(null);
  const legR = useRef<THREE.Mesh>(null);
  const armL = useRef<THREE.Mesh>(null);
  const armR = useRef<THREE.Mesh>(null);
  const shaped = useStore((s) => s.settings.quality) !== 'low';
  const walk = useMemo(() => ({ stride: newStride(), role: 0 }), []);
  const figs = useMemo(() => ({
    attack: { torso: torsoGeometry(LOOK.figure.attack), arm: armGeometry(LOOK.figure.attack) },
    defend: { torso: torsoGeometry(LOOK.figure.defend), arm: armGeometry(LOOK.figure.defend) },
  }), []);
  const armAim = useMemo(() => armQuats(0.17, 4.3, 0.7, 3.0), []);
  const tmp = useMemo(() => ({ hands: new THREE.Vector3(), tip: new THREE.Vector3(), dir: new THREE.Vector3() }), []);
  useFrame(() => {
    const v = session.view;
    const o = S_SKATERS + slot * SKATER_FIELDS;
    const role = v[o + 4];
    const g = root.current, st = stick.current, bl = blade.current, j = jersey.current;
    if (!g || !st || !bl || !j) return;
    const on = role !== 0;
    g.visible = on; st.visible = on; bl.visible = on;
    if (!on) return;
    const fc = v[o + 2], fs = v[o + 3];
    toThree(v[o], v[o + 1], 0, g.position);
    g.rotation.y = Math.atan2(fs, fc);
    if (shaped && legL.current && legR.current && armL.current && armR.current) {
      if (walk.role !== role) { // swap geometry only when the role changes
        walk.role = role;
        const set = role === 4 ? figs.defend : figs.attack;
        j.geometry = set.torso;
        armL.current.geometry = armR.current.geometry = set.arm;
      }
      // Legs swing with distance travelled and rest when the skater is not moving.
      const cycle = stepStride(walk.stride, v[o], v[o + 1]);
      const swingLeg = legSwing(cycle);
      legL.current.rotation.z = swingLeg;
      legR.current.rotation.z = -swingLeg;
    } else j.material = role === 4 ? DEFENDER : SH.jersey;
    // Stick: from the hands (in front of the chest) to the blade point.
    toThree(v[o] + fc * 0.7, v[o + 1] + fs * 0.7, 3.0, tmp.hands);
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
          <mesh ref={legL} position={[0, 2.6, -0.35]} geometry={legGeometry()} material={FIG_MAT} castShadow />
          <mesh ref={legR} position={[0, 2.6, 0.35]} geometry={legGeometry()} material={FIG_MAT} castShadow />
          <mesh ref={jersey} position={[0.05, 3.55, 0]} rotation-z={-0.15} geometry={torsoGeometry(LOOK.figure.attack)} material={FIG_MAT} castShadow />
          <mesh position={[0.2, 4.85, 0]} geometry={helmetGeometry()} material={FIG_MAT} castShadow />
          <mesh ref={armL} position={[0.17, 4.3, -ARM_Z]} quaternion={armAim[0]} scale={[1, ARM_SCALE, 1]} geometry={armGeometry(LOOK.figure.attack)} material={FIG_MAT} castShadow />
          <mesh ref={armR} position={[0.17, 4.3, ARM_Z]} quaternion={armAim[1]} scale={[1, ARM_SCALE, 1]} geometry={armGeometry(LOOK.figure.attack)} material={FIG_MAT} castShadow />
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
