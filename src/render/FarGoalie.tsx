import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { PART_NAMES, STANCES, TORSO } from '../sim/config';
import { useStore } from '../ui/store';
import { gearShapes } from './gear';
import { makeGoalieLinks } from './goalieLinks';
import { useHuman, wearGoalie, type GoalieSuit } from './human';
import { LOOK } from './look';
import { GOALIE_GEAR_MAT, GOALIE_MASK_MAT, LOW_MAT } from './materials';
import { farGoalie, overBoards } from './skating';

const FAR_GOALIE_COLORS = {
  main: '#f3f5f8', trim: '#8f2430', accent: '#1d2430', mask: '#8f2430', jersey: '#8f2430', dark: '#2a2d33', stripes: true,
} as const;

/** Opposing goalie stationed in the far crease (-goalLineX) watching play for full-rink broadcast realism. */
export function FarGoalie() {
  const shaped = useStore((s) => s.settings.quality) !== 'low';
  const teamColors = useStore((s) => s.teamColors);
  const body = useHuman(shaped);
  const colors = useMemo(() => (teamColors
    ? { ...FAR_GOALIE_COLORS, open: !!body, jersey: teamColors.opp.base, trim: teamColors.opp.trim, mask: teamColors.opp.trim }
    : { ...FAR_GOALIE_COLORS, open: !!body }), [teamColors, body]);
  const shapes = useMemo(() => gearShapes(colors, 'far'), [colors]);
  const links = useMemo(() => makeGoalieLinks(shapes.links, shaped ? GOALIE_GEAR_MAT : LOW_MAT), [shapes, shaped]);
  const grp = useRef<THREE.Group>(null);
  const parts = useRef<(THREE.Mesh | null)[]>([]);

  const suit = useRef<GoalieSuit>(undefined);
  useEffect(() => {
    if (!body) return;
    const worn = suit.current = wearGoalie(links, body, { base: colors.jersey, trim: colors.trim, accent: teamColors?.opp.accent ?? colors.accent, num: 35 }, LOOK.human.goalies[1]!);
    return () => { suit.current = undefined; worn.off(); };
  }, [links, body, colors, teamColors]);

  useFrame((state) => {
    const g = grp.current;
    if (!g) return;
    suit.current?.setDetail(state.camera.position.distanceTo(g.position) > LOOK.detail.farFt);
    g.position.set(farGoalie.x, overBoards(farGoalie.y), -farGoalie.y);
    g.rotation.y = farGoalie.yaw;
    // From standing (0) down to the butterfly (1): the same stances, sizes and pad shapes as the player's goalie.
    const d = farGoalie.down;
    for (let i = 0; i < PART_NAMES.length; i++) {
      const m = parts.current[i], a = STANCES.standing[PART_NAMES[i]!], b = STANCES.butterfly[PART_NAMES[i]!];
      if (!m) continue;
      const fwd = a.e[0] + (b.e[0] - a.e[0]) * d, lat = a.e[1] + (b.e[1] - a.e[1]) * d, up = a.e[2] + (b.e[2] - a.e[2]) * d;
      const x = a.c[0] + (b.c[0] - a.c[0]) * d, z = a.c[1] + (b.c[1] - a.c[1]) * d, y = a.c[2] + (b.c[2] - a.c[2]) * d;
      m.visible = !(i === TORSO && suit.current);
      m.position.set(x, y, z);
      m.scale.set(2 * fwd, 2 * up, 2 * lat);
      if (i < 2) {
        m.geometry = lat > up ? shapes.lyingPad : shapes.parts.padL;
        if (i === 1) m.scale.z = -m.scale.z;
      }
      const k = i * 6, l = links.parts;
      l[k] = x; l[k + 1] = y; l[k + 2] = z; l[k + 3] = fwd; l[k + 4] = up; l[k + 5] = lat;
    }
    links.place();
  });

  return (
    <group ref={grp}>
      {PART_NAMES.map((n, i) => (
        <mesh
          key={n}
          ref={(el) => { parts.current[i] = el; }}
          geometry={shapes.parts[n]}
          material={!shaped ? LOW_MAT : n === 'head' ? GOALIE_MASK_MAT : GOALIE_GEAR_MAT}
          castShadow
        />
      ))}
      <primitive object={links.group} />
    </group>
  );
}
