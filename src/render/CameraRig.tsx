import { useFrame, useThree } from '@react-three/fiber';
import { useMemo } from 'react';
import * as THREE from 'three';
import { DEFAULT_CONFIG, NET, PUCK, RINK } from '../sim/config';
import { S_GOALIE, S_LOOK, S_PUCK, S_SHOOTER } from '../sim/snapshot';
import { session } from '../ui/session';
import { useStore } from '../ui/store';
import { FP_PITCH, REPLAY_FOV, toThree } from './coords';
import { FEEDBACK, prefersReducedMotion } from './feedbackConfig';
import { feedbackState } from './feedbackState';
import { LOOK } from './look';
import { skaterDebugRef } from './skaterDebugState';

/** Subtle damped camera shake offset (ft) for save/goal/post impacts, respecting reduced motion & steady camera. */
function applyShake(cam: THREE.PerspectiveCamera, steady: boolean): void {
  const k = feedbackState.kind;
  if (k === 'none' || steady || prefersReducedMotion()) return;
  const dur = k === 'goal' ? FEEDBACK.shake.goalMs : k === 'post' ? FEEDBACK.shake.postMs : FEEDBACK.shake.saveMs;
  const elapsed = performance.now() - feedbackState.t0;
  if (elapsed < 0 || elapsed >= dur) return;
  const amp = (k === 'goal' ? FEEDBACK.shake.goalAmpFt : k === 'post' ? FEEDBACK.shake.postAmpFt : FEEDBACK.shake.saveAmpFt) * (1 - elapsed / dur);
  const t = elapsed * 0.085;
  cam.position.x += Math.sin(t * 2.1) * amp * 0.6;
  cam.position.y += Math.cos(t * 2.7) * amp;
  cam.position.z += Math.sin(t * 1.9 + 1.1) * amp;
}

