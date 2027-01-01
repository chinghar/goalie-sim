import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { RINK } from '../../sim/config';
import { S_PUCK } from '../../sim/snapshot';
import { session } from '../../ui/session';
import { useStore } from '../../ui/store';
import { prefersReducedMotion } from '../feedbackConfig';
import { feedbackState } from '../feedbackState';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { forearmGeometry, helmetGeometry, helmetShellGeometry, shinGeometry, thighGeometry, torsoGeometry, upperArmGeometry } from '../figure';
import { coarsen } from '../gear';
import { FABRIC_MAT } from '../materials';
import { LOOK } from '../look';

/**
 * Authentic NHL player bench layout along the far sideline (z = -RINK.halfWidth, outside the boards):
 * - Home bench sits on the home defending side (+X: x ∈ [4, 29])
 * - Away bench sits on the away defending side (-X: x ∈ [-29, -4])
 * - Center-ice partition separates both benches (x ∈ [-4, 4])
 */
export const BENCH_LAYOUT = {
  zFront: -(RINK.halfWidth + 0.85), // strictly behind the dasher wall (-43.35)
  zSeat: -(RINK.halfWidth + 2.35),  // reserve player seating line (-44.85)
  zBack: -(RINK.halfWidth + 4.4),   // rear acrylic glass & bench wall (-46.9)
  homeX: [6.2, 9.4, 12.6, 15.8, 19.0, 22.2, 25.4, 28.4] as const,
  awayX: [-28.4, -25.4, -22.2, -19.0, -15.8, -12.6, -9.4, -6.2] as const,
} as const;

/** One seated reserve, built from the same sculpted pieces as the players on the ice. Faces the rink (+Z). */
function makeBenchPlayerGeometry(jersey: string, trim: string, isBackupGoalie: boolean): THREE.BufferGeometry {
  const out: THREE.BufferGeometry[] = [];
  const add = (g: THREE.BufferGeometry, x: number, y: number, z: number, tilt = 0) => { const c = g.clone(); c.userData = {}; c.rotateZ(tilt); c.translate(x, y, z); out.push(c); };
  const y = 3.35; // torso origin above the ice: bench floors are raised
  add(torsoGeometry(jersey, trim), 0, y, 0, -0.16);
  add(helmetGeometry(), 0.24, y + 1.38, 0, -0.05);
  add(helmetShellGeometry(isBackupGoalie ? trim : jersey), 0.24, y + 1.38, 0, -0.05);
  for (const s of [-1, 1]) {
    add(thighGeometry(jersey), 0.02, y - 0.8, s * 0.27, 1.45);
    add(shinGeometry(jersey, trim), 1.24, y - 0.65, s * 0.29, 0.08);
    add(upperArmGeometry(jersey, trim), 0.1, y + 0.66, s * 0.6, 0.55);
    add(forearmGeometry(jersey), 0.5, y + 0.02, s * 0.58, 1.35);
  }
  const full = mergeGeometries(out);
  for (const c of out) c.dispose();
  const g = coarsen(full, 0.075); // always seen from across the boards
  full.dispose();
  g.rotateY(-Math.PI / 2);
  return g;
}

/**
 * Home and Away NHL player benches with seated reserve skaters & backup goalies.
 * Players wear their exact active team jerseys, track the puck subtly, and stand/celebrate when their team scores.
 */
