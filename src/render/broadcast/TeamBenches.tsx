import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { RINK } from '../../sim/config';
import { S_PUCK } from '../../sim/snapshot';
import { session } from '../../ui/session';
import { useStore } from '../../ui/store';
import { prefersReducedMotion } from '../feedbackConfig';
import { feedbackState } from '../feedbackState';
import { box, lathe, merge } from '../gear';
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

/** Build one seated/leaning reserve hockey player geometry (torso, arms, pants, helmet, visor, upright stick). */
function makeBenchPlayerGeometry(jerseyHex: string, trimHex: string, isBackupGoalie: boolean): THREE.BufferGeometry {
  const helmet = isBackupGoalie ? trimHex : '#141923';
  const head = new THREE.SphereGeometry(0.38, 10, 8);
  head.translate(0, 4.35, 0.06);
  const shell = new THREE.SphereGeometry(0.41, 10, 6, 0, Math.PI * 2, 0, Math.PI * 0.6);
  shell.translate(0, 4.42, 0.04);
  const stick = new THREE.CylinderGeometry(0.045, 0.045, 4.4, 6);
  stick.translate(0.54, 2.3, 0.42);
  stick.rotateZ(-0.08);

  return merge([
    // Seated thighs / hockey pants
    box(1.15, 0.65, 1.05, 0, 1.85, 0.25, '#191e27', 0.06),
    // Jersey torso + shoulder pads
    lathe(
      [[0.52, 2.05], [0.58, 2.85], [0.68, 3.65], [0.54, 3.92], [0.22, 4.02]],
      0, 0, 0, jerseyHex, 0.78, 1.15, 12,
    ),
    // Chest / shoulder stripe accent
    box(1.22, 0.24, 0.88, 0, 3.52, 0, trimHex, 0.04),
    // Arms resting forward toward dasher rail + hockey gloves
    box(0.32, 1.15, 0.34, -0.68, 3.1, 0.22, jerseyHex, 0.06),
    box(0.32, 1.15, 0.34, 0.68, 3.1, 0.22, jerseyHex, 0.06),
    box(0.30, 0.34, 0.36, -0.64, 2.48, 0.42, '#1c222d', 0.05),
    box(0.30, 0.34, 0.36, 0.64, 2.48, 0.42, '#1c222d', 0.05),
    // Head + helmet shell
    { g: head, color: '#e3b899' },
    { g: shell, color: helmet },
    // Upright hockey stick leaning along the dasher rail
    { g: stick, color: isBackupGoalie ? trimHex : '#1b2029' },
  ]);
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
  const homeTrim = teamColors?.your.trim ?? '#38bdf8';
  const awayBase = teamColors?.opp.base ?? LOOK.figure.attack;
  const awayTrim = teamColors?.opp.trim ?? '#eef2f6';

  const geos = useMemo(() => {
    const homeSkater = makeBenchPlayerGeometry(homeBase, homeTrim, false);
    const homeGoalie = makeBenchPlayerGeometry(homeBase, homeTrim, true);
    const awaySkater = makeBenchPlayerGeometry(awayBase, awayTrim, false);
    const awayGoalie = makeBenchPlayerGeometry(awayBase, awayTrim, true);
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.72, metalness: 0.06 });
    const benchMat = new THREE.MeshStandardMaterial({ color: '#1b222c', roughness: 0.78, metalness: 0.12 });
    const railMat = new THREE.MeshStandardMaterial({ color: '#2b3442', roughness: 0.55, metalness: 0.2 });
    const glassMat = new THREE.MeshPhysicalMaterial({
      color: '#cfe8ff', transparent: true, opacity: 0.22,
      roughness: 0.08, metalness: 0.05, depthWrite: false, side: THREE.DoubleSide,
    });
    return { homeSkater, homeGoalie, awaySkater, awayGoalie, mat, benchMat, railMat, glassMat };
  }, [homeBase, homeTrim, awayBase, awayTrim]);

  useEffect(() => () => {
    geos.homeSkater.dispose();
    geos.homeGoalie.dispose();
    geos.awaySkater.dispose();
    geos.awayGoalie.dispose();
    geos.mat.dispose();
    geos.benchMat.dispose();
    geos.railMat.dispose();
    geos.glassMat.dispose();
  }, [geos]);

  useFrame((state) => {
    const t = state.clock.elapsedTime;
    const reduced = prefersReducedMotion();
    const otWinner = session.otActive ? useStore.getState().ot?.winner : null;
    const isGoal = feedbackState.kind === 'goal' || !!otWinner;
    const scorer = otWinner ?? feedbackState.scoringTeam;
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
            material={geos.mat}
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
            material={geos.mat}
          />
        ))}
      </group>
    </group>
  );
}
