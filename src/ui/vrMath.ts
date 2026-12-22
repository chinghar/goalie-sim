import { AIM_UNITS_PER_FT } from '../sim/config';
import { KEY } from '../sim/input';

// Pure math for WebXR VR tracked hands and controller inputs (no DOM/WebXR APIs, unit-tested in Node).

export const M_TO_FT = 3.28084;
const NEUTRAL_H_FT = 2.8;
const MAX_LAT_FT = 4;
const MAX_H_FT = 6;
const STICK_DEADZONE = 0.35;

export interface HandPose { x: number; y: number; z: number }
export interface VrAimOut { active: boolean; lat: number; h: number }

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/**
 * Convert left (glove) and right (blocker) XR hand/controller positions in rig-local meters
 * (+X right, +Y up from floor) into deterministic sim aim units (1/256 ft).
 * Picks the hand reaching further from the goalie's neutral chest position.
 */
export function vrAimFromHands(left: HandPose | null, right: HandPose | null, out: VrAimOut): VrAimOut {
  let chosen: HandPose | null = null;
  if (left && right) {
    const dl = (left.x * M_TO_FT) ** 2 + (left.y * M_TO_FT - NEUTRAL_H_FT) ** 2;
    const dr = (right.x * M_TO_FT) ** 2 + (right.y * M_TO_FT - NEUTRAL_H_FT) ** 2;
    chosen = dl >= dr ? left : right;
  } else {
    chosen = left ?? right;
  }
  if (!chosen) {
    out.active = false;
    out.lat = 0;
    out.h = 0;
    return out;
  }
  const latFt = clamp(chosen.x * M_TO_FT, -MAX_LAT_FT, MAX_LAT_FT);
  const hFt = clamp(chosen.y * M_TO_FT, 0, MAX_H_FT);
  out.active = true;
  out.lat = Math.round(latFt * AIM_UNITS_PER_FT);
  out.h = Math.round(hFt * AIM_UNITS_PER_FT);
  return out;
}

export interface XrPadLike {
  axes?: readonly number[];
  buttons?: readonly { pressed?: boolean }[];
}

export interface VrControlsOut { keys: number; next: boolean; replay: boolean }

/** Map xr-standard controller gamepads to sim KEY bits plus edge-triggerable next/replay buttons. */
export function vrControlsFromPads(pads: readonly (XrPadLike | null | undefined)[], out: VrControlsOut): VrControlsOut {
  let keys = 0;
  let next = false;
  let replay = false;
  for (const pad of pads) {
    if (!pad) continue;
    const ax = pad.axes ?? [];
    const sx = ax.length >= 4 ? ax[2]! : ax[0] ?? 0;
    const sy = ax.length >= 4 ? ax[3]! : ax[1] ?? 0;
    if (sx < -STICK_DEADZONE) keys |= KEY.LEFT;
    else if (sx > STICK_DEADZONE) keys |= KEY.RIGHT;
    if (sy < -STICK_DEADZONE) keys |= KEY.OUT;
    else if (sy > STICK_DEADZONE) keys |= KEY.IN;
    const b = pad.buttons ?? [];
    if (b[0]?.pressed || b[1]?.pressed) keys |= KEY.BUTTERFLY;
    if (b[4]?.pressed) next = true;
    if (b[5]?.pressed) replay = true;
  }
  out.keys = keys;
  out.next = next;
  out.replay = replay;
  return out;
}
