import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { session } from '../ui/session';
import { useStore } from '../ui/store';
import { skaterDebugRef } from './skaterDebugState';

const JOINT_COUNT = 18;
const JOINT_COLORS = [
  '#ffffff', // pelvis
  '#38bdf8', '#38bdf8', '#38bdf8', '#22d3ee', // L hip, knee, ankle, blade
  '#fb923c', '#fb923c', '#fb923c', '#facc15', // R hip, knee, ankle, blade
  '#34d399', '#34d399', '#4ade80', // L shoulder, elbow, hand
  '#f472b6', '#f472b6', '#fb7185', // R shoulder, elbow, hand
  '#a78bfa', '#a78bfa', '#ef4444', // stick topHand, bottomHand, heel
];

/** 3D joint sphere overlay rendered over the shooter rig when ?debugSkater=1 is active. */
export function SkaterDebugOverlay() {
  const state = useMemo(() => {
    const geo = new THREE.SphereGeometry(0.11, 8, 6);
    const mat = new THREE.MeshBasicMaterial({ depthTest: false, transparent: true, opacity: 0.92 });
    const mesh = new THREE.InstancedMesh(geo, mat, JOINT_COUNT);
    mesh.renderOrder = 999;
    mesh.frustumCulled = false;
    const col = new THREE.Color();
    for (let i = 0; i < JOINT_COUNT; i++) mesh.setColorAt(i, col.set(JOINT_COLORS[i] ?? '#fff'));
    return { mesh, geo, mat, dummy: new THREE.Object3D(), v: new THREE.Vector3() };
  }, []);

  useEffect(() => () => { state.mesh.dispose(); state.geo.dispose(); state.mat.dispose(); }, [state]);

  useFrame(() => {
    const rig = skaterDebugRef.rig;
    const stick = skaterDebugRef.stick;
    if (!rig || !stick) { state.mesh.visible = false; return; }
    state.mesh.visible = true;
    const { mesh, dummy, v } = state;
    const setObj = (idx: number, obj: THREE.Object3D) => {
      obj.getWorldPosition(v);
      dummy.position.copy(v);
      dummy.scale.setScalar(1);
      dummy.updateMatrix();
      mesh.setMatrixAt(idx, dummy.matrix);
    };
    const setStickPt = (idx: number, local: THREE.Vector3) => {
      v.copy(local);
      stick.root.localToWorld(v);
      dummy.position.copy(v);
      dummy.scale.setScalar(0.9);
      dummy.updateMatrix();
      mesh.setMatrixAt(idx, dummy.matrix);
    };
    setObj(0, rig.pelvis);
    setObj(1, rig.legL.hip); setObj(2, rig.legL.knee); setObj(3, rig.legL.ankle); setObj(4, rig.legL.blade);
    setObj(5, rig.legR.hip); setObj(6, rig.legR.knee); setObj(7, rig.legR.ankle); setObj(8, rig.legR.blade);
    setObj(9, rig.armL.shoulder); setObj(10, rig.armL.elbow); setObj(11, rig.armL.hand);
    setObj(12, rig.armR.shoulder); setObj(13, rig.armR.elbow); setObj(14, rig.armR.hand);
    setStickPt(15, stick.topHand); setStickPt(16, stick.bottomHand); setStickPt(17, stick.heelLocal);
    mesh.instanceMatrix.needsUpdate = true;
  });

  return <primitive object={state.mesh} />;
}

const PHASE_NAMES = ['Ready', 'Approach/Stride', 'Load/Drive', 'Release/Follow'];

/** Compact floating HUD controls for ?debugSkater=1: Pause, Slow-mo, Step, Side/Goalie camera & telemetry. */
export function SkaterDebugHud() {
  const [paused, setPaused] = useState(false);
  const [sideCam, setSideCam] = useState(false);
  const timeScale = useStore((s) => s.settings.timeScale);
  const setSettings = useStore((s) => s.setSettings);
  const infoRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let raf = 0;
    const tick = () => {
      if (infoRef.current) {
        const d = skaterDebugRef;
        const legs = d.skid > 0.5 ? 'Stop' : d.stride < 0.4 ? 'Glide' : `${d.leg < 1 ? 'Left' : 'Right'} push ${(d.push * 100).toFixed(0)}%`;
        infoRef.current.textContent =
          `${legs}${d.back ? ' (backward)' : ''} · ${d.speed.toFixed(1)} ft/s · lean ${(d.edge * 57.3).toFixed(0)}° · ${PHASE_NAMES[d.phase] ?? d.phase} · flex ${(d.flex * 100).toFixed(0)}%`;
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => { cancelAnimationFrame(raf); skaterDebugRef.sideCam = false; };
  }, []);

  const togglePause = () => {
    const next = !paused;
    session.paused = next;
    setPaused(next);
  };
  const stepFrame = () => {
    session.paused = false;
    session.advance(1 / 60, 0.5);
    session.paused = true;
    setPaused(true);
  };
  const toggleCam = () => {
    const next = !sideCam;
    skaterDebugRef.sideCam = next;
    setSideCam(next);
  };

  return (
    <div
      data-testid="skater-debug-hud"
      style={{
        position: 'fixed', left: 16, top: 52, zIndex: 50, padding: '8px 10px', borderRadius: 6,
        background: 'rgba(6, 10, 16, 0.92)', border: '1px solid rgba(56, 189, 248, 0.5)',
        fontFamily: 'monospace', fontSize: 11, color: '#e2e8f0', display: 'flex', flexDirection: 'column', gap: 6,
      }}
    >
      <div ref={infoRef}>Glide · 0.0 ft/s · lean 0° · Ready · flex 0%</div>
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
        <button type="button" onClick={togglePause} style={{ padding: '3px 7px', cursor: 'pointer' }}>{paused ? 'Resume' : 'Pause'}</button>
        <button type="button" onClick={stepFrame} style={{ padding: '3px 7px', cursor: 'pointer' }}>Step</button>
        {([1, 0.5, 0.25] as const).map((s) => (
          <button key={s} type="button" onClick={() => setSettings({ timeScale: s })}
            style={{ padding: '3px 7px', cursor: 'pointer', fontWeight: timeScale === s ? 700 : 400 }}>{s}x</button>
        ))}
        <button type="button" onClick={toggleCam} style={{ padding: '3px 7px', cursor: 'pointer' }}>{sideCam ? 'Goalie cam' : 'Side cam'}</button>
      </div>
    </div>
  );
}
