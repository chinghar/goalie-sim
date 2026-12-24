import { useMemo } from 'react';
import * as THREE from 'three';
import { RINK } from '../sim/config';

/** Cold overhead key light aimed at the crease; casts shadows on high quality. */
export function KeyLight({ shadows, intensity = 1.8 }: { shadows: boolean; intensity?: number }) {
  const light = useMemo(() => {
    const l = new THREE.DirectionalLight('#f3f9ff', intensity);
    l.position.set(RINK.goalLineX - 30, 80, -25);
    l.target.position.set(RINK.goalLineX - 15, 0, 0);
    l.target.updateMatrixWorld();
    l.castShadow = shadows;
    l.shadow.mapSize.set(2048, 2048);
    const c = l.shadow.camera;
    c.left = -40; c.right = 40; c.top = 40; c.bottom = -40; c.near = 10; c.far = 200;
    l.shadow.bias = -0.0004;
    l.shadow.normalBias = 0.04;
    l.shadow.radius = 2.6;
    return l;
  }, [shadows, intensity]);
  return <primitive object={light} />;
}
