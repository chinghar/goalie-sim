import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { lazy, startTransition, Suspense, useEffect, useRef, useState } from 'react';
import { session } from '../ui/session';
import { currentArena } from '../ui/arena';
import { playSpeed, useStore, type Quality } from '../ui/store';
import { FP_FOV } from './coords';
import { LOOK, type ArenaId } from './look';
import { sculpting } from './sculptAhead';

// The scene's code. Players and arena are built from sculpted shapes, so they wait for those too.
/** The realistic skater's files, for Medium and High. On a stalled connection the sculpted figure plays until they come. */
const humanIn = () => (useStore.getState().settings.quality === 'low' ? null : Promise.race([
  import('./human').then((m) => m.loadHuman()).catch(() => null), new Promise((r) => { setTimeout(r, LOOK.maxWait.human * 1000); }),
]));
const loadPlayers = () => Promise.all([import('./Actors'), import('./FarGoalie'), import('./CameraRig'), import('./gear'), sculpting, import('./GoalLight'), humanIn()]);
const loadLow = () => import('./LowStage').then((m) => ({ Low: m.default, Broadcast: null }));
const loadBroadcast = () => import('./broadcast/BroadcastStage').then((m) => ({ Low: null, Broadcast: m.default }));
type PlayerParts = Awaited<ReturnType<typeof loadPlayers>>;
type Arena = Awaited<ReturnType<typeof loadLow>> | Awaited<ReturnType<typeof loadBroadcast>>;

const AnalysisOverlay = lazy(() => import('./AnalysisOverlay').then((m) => ({ default: m.AnalysisOverlay })));
const ClipTap = lazy(() => import('./ClipTap').then((m) => ({ default: m.ClipTap })));
const VrRig = lazy(() => import('./VrRig').then((m) => ({ default: m.VrRig })));
const SkaterDebugOverlay = lazy(() => import('./SkaterDebug').then((m) => ({ default: m.SkaterDebugOverlay })));
const DEBUG_SKATER = typeof location !== 'undefined' && new URLSearchParams(location.search).get('debugSkater') === '1';

function Driver() {
  // Runs before the other frame callbacks: advance the sim, then everything reads session.view.
  // A shot started while the players are still loading waits for them.
  useFrame((_, dt) => { const st = useStore.getState(); if (st.sceneReady) session.advance(dt, playSpeed(st)); }, -1);
  return null;
}

/** Draws nothing while the scene loads. On a fast screen, frames of an empty scene pile up and the first real one waits for them. */
function Hold({ compile = false }: { compile?: boolean }) {
  const { gl, scene, camera } = useThree();
  useEffect(() => { if (compile) gl.compile(scene, camera); }, [compile, gl, scene, camera]); // the arena's shaders get ready while the players are still being made
  useFrame(() => {}, 1); // taking over at priority 1 stops the automatic draw
  return null;
}

/** Marks the scene ready once it has drawn a few frames, so the menu can fade it in whole. */
function Ready() {
  const frames = useRef(0);
  useFrame(({ scene }) => {
    if (frames.current > 4 || scene.userData.compiling) return;
    if (++frames.current === 4) useStore.getState().set({ sceneReady: true });
  });
  return null;
}

/** The first time the game draws in a browser: if Medium is too slow there, change to Low and say so. */
function Pace() {
  const n = useRef({ t: 0, frames: 0 });
  useFrame((_, dt) => {
    const st = useStore.getState(), c = n.current, P = LOOK.pace;
    if (st.settings.paced || !st.sceneReady) return;
    c.t += Math.min(dt, P.maxS);
    if (c.t < P.settleS) return;
    c.frames++;
    if (c.t < P.settleS + P.sampleS) return;
    st.setSettings({ paced: true });
    if ((c.t - P.settleS) / c.frames < P.slowS) return;
    st.setSettings({ quality: 'low' });
    st.set({ sceneReady: false, notice: st.notice ?? 'Graphics are set to Low so the game runs smoothly here. You can change this in Settings.' });
  });
  return null;
}

function Players({ parts: [{ Goalie, Shooter, Skaters, Puck }, { FarGoalie }, { CameraRig }, , , { GoalLight }] }: { parts: PlayerParts }) {
  return (
    <>
      <Goalie /><Shooter /><Skaters /><Puck />
      <FarGoalie />
      <GoalLight />
      <CameraRig />
      <Ready />
    </>
  );
}

/**
 * Arena, players and camera. The arena is built while the players are still being sculpted; nothing is drawn until both are in.
 * Plain state, not Suspense: React holds back a replaced placeholder for 300 ms, once per part. If the broadcast code fails to
 * load, the Low stage stands in.
 */
function Stage({ quality, arena }: { quality: Quality; arena: ArenaId }) {
  const [stage, setStage] = useState<Arena | null>(null);
  const [players, setPlayers] = useState<PlayerParts | null>(null);
  useEffect(() => {
    let live = true;
    // Built in slices, so clicks get through.
    const arenaIn = quality === 'low' ? loadLow() : loadBroadcast().catch(loadLow);
    void arenaIn.then((v) => { if (live) startTransition(() => setStage(v)); });
    void Promise.all([loadPlayers(), arenaIn]).then(([p]) => {
      if (!live) return;
      p[3].setCoarse(quality === 'low');
      startTransition(() => setPlayers(p));
    });
    return () => { live = false; };
  }, [quality]);
  if (!stage) return <Hold />;
  const { Low, Broadcast } = stage;
  return (
    <>
      {Low ? <Low /> : Broadcast && <Broadcast key={arena} quality={quality === 'high' ? 'high' : 'medium'} arena={arena} ready={!!players} />}
      {players ? <Players parts={players} /> : <Hold compile={!!Low} />}
      {players && quality === 'medium' && <Pace />}
    </>
  );
}

export function Scene() {
  const quality = useStore((s) => s.settings.quality);
  const vrActive = useStore((s) => s.vrActive);
  useStore((s) => s.settings.arena); // re-render on change; currentArena resolves Rotate
  const arena = currentArena();
  const dprMax = typeof window === 'undefined' ? 1 : window.devicePixelRatio;
  const dpr = quality === 'low' ? LOOK.dpr.low : Math.min(quality === 'medium' ? LOOK.dpr.mediumMax : LOOK.dpr.highMax, dprMax);
  const shadows = quality === 'low' ? false : 'percentage';
  return (
    <Canvas
      key={quality}
      dpr={dpr}
      shadows={shadows}
      // MSAA on Low: 2 in lines a long way off are under a pixel and break into dashes without it. Medium and High get MSAA in Finish.
      gl={{ antialias: quality === 'low', powerPreference: 'high-performance' }}
      camera={{ fov: FP_FOV, near: 0.05, far: 600, position: [80, 5, 0] }}
    >
      <color attach="background" args={['#0a0f15']} />
      <Stage quality={quality} arena={arena} />
      <Suspense fallback={null}><AnalysisOverlay /></Suspense>
      <Suspense fallback={null}><ClipTap /></Suspense>
      {DEBUG_SKATER && <Suspense fallback={null}><SkaterDebugOverlay /></Suspense>}
      {vrActive && <Suspense fallback={null}><VrRig /></Suspense>}
      <Driver />
    </Canvas>
  );
}
