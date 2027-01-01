import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { RINK } from '../sim/config';
import { S_PUCK } from '../sim/snapshot';
import { session } from '../ui/session';
import { houseLights } from './homeWin';
import { LOOK } from './look';

const S = LOOK.shadow;

const LOW = LOOK.keyFrom;

/** Key light: cold and overhead, or `low` and warm from behind the play. With a `mapSize` it casts shadows over a square that follows the play. */
export function KeyLight({ mapSize = 0, intensity = 1.8, low = false }: { mapSize?: number; intensity?: number; low?: boolean }) {
  const back = low ? LOW.back : 15;
  const light = useMemo(() => {
    const l = new THREE.DirectionalLight(low ? LOW.color : '#f6faff', intensity);
    l.position.set(RINK.goalLineX - 15 - back, low ? LOW.up : 80, low ? LOW.side : -25);
    l.target.position.set(RINK.goalLineX - 15, 0, 0);
    l.target.updateMatrixWorld();
    l.castShadow = mapSize > 0;
    if (mapSize) l.shadow.mapSize.set(mapSize, mapSize);
    const c = l.shadow.camera;
    c.left = c.bottom = -S.halfFt; c.right = c.top = S.halfFt; c.near = low ? 10 : 40; c.far = low ? 150 : 130;
    l.shadow.bias = -0.0006;
    l.shadow.normalBias = 0.03;
    l.shadow.radius = S.radius;
    return l;
  }, [mapSize, intensity, low, back]);
  useEffect(() => () => light.dispose(), [light]);
  useFrame(() => {
    light.intensity = intensity * houseLights();
    if (!mapSize) return;
    // Between the puck and its nearer net, in whole-foot steps so shadow edges do not crawl.
    const x = session.view[S_PUCK]!, end = x < 0 && session.otActive ? -1 : 1;
    const cx = Math.round(Math.max(-RINK.goalLineX + 15, Math.min(RINK.goalLineX - 15, x * 0.5 + end * RINK.goalLineX * 0.45)) / 4) * 4;
    if (light.target.position.x === cx) return;
    light.position.x = cx - back;
    light.target.position.x = cx;
    light.target.updateMatrixWorld();
  });
  return <primitive object={light} />;
}
