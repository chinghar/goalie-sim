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
import { SkaterShadows } from './SkaterShadows';
import { SkateSpray } from './SkateSpray';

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

  const beamTex = useMemo(() => {
    if (typeof document === 'undefined') return null;
    const c = document.createElement('canvas');
    c.width = 64; c.height = 128;
    const ctx = c.getContext('2d');
    if (!ctx) return null;
    // Soft vertical fade from overhead fixture down toward the ice so cones have zero hard edges.
    const g = ctx.createLinearGradient(0, 0, 0, 128);
    g.addColorStop(0, 'rgba(205, 232, 255, 0.45)');
    g.addColorStop(0.35, 'rgba(205, 232, 255, 0.16)');
    g.addColorStop(1, 'rgba(205, 232, 255, 0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 64, 128);
    const tex = new THREE.CanvasTexture(c);
    tex.needsUpdate = true;
    return tex;
  }, []);

  useEffect(() => () => { beamTex?.dispose(); }, [beamTex]);

  return (
    <>
      <fog attach="fog" args={['#060a10', 115, 310]} />
      <hemisphereLight args={['#e6f2ff', '#455c75', p.light.hemisphere]} />
      <KeyLight shadows={quality === 'high'} intensity={p.light.key} />
      {/* Cool broadcast rim light from the far zone for crisp skater & helmet silhouette separation. */}
      <directionalLight position={[-55, 42, 0]} intensity={0.45} color="#a8d4ff" />
      <Ice quality={quality} wearScale={p.wearScale} />
      <SkaterShadows />
      <SkateSpray />
      {/* Subtle soft-faded volumetric arena haze descending from overhead LED banks. */}
      {arena !== 'practice' && beamTex && (
        <group>
          {[-25, 25, 60].map((bx) => (
            <mesh key={bx} position={[bx, 25, 0]} renderOrder={3}>
              <coneGeometry args={[34, 46, 20, 1, true]} />
              <meshBasicMaterial map={beamTex} color="#cde6ff" transparent opacity={0.055} depthWrite={false} side={THREE.DoubleSide} blending={THREE.AdditiveBlending} />
            </mesh>
          ))}
        </group>
      )}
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
