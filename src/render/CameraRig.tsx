import { useFrame, useThree } from '@react-three/fiber';
import { useMemo } from 'react';
import * as THREE from 'three';
import { DEFAULT_CONFIG, NET, PUCK, RINK } from '../sim/config';
import { S_GOALIE, S_PUCK, S_SHOOTER } from '../sim/snapshot';
import { session } from '../ui/session';
import { useStore } from '../ui/store';
import { REPLAY_FOV, toThree } from './coords';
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
  const smoothLook = useMemo(() => new THREE.Vector3(), []);
  const hasSmoothLook = useMemo(() => ({ v: false }), []);
  useFrame((_, dt) => {
    const v = session.view;
    const st = useStore.getState();
    if (st.vrActive) return; // WebXR headset + VrRig control the camera in VR
    // Dynamic broadcast TV tracking camera for continuous 3-on-3 sudden-death overtime.
    if (st.ot?.active && st.ot.cam === 'broadcast') {
      const px = v[S_PUCK] ?? 0, py = v[S_PUCK + 1] ?? 0;
      const nearCrease = Math.abs(px) > 60;
      const fovTarget = nearCrease ? 44 : 50;
      if (Math.abs(camera.fov - fovTarget) > 0.1) { camera.fov += (fovTarget - camera.fov) * Math.min(1, dt * 4); camera.updateProjectionMatrix(); }
      const tx = Math.max(-62, Math.min(62, px * 0.72));
      const ty = nearCrease ? 34 : 44;
      const tz = nearCrease ? 52 : 66;
      const k = 1 - Math.exp(-Math.min(dt, 0.05) * 4.5);
      camera.position.x += (tx - camera.position.x) * k;
      camera.position.y += (ty - camera.position.y) * k;
      camera.position.z += (tz - camera.position.z) * k;
      toThree(px * 0.88, py * 0.65, 2.2, look);
      camera.lookAt(look);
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
      const px = v[S_PUCK] ?? 0;
      const py = v[S_PUCK + 1] ?? 0;
      const pz = Math.max(0.45, Math.min(8.5, (v[S_PUCK + 2] ?? 0.2) + 0.35));
      if (crease) {
        const C = LOOK.creaseCam;
        const ca = Math.cos(a), sa = Math.sin(a);
        const cx = Math.min(RINK.halfLength - 1.5, v[S_GOALIE] + ca * C.backFt - (h ? sa * h.leanY : 0));
        const cy = v[S_GOALIE + 1] + sa * C.backFt + (h ? ca * h.leanY : 0);
        toThree(cx, cy, e[2] + C.upFt + (h ? h.leanZ : 0), camera.position);
      } else {
        // Goalie's local right vector in sim coords is (-sin(a), cos(a)).
        toThree(e[0] - (h ? Math.sin(a) * h.leanY : 0), e[1] + (h ? Math.cos(a) * h.leanY : 0), e[2] + (h ? h.leanZ : 0), camera.position);
      }

      // Always track the live puck position smoothly; if puck is tucked right under the camera eye,
      // extend slightly along the horizontal vector to the puck so the view never flips vertically.
      const ex = crease ? v[S_GOALIE] : e[0];
      const ey = crease ? v[S_GOALIE + 1] : e[1];
      const dx = px - ex, dy = py - ey;
      const horiz = Math.hypot(dx, dy);
      let tx = px, ty = py;
      if (horiz < 2.2) {
        const ux = horiz > 0.05 ? dx / horiz : -Math.cos(a);
        const uy = horiz > 0.05 ? dy / horiz : -Math.sin(a);
        tx = ex + ux * 2.2;
        ty = ey + uy * 2.2;
      }
      toThree(tx, ty, pz, look);
      const trackRate = st.settings.a11y.steadyCamera ? 14 : 22;
      const k = 1 - Math.exp(-Math.min(dt, 0.05) * trackRate);
      if (!hasSmoothLook.v || smoothLook.distanceToSquared(look) > 1600) {
        smoothLook.copy(look);
        hasSmoothLook.v = true;
      } else {
        smoothLook.lerp(look, k);
      }

      camera.lookAt(smoothLook);
      if (h) {
        camera.rotation.order = 'YXZ';
        camera.rotation.y += h.yaw;
        camera.rotation.x += h.pitch;
      }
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
