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
import { boardsGeometry, glassGeometry, nettingGeometry, roofGeometry, standsGeometry } from './arena';
import { arenaEnvironment } from './envmap';
import { Crowd } from './Crowd';
import { Finish } from './Finish';
import { Ice } from './Ice';
import { ImpactParticles } from './ImpactParticles';
import { SkaterShadows } from './SkaterShadows';
import { SkateSpray } from './SkateSpray';
import { TeamBenches } from './TeamBenches';

const TONE = { aces: THREE.ACESFilmicToneMapping, agx: THREE.AgXToneMapping } as const;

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
      {/* Physical red goal-judge beacon behind the net glass */}
      <mesh position={[RINK.goalLineX + 5.2, 5.6, 0]}>
        <cylinderGeometry args={[0.38, 0.44, 0.72, 12]} />
        <meshStandardMaterial ref={lampRef} color="#6b0f14" emissive="#ff1e2b" emissiveIntensity={0.15} roughness={0.25} metalness={0.2} />
      </mesh>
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
      boards: { g: boardsGeometry(a), m: vc({ roughness: 0.55 }) },
      stands: { g: standsGeometry(a), m: vc({ roughness: 0.9 }) },
      roof: { g: roofGeometry(a), m: new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide }) },
      glass: {
        g: glassGeometry(),
        m: new THREE.MeshPhysicalMaterial({
          color: a.glass, transparent: true, opacity: a.glassOpacity,
          roughness: 0.04, metalness: 0.08, ior: 1.5, reflectivity: 0.85,
          clearcoat: 0.9, clearcoatRoughness: 0.06, depthWrite: false, side: THREE.DoubleSide,
        }),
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

  // Procedural sports-broadcast dasher ad strip + center-ice jumbotron display texture.
  const broadcastTex = useMemo(() => {
    if (typeof document === 'undefined') return { ads: null, jumbotron: null };
    const ac = document.createElement('canvas');
    ac.width = 1024; ac.height = 128;
    const ax = ac.getContext('2d');
    if (ax) {
      // Cohesive fictional NHL arena brand system with crisp board panel seams and restrained typography.
      ax.fillStyle = '#e8edf3';
      ax.fillRect(0, 0, ac.width, ac.height);
      const panels = [
        { bg: '#152e4d', fg: '#f1f5f9', acc: '#38bdf8', text: 'NORTHSTAR ICE' },
        { bg: '#5d1b26', fg: '#f8fafc', acc: '#e5a93b', text: 'CRESTLINE SPORTS' },
        { bg: '#18382f', fg: '#f1f5f9', acc: '#34d399', text: 'VERTEX PRO' },
        { bg: '#1c2636', fg: '#e2e8f0', acc: '#60a5fa', text: 'ARENA ONE' },
      ];
      const pw = ac.width / panels.length;
      panels.forEach((p, i) => {
        const x0 = i * pw;
        ax.fillStyle = p.bg;
        ax.fillRect(x0 + 5, 10, pw - 10, ac.height - 20);
        ax.fillStyle = p.acc;
        ax.fillRect(x0 + 5, 10, pw - 10, 7);
        // Subtle vertical dasher panel seam
        ax.fillStyle = 'rgba(15, 23, 34, 0.35)';
        ax.fillRect(x0, 0, 2, ac.height);
        ax.fillStyle = p.fg;
        ax.font = '700 30px "Barlow Condensed", system-ui, sans-serif';
        ax.textAlign = 'center';
        ax.textBaseline = 'middle';
        ax.fillText(p.text, x0 + pw / 2, ac.height / 2 + 5);
        // Subtle puck scuff marks near lower board edge
        ax.fillStyle = 'rgba(10, 14, 20, 0.18)';
        ax.fillRect(x0 + 26 + i * 21, 90, 14, 4);
      });
    }
    const ads = new THREE.CanvasTexture(ac);
    ads.colorSpace = THREE.SRGBColorSpace;
    ads.wrapS = THREE.RepeatWrapping;
    ads.repeat.set(3, 1);
    ads.anisotropy = 4;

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
    const jumbotron = new THREE.CanvasTexture(jc);
    jumbotron.colorSpace = THREE.SRGBColorSpace;
    jumbotron.anisotropy = 4;
    return { ads, jumbotron };
  }, []);

  useEffect(() => () => { broadcastTex.ads?.dispose(); broadcastTex.jumbotron?.dispose(); }, [broadcastTex]);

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

  // Soft board-to-ice contact ambient occlusion strip so dasher boards sit grounded on the ice.
  const boardAoTex = useMemo(() => {
    if (typeof document === 'undefined') return null;
    const c = document.createElement('canvas');
    c.width = 16; c.height = 64;
    const ctx = c.getContext('2d');
    if (!ctx) return null;
    const g = ctx.createLinearGradient(0, 0, 0, 64);
    g.addColorStop(0, 'rgba(6, 14, 24, 0.38)');
    g.addColorStop(0.45, 'rgba(6, 14, 24, 0.14)');
    g.addColorStop(1, 'rgba(6, 14, 24, 0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 16, 64);
    const tex = new THREE.CanvasTexture(c);
    tex.needsUpdate = true;
    return tex;
  }, []);

  useEffect(() => () => { beamTex?.dispose(); boardAoTex?.dispose(); }, [beamTex, boardAoTex]);

  return (
    <>
      <fog attach="fog" args={['#060a10', 115, 310]} />
      <hemisphereLight args={['#e6f2ff', '#455c75', p.light.hemisphere]} />
      <KeyLight shadows={quality === 'high'} intensity={p.light.key} />
      {/* Cool broadcast rim light from the far zone + subtle upward architectural fill for roof trusses. */}
      <directionalLight position={[-55, 42, 0]} intensity={0.45} color="#a8d4ff" />
      <directionalLight position={[10, -20, 0]} intensity={0.28} color="#8ab0d8" />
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
      {/* Grounded board-to-ice contact ambient occlusion along both side dasher walls. */}
      {boardAoTex && (
        <group>
          {[-1, 1].map((sz) => (
            <mesh key={`ao${sz}`} position={[0, 0.014, sz * 40.9]} rotation-x={-Math.PI / 2} rotation-z={sz === 1 ? Math.PI : 0} renderOrder={2}>
              <planeGeometry args={[144, 3.2]} />
              <meshBasicMaterial map={boardAoTex} transparent depthWrite={false} />
            </mesh>
          ))}
        </group>
      )}
      {crowd > 0 && <Crowd count={crowd} />}
      <TeamBenches />
      <ImpactParticles />
      <Rink quality={quality} arena />
      {(['boards', 'stands', 'roof', 'glass', 'net'] as const).map((k) => (
        <mesh key={k} geometry={parts[k].g} material={parts[k].m} renderOrder={k === 'glass' || k === 'net' ? 2 : 0} />
      ))}
      {/* Crisp procedural broadcast advertising banners along the side dasher boards + illuminated jumbotron displays. */}
      {arena !== 'practice' && broadcastTex.ads && (
        <group>
          {[-1, 1].map((sz) => (
            <mesh key={`ad${sz}`} position={[0, 2.3, sz * 42.44]} rotation-y={sz === 1 ? Math.PI : 0}>
              <planeGeometry args={[134, 1.75]} />
              <meshStandardMaterial map={broadcastTex.ads} roughness={0.42} metalness={0.05} polygonOffset polygonOffsetFactor={-2} />
            </mesh>
          ))}
        </group>
      )}
      {broadcastTex.jumbotron && (
        <group position={[0, a.bankHeight - 12, 0]}>
          {([[8.72, 0, Math.PI / 2], [-8.72, 0, -Math.PI / 2], [0, 8.72, 0], [0, -8.72, Math.PI]] as const).map(([x, z, ry], i) => (
            <mesh key={`jb${i}`} position={[x, 0, z]} rotation-y={ry}>
              <planeGeometry args={[13.4, 4.7]} />
              <meshStandardMaterial map={broadcastTex.jumbotron} emissiveMap={broadcastTex.jumbotron} emissive="#ffffff" emissiveIntensity={1.35} roughness={0.25} />
            </mesh>
          ))}
        </group>
      )}
      <Finish grade={p.grade} />
    </>
  );
}
