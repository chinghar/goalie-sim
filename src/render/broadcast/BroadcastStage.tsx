import { useThree } from '@react-three/fiber';
import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { KeyLight } from '../KeyLight';
import { LOOK, type ArenaId } from '../look';
import { Rink } from '../Rink';
import { boardsGeometry, glassGeometry, nettingGeometry, roofGeometry, standsGeometry } from './arena';
import { arenaEnvironment } from './envmap';
import { Crowd } from './Crowd';
import { Finish } from './Finish';
import { Ice } from './Ice';
import { ImpactParticles } from './ImpactParticles';

const TONE = { aces: THREE.ACESFilmicToneMapping, agx: THREE.AgXToneMapping } as const;

/** The broadcast arena path (Medium and High): arena, environment lighting, filmic tone mapping. */
export default function BroadcastStage({ quality, arena }: { quality: 'medium' | 'high'; arena: ArenaId }) {
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  const p = LOOK.arenas[arena];
  const a = p.colors;
  const crowd = Math.round(LOOK.crowd[quality] * p.crowdFill);

  const parts = useMemo(() => {
    const vc = (extra: THREE.MeshStandardMaterialParameters) => new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, ...extra });
    return {
      boards: { g: boardsGeometry(a), m: vc({ roughness: 0.55 }) },
      stands: { g: standsGeometry(a), m: vc({ roughness: 0.9 }) },
      roof: { g: roofGeometry(a), m: new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide }) },
      glass: {
        g: glassGeometry(),
        m: new THREE.MeshStandardMaterial({ color: a.glass, transparent: true, opacity: a.glassOpacity, roughness: 0.05, metalness: 0.2, depthWrite: false, side: THREE.DoubleSide }),
      },
      net: {
        g: nettingGeometry(),
        m: new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: a.nettingOpacity, depthWrite: false, side: THREE.DoubleSide }),
      },
    };
  }, [a]);

  useEffect(() => () => Object.values(parts).forEach(({ g, m }) => { g.dispose(); m.dispose(); }), [parts]);

  useEffect(() => {
    const env = arenaEnvironment(gl);
    const prev = { env: scene.environment, intensity: scene.environmentIntensity, tone: gl.toneMapping, exposure: gl.toneMappingExposure };
    scene.environment = env;
    scene.environmentIntensity = p.light.environment;
    gl.toneMapping = TONE[LOOK.toneMapping];
    gl.toneMappingExposure = p.light.exposure;
    return () => {
      scene.environment = prev.env;
      scene.environmentIntensity = prev.intensity;
      gl.toneMapping = prev.tone;
      gl.toneMappingExposure = prev.exposure;
      env.dispose();
    };
  }, [gl, scene, p]);

  return (
    <>
      <fog attach="fog" args={['#060a10', 115, 310]} />
      <hemisphereLight args={['#dcecff', '#2d3b4d', p.light.hemisphere]} />
      <KeyLight shadows={quality === 'high'} intensity={p.light.key} />
      <Ice quality={quality} wearScale={p.wearScale} />
      {crowd > 0 && <Crowd count={crowd} />}
      <ImpactParticles />
      <Rink quality={quality} arena />
      {(['boards', 'stands', 'roof', 'glass', 'net'] as const).map((k) => (
        <mesh key={k} geometry={parts[k].g} material={parts[k].m} renderOrder={k === 'glass' || k === 'net' ? 2 : 0} />
      ))}
      <Finish grade={p.grade} />
    </>
  );
}
