import type { Rig } from './rig';
import type { SkateState } from './skateController';
import type { HockeyStick } from './stick';

/** Lightweight shared ref for the optional ?debugSkater=1 debug overlay & side camera (zero allocations). */
export const skaterDebugRef: {
  rig: Rig | null;
  stick: HockeyStick | null;
  phase: number;
  prog: number;
  speed: number;
  accel: number;
  turn: number;
  flex: number;
  stop: number;
  strideLen: number;
  edgeAngle: number;
  skateState: SkateState;
  sideCam: boolean;
  /** Optional developer-only showcase state override (null = live sim). */
  showcaseState: SkateState | null;
} = {
  rig: null,
  stick: null,
  phase: 0,
  prog: 0,
  speed: 0,
  accel: 0,
  turn: 0,
  flex: 0,
  stop: 0,
  strideLen: 5.8,
  edgeAngle: 0,
  skateState: 'idle',
  sideCam: false,
  showcaseState: null,
};
