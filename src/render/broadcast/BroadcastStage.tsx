import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { RINK } from '../../sim/config';
import { session } from '../../ui/session';
import { useStore } from '../../ui/store';
import { prefersReducedMotion } from '../feedbackConfig';
import { feedbackState } from '../feedbackState';
import { HomeWin } from '../WinShow';
import { homeWinAge, homeWinLevel, houseLights } from '../homeWin';
import { KeyLight } from '../KeyLight';
import { FABRIC_MAT, GOALIE_GEAR_MAT, GOALIE_MASK_MAT, HELMET_SHELL_MAT, NUMBER_MAT, STEEL_RUNNER_MAT, VISOR_GLASS_MAT } from '../materials';
import { IceReflections } from '../IceReflections';
import { LOOK, type ArenaId } from '../look';
import { Rink } from '../Rink';
import { adsGeometry, beamGeometry, boardsGeometry, glassGeometry, lampGeometry, nettingGeometry, ribbonGeometry, roofGeometry, standsGeometry, upperWallGeometry } from './arena';
import { arenaEnvironment } from './envmap';
import { Crowd, Seats } from './Crowd';
import { Finish } from './Finish';
import { Ice, notReflected } from './Ice';
import { adsTexture, boardMaterial, glassMaterial } from './boards';
import { resolveCrowdKits } from './bowl';
import { BEAM, beamMaterial, bowlMaterial, ledMaterial, ribbonTexture, roofMaterial, scoreboardTexture, upperWallMaterial } from './upper';
import { ImpactParticles } from './ImpactParticles';
import { createParticles, goalGlow } from './particles';
import { SkaterShadows } from './SkaterShadows';
import { SkateSpray } from './SkateSpray';
import { TeamBenches } from './TeamBenches';

/** Ref callback: leave this object out of the ice reflection while it is mounted. */
const hideFromIce = (o: THREE.Object3D | null) => { if (!o) return; notReflected.add(o); return () => { notReflected.delete(o); }; };

const TONE = { aces: THREE.ACESFilmicToneMapping, agx: THREE.AgXToneMapping, neutral: THREE.NeutralToneMapping } as const;

/** Synchronized arena goal-lamp pulse + overtime climax rim wash driven by live goal events, and the home team's colour on everyone after its win. */
function DynamicGoalLights() {
  const endRef = useRef<THREE.Group>(null);
  const goalLightRef = useRef<THREE.PointLight>(null);
  const otLightRef = useRef<THREE.PointLight>(null);
  const lampRef = useRef<THREE.MeshStandardMaterial>(null);
  const tint = useMemo(() => new THREE.Color(), []);

  useFrame((state) => {
    const gl = goalLightRef.current;
    const ol = otLightRef.current;
    const lm = lampRef.current;
    if (!gl || !ol || !lm) return;

    const show = session.paused ? 0 : homeWinLevel();
    if (show > 0) { // wanders between the player's end and center ice
      const at = prefersReducedMotion() ? 0 : homeWinAge();
      tint.set(resolveCrowdKits(useStore.getState().teamColors).homeBase);
      ol.color.copy(tint).multiplyScalar(1 / Math.max(0.05, tint.r, tint.g, tint.b)).lerp(tint.set('#ffffff'), 0.35);
      ol.position.set(38 + Math.sin(at * 0.9) * 36, 24, Math.sin(at * 1.3) * 16);
    } else ol.color.set('#ffaa2b');
    const otWin = !!(session.otActive && useStore.getState().ot?.winner);
    const isGoal = feedbackState.kind === 'goal' || otWin;
    if (!isGoal || session.paused || show > 0) {
      gl.intensity = 0;
      ol.intensity = LOOK.homeWin.glow * show;
      lm.emissiveIntensity = 0.15;
      goalGlow.value = 0;
      return;
    }

    const t = state.clock.elapsedTime;
    const reduced = prefersReducedMotion();
    const pulse = reduced ? 0.75 : 0.45 + 0.55 * (0.5 + 0.5 * Math.sin(t * 16.0));
    if (endRef.current) endRef.current.rotation.y = feedbackState.hitX < 0 ? Math.PI : 0; // at the net it went in
    gl.intensity = (otWin ? 420 : 300) * pulse;
    gl.position.z = reduced ? 0 : Math.sin(t * 11.0) * 3.2;
    lm.emissiveIntensity = 2 + 10 * pulse;
    goalGlow.value = feedbackState.hitX < 0 ? 0 : pulse; // the boards and snow it lights are at the player's end

    if (otWin) {
      const sweep = reduced ? 0.7 : 0.5 + 0.5 * Math.cos(t * 7.5);
      ol.intensity = 260 * sweep;
      ol.position.set(Math.sin(t * 2.2) * 32, 26, 0);
    } else {
      ol.intensity = 0;
    }
  });

  return (
    <group>
      <group ref={endRef}>
        <pointLight ref={goalLightRef} position={[RINK.halfLength - 1.2, 11, 0]} color="#ff1f2d" intensity={0} distance={60} decay={1.6} />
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
      <pointLight ref={otLightRef} position={[20, 26, 0]} color="#ffaa2b" intensity={0} distance={95} decay={1.4} />
    </group>
  );
}

/** Never seen: gets the players' shaders compiled with the arena's, while the players are still being sculpted. */
const PLAYER_MATS = [FABRIC_MAT, GOALIE_GEAR_MAT, GOALIE_MASK_MAT, HELMET_SHELL_MAT, NUMBER_MAT, STEEL_RUNNER_MAT, VISOR_GLASS_MAT];