export function TeamBenches() {
  const teamColors = useStore((s) => s.teamColors);
  const homeGroupRef = useRef<THREE.Group>(null);
  const awayGroupRef = useRef<THREE.Group>(null);

  // Match the exact on-ice jerseys: your team defends +89 (Home bench), opp attacks +89 (Away bench).
  const homeBase = teamColors?.your.base ?? LOOK.figure.defend;
  const homeTrim = teamColors?.your.trim ?? '#1e3a6e';
  const awayBase = teamColors?.opp.base ?? LOOK.figure.attack;
  const awayTrim = teamColors?.opp.trim ?? '#eef2f6';

  const geos = useMemo(() => {
    const homeSkater = makeBenchPlayerGeometry(homeBase, homeTrim, false);
    const homeGoalie = makeBenchPlayerGeometry(homeBase, homeTrim, true);
    const awaySkater = makeBenchPlayerGeometry(awayBase, awayTrim, false);
    const awayGoalie = makeBenchPlayerGeometry(awayBase, awayTrim, true);
    const benchMat = new THREE.MeshStandardMaterial({ color: '#1b222c', roughness: 0.78, metalness: 0.12 });
    const railMat = new THREE.MeshStandardMaterial({ color: '#2b3442', roughness: 0.55, metalness: 0.2 });
    const glassMat = new THREE.MeshPhysicalMaterial({
      color: '#cfe8ff', transparent: true, opacity: 0.08,
      roughness: 0.08, metalness: 0.05, depthWrite: false, side: THREE.DoubleSide,
    });
    return { homeSkater, homeGoalie, awaySkater, awayGoalie, benchMat, railMat, glassMat };
  }, [homeBase, homeTrim, awayBase, awayTrim]);

  useEffect(() => () => {
    geos.homeSkater.dispose();
    geos.homeGoalie.dispose();
    geos.awaySkater.dispose();
    geos.awayGoalie.dispose();
    geos.benchMat.dispose();
    geos.railMat.dispose();
    geos.glassMat.dispose();
  }, [geos]);

  useFrame((state) => {
    const t = state.clock.elapsedTime;
    const reduced = prefersReducedMotion();
    const end = session.sim?.playOn?.bench;
    const otWinner = session.otActive ? useStore.getState().ot?.winner : end?.party ? (end.won < 0 ? 'home' : 'away') : null;
    const isGoal = feedbackState.kind === 'goal' || !!otWinner;
    // Crowd reactions go by the arena's home team; the first bench is always the player's.
    const scorer = otWinner ?? (useStore.getState().teamColors?.your.isWhite && feedbackState.scoringTeam ? (feedbackState.scoringTeam === 'home' ? 'away' : 'home') : feedbackState.scoringTeam);
    const puckX = session.view[S_PUCK] ?? 0;

    const animateBench = (group: THREE.Group | null, team: 'home' | 'away') => {
      if (!group) return;
      const celebrating = isGoal && scorer === team && !reduced && !session.paused;
      const children = group.children;
      for (let i = 0; i < children.length; i++) {
        const ch = children[i]!;
        const ph = i * 1.13 + (team === 'home' ? 0 : 3.1);
        const targetYaw = Math.max(-0.38, Math.min(0.38, (puckX - ch.position.x) * 0.008));
        ch.rotation.y += (targetYaw - ch.rotation.y) * 0.08;
        if (celebrating) {
          ch.position.y = 0.72 + Math.abs(Math.sin(t * 9.5 + ph)) * 0.42;
        } else {
          const idle = reduced ? 0 : Math.sin(t * 1.4 + ph) * 0.04;
          ch.position.y += (idle - ch.position.y) * 0.14;
        }
      }
    };

    animateBench(homeGroupRef.current, 'home');
    animateBench(awayGroupRef.current, 'away');
  });

  const { zFront, zSeat, zBack, homeX, awayX } = BENCH_LAYOUT;
  const benchDepth = Math.abs(zBack - zFront);
  const benchMidZ = (zFront + zBack) * 0.5;

  return (
    <group>
      {/* Bench enclosure: dark floor, seating rail, center-ice divider, and rear acrylic glass */}
      {([17.3, -17.3] as const).map((bx, idx) => (
        <group key={`benchBox${idx}`} position={[bx, 0, benchMidZ]}>
          {/* Rubber floor */}
          <mesh position={[0, 0.08, 0]} material={geos.benchMat}>
            <boxGeometry args={[26.2, 0.16, benchDepth]} />
          </mesh>
          {/* Seated bench plank */}
          <mesh position={[0, 1.55, -0.55]} material={geos.railMat}>
            <boxGeometry args={[25.8, 0.22, 1.25]} />
          </mesh>
          {/* Rear bench backing wall */}
          <mesh position={[0, 1.9, -benchDepth * 0.5 + 0.15]} material={geos.benchMat}>
            <boxGeometry args={[26.2, 3.8, 0.3]} />
          </mesh>
          {/* Rear bench glass partition */}
          <mesh position={[0, 5.7, -benchDepth * 0.5 + 0.15]} material={geos.glassMat} renderOrder={2}>
            <planeGeometry args={[26.0, 3.8]} />
          </mesh>
        </group>
      ))}
      {/* Center-ice divider partition between Home & Away benches */}
      <mesh position={[0, 2.2, benchMidZ]} material={geos.railMat}>
        <boxGeometry args={[1.6, 4.4, benchDepth]} />
      </mesh>

      {/* Home reserve players (+X defending side) */}
      <group ref={homeGroupRef}>
        {homeX.map((x, i) => (
          <mesh
            key={`hb${i}`}
            position={[x, 0, zSeat]}
            geometry={i === homeX.length - 1 ? geos.homeGoalie : geos.homeSkater}
            material={FABRIC_MAT}
          />
        ))}
      </group>

      {/* Away reserve players (-X defending side) */}
      <group ref={awayGroupRef}>
        {awayX.map((x, i) => (
          <mesh
            key={`ab${i}`}
            position={[x, 0, zSeat]}
            geometry={i === 0 ? geos.awayGoalie : geos.awaySkater}
            material={FABRIC_MAT}
          />
        ))}
      </group>
    </group>
  );
}