/** Live: first person from the goalie's eyes. Replay: goalie, shooter or overhead camera. */
export function CameraRig() {
  const camera = useThree((s) => s.camera) as THREE.PerspectiveCamera;
  const look = useMemo(() => new THREE.Vector3(), []);
  const smoothRoll = useMemo(() => ({ v: 0 }), []);
  const otCam = useMemo(() => ({ leadX: 0, leadY: 0, orbit: 0 }), []);
  useFrame((_, dt) => {
    const v = session.view;
    const st = useStore.getState();
    if (st.vrActive) return; // WebXR headset + VrRig control the camera in VR
    // Predictive broadcast TV tracking camera for continuous 3-on-3 sudden-death overtime.
    if (st.ot?.active && st.ot.cam === 'broadcast') {
      const px = v[S_PUCK] ?? 0, py = v[S_PUCK + 1] ?? 0;
      const pvx = (session.cur[S_PUCK] - session.prev[S_PUCK]) * 240;
      const pvy = (session.cur[S_PUCK + 1] - session.prev[S_PUCK + 1]) * 240;
      const otGoal = !!st.ot.winner;
      const stepDt = Math.min(dt, 0.05);
      const steady = st.settings.a11y.steadyCamera || prefersReducedMotion();

      // Predictive velocity lead keeps passing lanes & attacking net framed ahead of odd-man rushes.
      const tgtLeadX = steady || otGoal ? 0 : Math.max(-14, Math.min(14, pvx * 0.28));
      const tgtLeadY = steady || otGoal ? 0 : Math.max(-8, Math.min(8, pvy * 0.22));
      const lk = 1 - Math.exp(-stepDt * 3.8);
      otCam.leadX += (tgtLeadX - otCam.leadX) * lk;
      otCam.leadY += (tgtLeadY - otCam.leadY) * lk;

      const focusX = Math.max(-84, Math.min(84, px + otCam.leadX));
      const focusY = Math.max(-36, Math.min(36, py + otCam.leadY));
      const nearCrease = Math.abs(px) > 58;
      const fovTarget = otGoal ? 39 : nearCrease ? 43 : 51;
      if (Math.abs(camera.fov - fovTarget) > 0.1) { camera.fov += (fovTarget - camera.fov) * Math.min(1, stepDt * 3.5); camera.updateProjectionMatrix(); }

      let tx = Math.max(-62, Math.min(62, focusX * 0.72));
      let ty = otGoal ? 26 : nearCrease ? 33 : 43;
      let tz = otGoal ? 42 : nearCrease ? 50 : 65;
      if (otGoal && !steady) {
        otCam.orbit += stepDt * 0.35;
        tx += Math.sin(otCam.orbit) * 14;
        tz += (Math.cos(otCam.orbit) - 1) * 8;
      } else {
        otCam.orbit = 0;
      }
      const k = 1 - Math.exp(-stepDt * 4.2);
      camera.position.x += (tx - camera.position.x) * k;
      camera.position.y += (ty - camera.position.y) * k;
      camera.position.z += (tz - camera.position.z) * k;
      toThree(focusX * 0.88, focusY * 0.65, 2.2, look);
      camera.lookAt(look);
      applyShake(camera, st.settings.a11y.steadyCamera);
      return;
    }
    // Optional ?debugSkater=1 side-view camera tracking the shooter laterally for stride & shot inspection.
    if (skaterDebugRef.sideCam && skaterDebugRef.rig) {
      if (camera.fov !== 46) { camera.fov = 46; camera.updateProjectionMatrix(); }
      skaterDebugRef.rig.pelvis.getWorldPosition(look);
      const fc = v[S_SHOOTER + 2], fs = v[S_SHOOTER + 3];
      // Stand 10.5 ft to the shooter's side (perpendicular to facing) at waist height.
      camera.position.set(look.x + fs * 10.5 - fc * 1.2, 3.0, look.z + fc * 10.5 + fs * 1.2);
      look.y = 2.6;
      camera.lookAt(look);
      return;
    }
    const mode = st.replayActive ? st.camera : 'goalie';
    const crease = mode === 'goalie' && !st.replayActive && st.settings.liveCamera === 'crease';
    const fov = crease ? LOOK.creaseCam.fovDeg : mode === 'goalie' ? st.settings.a11y.fovDeg : REPLAY_FOV;
    if (camera.fov !== fov) {
      camera.fov = fov;
      camera.updateProjectionMatrix();
    }
    if (mode === 'goalie') {
      const e = session.camEye; // view's eye, smoothed when steady camera is on
      const a = v[S_GOALIE + 2];
      const h = !st.replayActive && session.head.active ? session.head : null;
      if (crease) {
        const C = LOOK.creaseCam;
        const ca = Math.cos(a), sa = Math.sin(a);
        const cx = Math.min(RINK.halfLength - 1.5, v[S_GOALIE] + ca * C.backFt - (h ? sa * h.leanY : 0));
        const cy = v[S_GOALIE + 1] + sa * C.backFt + (h ? ca * h.leanY : 0);
        toThree(cx, cy, e[2] + C.upFt + (h ? h.leanZ : 0), camera.position);
        // Subtle puck-aware look bias (+/- 1.2 ft) for natural sports-broadcast framing without interfering with aim.
        const puckBiasY = !st.settings.a11y.steadyCamera && !prefersReducedMotion()
          ? Math.max(-1.2, Math.min(1.2, (v[S_PUCK + 1] - v[S_GOALIE + 1]) * 0.08))
          : 0;
        toThree(v[S_GOALIE] - ca * C.lookAheadFt, v[S_GOALIE + 1] - sa * C.lookAheadFt + puckBiasY, 1.85, look);
        camera.lookAt(look);
        applyShake(camera, st.settings.a11y.steadyCamera);
        return;
      }
      // Goalie's local right vector in sim coords is (-sin(a), cos(a)).
      toThree(e[0] - (h ? Math.sin(a) * h.leanY : 0), e[1] + (h ? Math.cos(a) * h.leanY : 0), e[2] + (h ? h.leanZ : 0), camera.position);
      // Subtle first-person lateral weight-shift roll during crease pushes (off when Steady Camera or reduced motion is active).
      let targetRoll = 0;
      if (!st.settings.a11y.steadyCamera && !prefersReducedMotion()) {
        const dvx = (session.cur[S_GOALIE] - session.prev[S_GOALIE]) * 240;
        const dvy = (session.cur[S_GOALIE + 1] - session.prev[S_GOALIE + 1]) * 240;
        const latV = dvx * -Math.sin(a) + dvy * Math.cos(a);
        targetRoll = Math.max(-0.032, Math.min(0.032, -latV * 0.0022));
      }
      smoothRoll.v += (targetRoll - smoothRoll.v) * (1 - Math.exp(-Math.min(dt, 0.05) * 14));
      camera.rotation.order = 'YXZ';
      // Sim facing angle is PI + alpha; a Three camera looks down -Z, so subtract PI/2.
      camera.rotation.set(-(FP_PITCH + v[S_LOOK]) + (h ? h.pitch : 0), Math.PI + a - Math.PI / 2 + (h ? h.yaw : 0), smoothRoll.v);
      applyShake(camera, st.settings.a11y.steadyCamera);
      return;
    }
    if (mode === 'puck') {
      // From the release point, at puck height: the net as the shooter's puck sees it.
      toThree(v[S_SHOOTER], v[S_SHOOTER + 1], PUCK.halfThickness * 4, camera.position);
      toThree(RINK.goalLineX, 0, NET.height / 2, look);
    } else if (mode === 'shooter') {
      const fc = v[S_SHOOTER + 2], fs = v[S_SHOOTER + 3];
      // Behind and to the side away from the puck, so the shooter's body doesn't block the net.
      const ps = v[S_SHOOTER + 7] === 3 ? -v[S_SHOOTER + 6] : v[S_SHOOTER + 6];
      const back = DEFAULT_CONFIG.shooter.carryForward + 8, side = -ps * 5.5;
      toThree(v[S_SHOOTER] - fc * back + fs * side, v[S_SHOOTER + 1] - fs * back - fc * side, 7.5, camera.position);
      toThree(RINK.goalLineX, 0, NET.height / 2, look);
    } else {
      // Straight down over the shot, with sim +y as screen up: the shot runs left to right mid-screen.
      const mid = (v[S_SHOOTER] + RINK.goalLineX) / 2, midY = v[S_SHOOTER + 1] / 2;
      toThree(mid, midY, 42, camera.position);
      toThree(mid, midY, 0, look);
      camera.up.set(0, 0, -1);
      camera.lookAt(look);
      camera.up.set(0, 1, 0);
      return;
    }
    camera.lookAt(look);
  });
  return null;
}