/** The broadcast arena path (Medium and High): arena, environment lighting, filmic tone mapping. Nothing is drawn until the players are in (`ready`). */
export default function BroadcastStage({ quality, arena, ready }: { quality: 'medium' | 'high'; arena: ArenaId; ready: boolean }) {
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  const p = LOOK.arenas[arena];
  const a = p.colors;
  const seatColors = useMemo(() => [a.seatA, a.seatB] as const, [a]);

  const parts = useMemo(() => {
    const lamp = new THREE.MeshBasicMaterial({ color: a.bank });
    lamp.color.multiplyScalar(7); // far brighter than white, so only the lamps bloom
    return {
      boards: { g: boardsGeometry(a), m: boardMaterial(null) },
      ads: { g: adsGeometry(), m: boardMaterial(adsTexture(a.ads, arena !== 'practice')) },
      stands: { g: standsGeometry(a), m: bowlMaterial(p.glow.bowl) },
      roof: { g: roofGeometry(a), m: roofMaterial(a.bankXs, p.glow.haze) },
      lamps: { g: lampGeometry(a), m: lamp },
      upper: { g: upperWallGeometry(), m: upperWallMaterial(a.wall, p.glow) },
      ribbon: { g: ribbonGeometry(), m: ledMaterial(ribbonTexture(), 24, p.glow.led) },
      glass: { g: glassGeometry(), m: glassMaterial(a.glassOpacity) },
      net: {
        g: nettingGeometry(),
        m: new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: a.nettingOpacity, depthWrite: false, side: THREE.DoubleSide }),
      },
    };
  }, [a, arena, p]);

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

  const show = useMemo(() => ({
    screen: ledMaterial(scoreboardTexture(), 128, p.glow.led),
    beams: beamGeometry(a),
    beam: beamMaterial(p.glow.beams),
  }), [a, p]);
  useEffect(() => () => { show.screen.map?.dispose(); show.screen.dispose(); show.beams.dispose(); show.beam.dispose(); }, [show]);
  const fx = useMemo(() => createParticles(), []);
  useEffect(() => () => fx.dispose(), [fx]);
  const sky = useRef<THREE.HemisphereLight>(null);
  useFrame((s) => {
    const house = houseLights();
    show.beam.uniforms.uTime!.value = s.clock.elapsedTime;
    show.beam.uniforms.uPower!.value = BEAM * p.glow.beams * house;
    if (sky.current) sky.current.intensity = p.light.hemisphere * house;
    scene.environmentIntensity = p.light.environment * house;
    parts.lamps.m.color.set(a.bank).multiplyScalar(7 * house * house);
  });

  return (
    <>
      <fog attach="fog" args={[p.glow.haze, 90, 330]} />
      <hemisphereLight ref={sky} args={['#e6f2ff', '#455c75', p.light.hemisphere]} />
      <KeyLight mapSize={LOOK.shadow[quality]} intensity={p.light.key} />
      {/* Cool rim light from the far zone: separates players from the ice and the crowd. */}
      <directionalLight position={[-70, 38, 30]} intensity={LOOK.rim} color="#b4d6ff" />
      <Ice quality={quality} wearScale={p.wearScale} boards={a} />
      <DynamicGoalLights />
      <SkaterShadows />
      {quality === 'medium' && <IceReflections strength={LOOK.ice.softMirror.medium} />}
      {p.glow.beams > 0 && <mesh ref={hideFromIce} geometry={show.beams} material={show.beam} renderOrder={3} />}
      {p.crowdFill > 0 && <Crowd count={LOOK.crowd.seats} fill={p.crowdFill} nearFt={LOOK.crowd.nearFt[quality]} light={p.glow.bowl} />}
      <Seats count={LOOK.crowd.seats} colors={seatColors} light={p.glow.bowl} />
      {ready ? <TeamBenches /> : PLAYER_MATS.map((m) => <mesh key={m.uuid} geometry={parts.lamps.g} material={m} visible={false} />)}
      <SkateSpray fx={fx} />
      <ImpactParticles fx={fx} />
      <Rink />
      <group ref={hideFromIce}><HomeWin pieces={LOOK.homeWin.confetti} screen={show.screen} ribbon={parts.ribbon.m} /></group>
      {(['boards', 'ads', 'stands', 'roof', 'lamps', 'upper', 'ribbon', 'glass', 'net'] as const).map((k) => (
        <mesh key={k} ref={k === 'glass' || k === 'net' ? hideFromIce : undefined} geometry={parts[k].g} material={parts[k].m} renderOrder={k === 'glass' || k === 'net' ? 2 : 0} receiveShadow={k === 'boards' || k === 'ads'} />
      ))}
      <group position={[0, a.bankHeight - 12, 0]}>
        {([[8.45, 0, Math.PI / 2], [-8.45, 0, -Math.PI / 2], [0, 8.45, 0], [0, -8.45, Math.PI]] as const).map(([x, z, ry]) => (
          <mesh key={`${x},${z}`} position={[x, 0, z]} rotation-y={ry} material={show.screen}>
            <planeGeometry args={[16.2, 9.2]} />
          </mesh>
        ))}
      </group>
      <Finish quality={quality} grade={p.grade} ready={ready} />
    </>
  );
}
