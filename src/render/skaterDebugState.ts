import type { Rig } from './rig';
import type { HockeyStick } from './stick';

/** Lightweight shared ref for the optional ?debugSkater=1 debug overlay & side camera (zero allocations). */
export const skaterDebugRef: {
  rig: Rig | null;
  stick: HockeyStick | null;
  phase: number;
  prog: number;
  speed: number;
  flex: number;
  stop: number;
  sideCam: boolean;
} = {
  rig: null,
  stick: null,
  phase: 0,
  prog: 0,
  speed: 0,
  flex: 0,
  stop: 0,
  sideCam: false,
};
