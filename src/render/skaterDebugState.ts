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
  /** What the legs do: which one pushes (0..2), how hard, striding or gliding, stopping, backward; and the lean (rad). */
  leg: number; push: number; stride: number; skid: number; back: number;
  edge: number;
  sideCam: boolean;
} = {
  rig: null,
  stick: null,
  phase: 0,
  prog: 0,
  speed: 0,
  flex: 0,
  leg: 0, push: 0, stride: 0, skid: 0, back: 0,
  edge: 0,
  sideCam: false,
};
