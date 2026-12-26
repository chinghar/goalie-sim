import { Canvas, useFrame } from '@react-three/fiber';
import { lazy, startTransition, Suspense, useEffect, useRef, useState } from 'react';
import { session } from '../ui/session';
import { currentArena } from '../ui/arena';
import { playSpeed, useStore, type Quality } from '../ui/store';
import { FP_FOV } from './coords';
import { LOOK, type ArenaId } from './look';
import { sculpting } from './sculptAhead';

// The scene's code. Players and arena are built from sculpted shapes, so they wait for those too.
const loadPlayers = () => Promise.all([import('./Actors'), import('./FarGoalie'), import('./CameraRig'), sculpting]);
const loadLow = () => Promise.all([import('./Rink'), import('./KeyLight')]).then(([{ Rink }, { KeyLight }]) => ({ low: { Rink, KeyLight }, Broadcast: null }));
const loadBroadcast = () => import('./broadcast/BroadcastStage').then((m) => ({ low: null, Broadcast: m.default }));
type Parts = { players: Awaited<ReturnType<typeof loadPlayers>>; stage: Awaited<ReturnType<typeof loadLow>> | Awaited<ReturnType<typeof loadBroadcast>> };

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
function Hold() {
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

function LowStage({ Rink, KeyLight }: NonNullable<Parts['stage']['low']>) {
  return (
    <>
      <fog attach="fog" args={['#0a0f15', 140, 360]} />
      <hemisphereLight args={['#e3f1ff', '#4d5d6e', 1.1]} />
      <KeyLight />
      <directionalLight position={[-40, 60, 30]} intensity={0.7} color="#cfe3ff" />
      {/* Fill from behind the goalie so the equipment seen in first person isn't in shadow. */}
      <directionalLight position={[130, 25, 0]} intensity={0.8} color="#dbe9f7" />
      <Rink quality="low" />
    </>
  );
}

/**
 * Arena, players and camera, mounted together in one frame. Plain state, not Suspense: React holds back a replaced
 * placeholder for 300 ms, once per part. If the broadcast code fails to load, the Low stage stands in.
 */
function Stage({ quality, arena }: { quality: Quality; arena: ArenaId }) {
  const [parts, setParts] = useState<Parts | null>(null);
  useEffect(() => {
    let live = true;
    void Promise.all([loadPlayers(), quality === 'low' ? loadLow() : loadBroadcast().catch(loadLow)]).then(([players, stage]) => { if (live) startTransition(() => setParts({ players, stage })); }); // built in slices, so clicks get through
    return () => { live = false; };
  }, [quality]);
  if (!parts) return <Hold />;
  const { players: [{ Goalie, Shooter, Skaters, Puck }, { FarGoalie }, { CameraRig }], stage: { low, Broadcast } } = parts;
  return (
    <>
      {low ? <LowStage {...low} /> : Broadcast && <Broadcast key={arena} quality={quality === 'high' ? 'high' : 'medium'} arena={arena} />}
      <Goalie /><Shooter /><Skaters /><Puck />
      <FarGoalie />
      <CameraRig />
      <Ready />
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
