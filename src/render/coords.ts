import type { Vector3 } from 'three';

/**
 * The one conversion from sim axes (x along the rink, y across, z up; feet)
 * to Three.js axes (Y up): three = (x, z, -y). Both are right-handed.
 * A sim facing angle theta (atan2(fy, fx)) is the Three.js rotation.y.
 */
export function toThree(x: number, y: number, z: number, out: Vector3): Vector3 {
  return out.set(x, z, -y);
}

/** First-person camera. */
export const FP_FOV = 75; // vertical degrees
export const FP_PITCH = 0.24; // radians down from level
/** Mouse aim: the cursor ray meets a vertical plane this far ahead of the eye. */
export const AIM_PLANE_DIST = 2.2;
export const REPLAY_FOV = 50;

/** The menu camera is on: every screen but play. Settings opened from the menu shows the live view, to preview it. */
export const onMenuCam = (st: { screen: string; panel: string | null }): boolean => st.screen !== 'play' && st.panel !== 'settings' && st.panel !== 'controls';
