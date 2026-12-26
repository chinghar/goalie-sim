import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { RINK } from '../../sim/config';
import { session } from '../../ui/session';
import { useStore } from '../../ui/store';
import { prefersReducedMotion } from '../feedbackConfig';
import { feedbackState } from '../feedbackState';
import { KeyLight } from '../KeyLight';
import { LOOK, type ArenaId } from '../look';
import { Rink } from '../Rink';
import { adsGeometry, boardsGeometry, glassGeometry, nettingGeometry, roofGeometry, standsGeometry } from './arena';
import { arenaEnvironment } from './envmap';
import { Crowd } from './Crowd';
import { Finish } from './Finish';
import { Ice, notReflected } from './Ice';
import { adsTexture, boardMaterial, glassMaterial } from './boards';
import { ImpactParticles } from './ImpactParticles';
import { SkaterShadows } from './SkaterShadows';
import { SkateSpray } from './SkateSpray';
import { TeamBenches } from './TeamBenches';

/** Ref callback: leave this object out of the ice reflection while it is mounted. */
const hideFromIce = (o: THREE.Object3D | null) => { if (!o) return; notReflected.add(o); return () => { notReflected.delete(o); }; };

const TONE = { aces: THREE.ACESFilmicToneMapping, agx: THREE.AgXToneMapping, neutral: THREE.NeutralToneMapping } as const;

