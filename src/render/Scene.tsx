import { Canvas, useFrame } from '@react-three/fiber';
import { Component, lazy, Suspense, useEffect, useRef, type ReactNode } from 'react';
import { session } from '../ui/session';
import { currentArena } from '../ui/arena';
import { playSpeed, useStore, type Quality } from '../ui/store';
import { FP_FOV } from './coords';
import { LOOK } from './look';
import { sculpting } from './sculptAhead';

// Everything built from sculpted shapes waits for them; its code loads meanwhile.
const Actors = lazy(() => Promise.all([import('./Actors'), sculpting]).then(([m]) => ({
  default: () => (<><m.Goalie /><m.Shooter /><m.Skaters /><m.Puck /></>),
})));
const CameraRig = lazy(() => import('./CameraRig').then((m) => ({ default: m.CameraRig })));
const KeyLight = lazy(() => import('./KeyLight').then((m) => ({ default: m.KeyLight })));

const Rink = lazy(() => import('./Rink').then((m) => ({ default: m.Rink })));
const BroadcastStage = lazy(() => Promise.all([import('./broadcast/BroadcastStage'), sculpting]).then(([m]) => m));
const AnalysisOverlay = lazy(() => import('./AnalysisOverlay').then((m) => ({ default: m.AnalysisOverlay })));
const ClipTap = lazy(() => import('./ClipTap').then((m) => ({ default: m.ClipTap })));
const FarGoalie = lazy(() => Promise.all([import('./FarGoalie'), sculpting]).then(([m]) => ({ default: m.FarGoalie })));
const VrRig = lazy(() => import('./VrRig').then((m) => ({ default: m.VrRig })));
const SkaterDebugOverlay = lazy(() => import('./SkaterDebug').then((m) => ({ default: m.SkaterDebugOverlay })));
const DEBUG_SKATER = typeof location !== 'undefined' && new URLSearchParams(location.search).get('debugSkater') === '1';

/** Only guards the lazy broadcast chunk: a failed load falls back to the Low scene instead of unmounting the app. */
class ChunkGuard extends Component<{ fallback: ReactNode; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() { return this.state.failed ? this.props.fallback : this.props.children; }
}

function Driver() {
  // Runs before the other frame callbacks: advance the sim, then everything reads session.view.
  // A shot started while the players are still loading waits for them.
  useFrame((_, dt) => { const st = useStore.getState(); if (st.sceneReady) session.advance(dt, playSpeed(st)); }, -1);
  return null;
}

/** Marks the scene ready once its parts have loaded and drawn a few frames, so the menu can fade it in whole. */
function Ready({ quality }: { quality: Quality }) {
  const frames = useRef(-1);
  useEffect(() => {
    const parts = [import('./Actors'), import('./CameraRig'), sculpting, quality === 'low' ? import('./Rink') : import('./broadcast/BroadcastStage')];
    void Promise.allSettled(parts).then(() => { frames.current = 0; });
  }, [quality]);
  useFrame(() => {
    if (frames.current < 0 || frames.current > 4) return;
    if (++frames.current === 4) useStore.getState().set({ sceneReady: true });
  });
  return null;
}

/** Today's scene, kept as is: Low always, and the placeholder while the broadcast chunk loads. */
function LowStage({ quality }: { quality: Quality }) {
  return (
    <>
      <fog attach="fog" args={['#0a0f15', 140, 360]} />
      <hemisphereLight args={['#e3f1ff', '#4d5d6e', 1.1]} />
      <Suspense fallback={null}><KeyLight /></Suspense>
      <directionalLight position={[-40, 60, 30]} intensity={0.7} color="#cfe3ff" />
      {/* Fill from behind the goalie so the equipment seen in first person isn't in shadow. */}
      <directionalLight position={[130, 25, 0]} intensity={0.8} color="#dbe9f7" />
      <Suspense fallback={null}><Rink quality={quality} /></Suspense>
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
      {quality === 'low' ? <LowStage quality={quality} /> : (
        <ChunkGuard fallback={<LowStage quality={quality} />}>
          <Suspense fallback={<LowStage quality={quality} />}>
            <BroadcastStage key={arena} quality={quality} arena={arena} />
          </Suspense>
        </ChunkGuard>
      )}
      <Suspense fallback={null}><Actors /></Suspense>
      <Suspense fallback={null}><FarGoalie /></Suspense>
      <Suspense fallback={null}><AnalysisOverlay /></Suspense>
      <Suspense fallback={null}><ClipTap /></Suspense>
      <Suspense fallback={null}><CameraRig /></Suspense>
      {DEBUG_SKATER && <Suspense fallback={null}><SkaterDebugOverlay /></Suspense>}
      {vrActive && <Suspense fallback={null}><VrRig /></Suspense>}
      <Driver />
      <Ready quality={quality} />
    </Canvas>
  );
}
