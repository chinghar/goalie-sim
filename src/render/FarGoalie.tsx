import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { PART_NAMES, RINK, STANCES, type PartName } from '../sim/config';
import { S_PUCK } from '../sim/snapshot';
import { session } from '../ui/session';
import { useStore } from '../ui/store';
import { gearShapes } from './gear';
import { makeGoalieLinks } from './goalieLinks';
import { GOALIE_GEAR_MAT } from './materials';

const unitBox = new THREE.BoxGeometry(1, 1, 1);
const FAR_GOALIE_COLORS = {
  main: '#f3f5f8', trim: '#8f2430', accent: '#1d2430', mask: '#8f2430', jersey: '#8f2430', dark: '#2a2d33', stripes: true,
} as const;
const FAR_PAD = new THREE.MeshStandardMaterial({ color: '#f3f5f8', roughness: 0.55 });
const FAR_TRIM = new THREE.MeshStandardMaterial({ color: '#8f2430', roughness: 0.6 });
const FAR_JERSEY = new THREE.MeshStandardMaterial({ color: '#8f2430', roughness: 0.8 });
const FAR_MASK = new THREE.MeshStandardMaterial({ color: '#8f2430', roughness: 0.38, metalness: 0.2 });
const FAR_STICK = new THREE.MeshStandardMaterial({ color: '#2a2d33', roughness: 0.6 });
const FAR_MAT: Record<PartName, THREE.Material> = {
  padL: FAR_PAD, padR: FAR_PAD, torso: FAR_JERSEY, head: FAR_MASK, glove: FAR_TRIM, blocker: FAR_PAD, blade: FAR_STICK, paddle: FAR_STICK,
};

/** Opposing goalie stationed in the far crease (-goalLineX) watching play for full-rink broadcast realism. */
export function FarGoalie() {
  const shaped = useStore((s) => s.settings.quality) !== 'low';
  const teamColors = useStore((s) => s.teamColors);
  const colors = useMemo(() => (teamColors
    ? { ...FAR_GOALIE_COLORS, jersey: teamColors.opp.base, trim: teamColors.opp.trim, mask: teamColors.opp.trim }
    : FAR_GOALIE_COLORS), [teamColors]);
  const shapes = useMemo(() => (shaped ? gearShapes(colors, 'far') : null), [shaped, colors]);
  const links = useMemo(() => {
    if (!shapes) return null;
    const l = makeGoalieLinks(shapes.links, GOALIE_GEAR_MAT);
    PART_NAMES.forEach((n, i) => { const { c, e } = STANCES.standing[n]; l.parts.set([c[0], c[2], c[1], e[0], e[2], e[1]], i * 6); });
    l.place();
    return l;
  }, [shapes]);
  useEffect(() => {
    FAR_JERSEY.color.set(colors.jersey);
    FAR_TRIM.color.set(colors.trim);
    FAR_MASK.color.set(colors.mask);
  }, [colors]);
  const grp = useRef<THREE.Group>(null);
  const smoothZ = useRef(0);
  const smoothYaw = useRef(0);

  useFrame((_, dt) => {
    const g = grp.current;
    if (!g) return;
    const otG = session.otFarGoalie;
    if (otG.active) {
      g.position.set(otG.x, -otG.down * 0.65, -otG.y);
      g.rotation.y = otG.yaw;
      return;
    }
    const puckY = session.view[S_PUCK + 1] ?? 0;
    const targetZ = Math.max(-1.6, Math.min(1.6, -puckY * 0.04));
    const targetYaw = Math.max(-0.18, Math.min(0.18, puckY * 0.004));
    const a = 1 - Math.exp(-Math.min(dt, 0.05) / 0.45);
    smoothZ.current += (targetZ - smoothZ.current) * a;
    smoothYaw.current += (targetYaw - smoothYaw.current) * a;
    g.position.set(-RINK.goalLineX + 3.2, 0, smoothZ.current);
    g.rotation.y = smoothYaw.current;
  });

  const pose = STANCES.standing;
  return (
    <group ref={grp} position={[-RINK.goalLineX + 3.2, 0, 0]}>
      {PART_NAMES.map((n) => {
        const pp = pose[n];
        return (
          <mesh
            key={n}
            geometry={shapes ? shapes.parts[n] : unitBox}
            material={shaped ? GOALIE_GEAR_MAT : FAR_MAT[n]}
            position={[pp.c[0], pp.c[2], pp.c[1]]}
            scale={[2 * pp.e[0], 2 * pp.e[2], (n === 'padR' && shaped ? -2 : 2) * pp.e[1]]}
            castShadow
          />
        );
      })}
      {links && <primitive object={links.group} />}
    </group>
  );
}
