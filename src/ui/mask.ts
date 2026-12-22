import { LOOK } from '../render/look';
import type { CameraMode, LiveCamera } from './store';

/** Whether a screen point (x, y in 0..1) lies in the mask view's clear oval. */
export function insideClear(x: number, y: number): boolean {
  const { rx, ry } = LOOK.mask.clear;
  const dx = (x - 0.5) / rx, dy = (y - 0.5) / ry;
  return dx * dx + dy * dy < 1;
}

/** Mask view shows on the play screen with the first-person goalie camera (live play, or a replay on the goalie camera). */
export function maskShown(st: { screen: string; replayActive: boolean; camera: CameraMode; settings: { maskView: boolean; liveCamera?: LiveCamera } }): boolean {
  if (!st.replayActive && st.settings.liveCamera === 'crease') return false;
  return st.settings.maskView && st.screen === 'play' && (st.replayActive ? st.camera : 'goalie') === 'goalie';
}
