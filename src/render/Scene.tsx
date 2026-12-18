import { Canvas, useFrame } from '@react-three/fiber';
import { useMemo } from 'react';
import * as THREE from 'three';
import { RINK } from '../sim/config';
import { session } from '../ui/session';
import { useStore } from '../ui/store';
import { Goalie, Puck, Shooter, Skaters } from './Actors';
import { AnalysisOverlay } from './AnalysisOverlay';
import { CameraRig } from './CameraRig';
import { FP_FOV } from './coords';
import { Rink } from './Rink';

function Driver() {
  // Runs before the other frame callbacks: advance the sim, then everything reads session.view.
  useFrame((_, dt) => session.advance(dt, useStore.getState().settings.timeScale), -1);
  return null;
}

/** Cold overhead key light aimed at the crease; casts shadows on high quality. */
function KeyLight({ shadows }: { shadows: boolean }) {
  const light = useMemo(() => {
    const l = new THREE.DirectionalLight('#f3f9ff', 1.8);
    l.position.set(RINK.goalLineX - 30, 80, -25);
    l.target.position.set(RINK.goalLineX - 15, 0, 0);
    l.target.updateMatrixWorld();
    l.castShadow = shadows;
    l.shadow.mapSize.set(2048, 2048);
    const c = l.shadow.camera;
    c.left = -40; c.right = 40; c.top = 40; c.bottom = -40; c.near = 10; c.far = 200;
    l.shadow.bias = -0.0005;
    return l;
  }, [shadows]);
  return <primitive object={light} />;
}

export function Scene() {
  const quality = useStore((s) => s.settings.quality);
  const dprMax = typeof window === 'undefined' ? 1 : window.devicePixelRatio;
  const dpr = quality === 'low' ? 1 : quality === 'medium' ? Math.min(1.5, dprMax) : Math.min(2, dprMax);
  const shadows = quality === 'high';
  return (
    <Canvas
      key={quality}
      dpr={dpr}
      shadows={shadows}
      gl={{ antialias: quality !== 'low', powerPreference: 'high-performance' }}
      camera={{ fov: FP_FOV, near: 0.05, far: 600, position: [80, 5, 0] }}
    >
      <color attach="background" args={['#0a0f15']} />
      <fog attach="fog" args={['#0a0f15', 140, 360]} />
      <hemisphereLight args={['#e3f1ff', '#4d5d6e', 1.1]} />
      <KeyLight shadows={shadows} />
      <directionalLight position={[-40, 60, 30]} intensity={0.7} color="#cfe3ff" />
      {/* Fill from behind the goalie so the equipment seen in first person isn't in shadow. */}
      <directionalLight position={[130, 25, 0]} intensity={0.8} color="#dbe9f7" />
      <Rink quality={quality} />
      <Goalie />
      <Shooter />
      <Skaters />
      <Puck />
      <AnalysisOverlay />
      <CameraRig />
      <Driver />
    </Canvas>
  );
}