/** Synchronized arena goal-lamp pulse + overtime climax rim wash driven by live goal events. */
function DynamicGoalLights() {
  const goalLightRef = useRef<THREE.PointLight>(null);
  const otLightRef = useRef<THREE.PointLight>(null);
  const lampRef = useRef<THREE.MeshStandardMaterial>(null);

  useFrame((state) => {
    const gl = goalLightRef.current;
    const ol = otLightRef.current;
    const lm = lampRef.current;
    if (!gl || !ol || !lm) return;

    const otWin = !!(session.otActive && useStore.getState().ot?.winner);
    const isGoal = feedbackState.kind === 'goal' || otWin;
    if (!isGoal || session.paused) {
      gl.intensity = 0;
      ol.intensity = 0;
      lm.emissiveIntensity = 0.15;
      return;
    }

    const t = state.clock.elapsedTime;
    const reduced = prefersReducedMotion();
    const pulse = reduced ? 0.75 : 0.45 + 0.55 * (0.5 + 0.5 * Math.sin(t * 16.0));
    gl.intensity = (otWin ? 28 : 19) * pulse;
    gl.position.z = reduced ? 0 : Math.sin(t * 11.0) * 3.2;
    lm.emissiveIntensity = 0.6 + 3.4 * pulse;

    if (otWin) {
      const sweep = reduced ? 0.7 : 0.5 + 0.5 * Math.cos(t * 7.5);
      ol.intensity = 18 * sweep;
      ol.position.x = Math.sin(t * 2.2) * 32;
    } else {
      ol.intensity = 0;
    }
  });

  return (
    <group>
      <pointLight ref={goalLightRef} position={[RINK.goalLineX + 4.8, 5.2, 0]} color="#ff1f2d" intensity={0} distance={48} decay={1.6} />
      <pointLight ref={otLightRef} position={[20, 26, 0]} color="#ffaa2b" intensity={0} distance={95} decay={1.4} />
      {/* Red goal lamp on top of the end glass */}
      <group position={[RINK.halfLength + 0.45, 12.35, 0]}>
        <mesh>
          <cylinderGeometry args={[0.36, 0.42, 0.22, 24]} />
          <meshStandardMaterial color="#20262f" roughness={0.45} metalness={0.5} />
        </mesh>
        <mesh position-y={0.11}>
          <capsuleGeometry args={[0.29, 0.3, 8, 24]} />
          <meshStandardMaterial ref={lampRef} color="#7a0d14" emissive="#ff1e2b" emissiveIntensity={0.15} roughness={0.15} />
        </mesh>
      </group>
    </group>
  );
}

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
      boards: { g: boardsGeometry(a), m: boardMaterial(null) },
      ads: { g: adsGeometry(), m: boardMaterial(adsTexture(a.ads, arena !== 'practice')) },
      stands: { g: standsGeometry(a), m: vc({ roughness: 0.9 }) },
      roof: { g: roofGeometry(a), m: new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide }) },
      glass: { g: glassGeometry(), m: glassMaterial(a.glassOpacity) },
      net: {
        g: nettingGeometry(),
        m: new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: a.nettingOpacity, depthWrite: false, side: THREE.DoubleSide }),
      },
    };
  }, [a, arena]);

  useEffect(() => () => Object.values(parts).forEach(({ g, m }) => { g.dispose(); if ('map' in m) m.map?.dispose(); m.dispose(); }), [parts]);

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

  const jumbotron = useMemo(() => {
    if (typeof document === 'undefined') return null;
    const jc = document.createElement('canvas');
    jc.width = 256; jc.height = 128;
    const jx = jc.getContext('2d');
    if (jx) {
      jx.fillStyle = '#070e18';
      jx.fillRect(0, 0, 256, 128);
      jx.fillStyle = '#1e3a5f';
      jx.fillRect(0, 0, 256, 22);
      jx.fillStyle = '#38bdf8';
      jx.fillRect(0, 22, 256, 4);
      jx.fillStyle = '#f8fafc';
      jx.font = '800 28px "Barlow Condensed", system-ui, sans-serif';
      jx.textAlign = 'center';
      jx.fillText('NIGHT GAME LIVE', 128, 62);
      jx.fillStyle = '#94a3b8';
      jx.font = '700 18px "JetBrains Mono", monospace';
      jx.fillText('GOALIE SIM ARENA', 128, 96);
    }
    const t = new THREE.CanvasTexture(jc);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
    return t;
  }, []);

  useEffect(() => () => { jumbotron?.dispose(); }, [jumbotron]);

  const beamTex = useMemo(() => {
    if (typeof document === 'undefined') return null;
    const c = document.createElement('canvas');
    c.width = 64; c.height = 128;
    const ctx = c.getContext('2d');
    if (!ctx) return null;
    // Soft vertical fade from overhead fixture down toward the ice so cones have zero hard edges.
    const g = ctx.createLinearGradient(0, 0, 0, 128);
    g.addColorStop(0, 'rgba(205, 232, 255, 0.42)');
    g.addColorStop(0.35, 'rgba(205, 232, 255, 0.14)');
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
      <KeyLight mapSize={LOOK.shadow[quality]} intensity={p.light.key} />
      {/* Cool rim light from the far zone: separates players from the ice and the crowd. */}
      <directionalLight position={[-70, 38, 30]} intensity={0.85} color="#b4d6ff" />
      <Ice quality={quality} wearScale={p.wearScale} />
      <DynamicGoalLights />
      <SkaterShadows />
      <SkateSpray />
      {/* Subtle soft-faded volumetric arena light shafts descending from overhead LED pods. */}
      {arena !== 'practice' && beamTex && (
        <group>
          {[-60, -25, 10, 45, 72].map((bx) => (
            <mesh key={bx} position={[bx, 25, 0]} renderOrder={3}>
              <coneGeometry args={[30, 46, 20, 1, true]} />
              <meshBasicMaterial map={beamTex} color="#cde6ff" transparent opacity={0.042} depthWrite={false} side={THREE.DoubleSide} blending={THREE.AdditiveBlending} />
            </mesh>
          ))}
        </group>
      )}
      {crowd > 0 && <Crowd count={crowd} />}
      <TeamBenches />
      <ImpactParticles />
      <Rink quality={quality} arena />
      {(['boards', 'ads', 'stands', 'roof', 'glass', 'net'] as const).map((k) => (
        <mesh key={k} ref={k === 'glass' || k === 'net' ? hideFromIce : undefined} geometry={parts[k].g} material={parts[k].m} renderOrder={k === 'glass' || k === 'net' ? 2 : 0} receiveShadow={k === 'boards' || k === 'ads'} />
      ))}
      {jumbotron && (
        <group position={[0, a.bankHeight - 12, 0]}>
          {([[8.72, 0, Math.PI / 2], [-8.72, 0, -Math.PI / 2], [0, 8.72, 0], [0, -8.72, Math.PI]] as const).map(([x, z, ry], i) => (
            <mesh key={`jb${i}`} position={[x, 0, z]} rotation-y={ry}>
              <planeGeometry args={[13.4, 4.7]} />
              <meshStandardMaterial map={jumbotron} emissiveMap={jumbotron} emissive="#ffffff" emissiveIntensity={1.35} roughness={0.25} />
            </mesh>
          ))}
        </group>
      )}
      <Finish quality={quality} grade={p.grade} />
    </>
  );
}
