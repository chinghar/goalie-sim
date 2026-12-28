import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { PART_NAMES, STANCES, type PartName } from '../sim/config';
import { useStore } from '../ui/store';
import { gearShapes } from './gear';
import { makeGoalieLinks } from './goalieLinks';
import { GOALIE_GEAR_MAT, GOALIE_MASK_MAT } from './materials';
import { farGoalie } from './skating';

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
  const links = useMemo(() => (shapes ? makeGoalieLinks(shapes.links, GOALIE_GEAR_MAT) : null), [shapes]);
  useEffect(() => {
    FAR_JERSEY.color.set(colors.jersey);
    FAR_TRIM.color.set(colors.trim);
    FAR_MASK.color.set(colors.mask);
  }, [colors]);
  const grp = useRef<THREE.Group>(null);
  const parts = useRef<(THREE.Mesh | null)[]>([]);

  useFrame(() => {
    const g = grp.current;
    if (!g) return;
    g.position.set(farGoalie.x, 0, -farGoalie.y);
    g.rotation.y = farGoalie.yaw;
    // From standing (0) down to the butterfly (1): the same stances, sizes and pad shapes as the player's goalie.
    const d = farGoalie.down;
    for (let i = 0; i < PART_NAMES.length; i++) {
      const m = parts.current[i], a = STANCES.standing[PART_NAMES[i]!], b = STANCES.butterfly[PART_NAMES[i]!];
      if (!m) continue;
      const fwd = a.e[0] + (b.e[0] - a.e[0]) * d, lat = a.e[1] + (b.e[1] - a.e[1]) * d, up = a.e[2] + (b.e[2] - a.e[2]) * d;
      const x = a.c[0] + (b.c[0] - a.c[0]) * d, z = a.c[1] + (b.c[1] - a.c[1]) * d, y = a.c[2] + (b.c[2] - a.c[2]) * d;
      m.position.set(x, y, z);
      m.scale.set(2 * fwd, 2 * up, 2 * lat);
      if (shapes && i < 2) {
        m.geometry = lat > up ? shapes.lyingPad : shapes.parts.padL;
        if (i === 1) m.scale.z = -m.scale.z;
      }
      if (!links) continue;
      const k = i * 6, l = links.parts;
      l[k] = x; l[k + 1] = y; l[k + 2] = z; l[k + 3] = fwd; l[k + 4] = up; l[k + 5] = lat;
    }
    links?.place();
  });

  return (
    <group ref={grp}>
      {PART_NAMES.map((n, i) => (
        <mesh
          key={n}
          ref={(el) => { parts.current[i] = el; }}
          geometry={shapes ? shapes.parts[n] : unitBox}
          material={shaped ? (n === 'head' ? GOALIE_MASK_MAT : GOALIE_GEAR_MAT) : FAR_MAT[n]}
          castShadow
        />
      ))}
      {links && <primitive object={links.group} />}
    </group>
  );
}
