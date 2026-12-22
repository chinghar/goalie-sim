import { LOOK } from '../render/look';

// Pure math for experimental webcam head tracking (no DOM/browser APIs, unit-tested in Node).

export interface FacePoint { x: number; y: number }
export interface HeadOffset { leanY: number; leanZ: number; yaw: number; pitch: number }

const H = LOOK.headTrack;
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const deadzone = (v: number, d: number) => (Math.abs(v) <= d ? 0 : (Math.sign(v) * (Math.abs(v) - d)) / (1 - d));

/**
 * Fallback face-centroid detector on a small RGBA buffer (e.g. 64x48):
 * finds the center-weighted centroid of YCbCr skin-tone pixels, or null if too few match.
 */
export function findFaceCenter(rgba: Uint8ClampedArray, w: number, h: number): FacePoint | null {
  const minCount = Math.max(12, Math.floor(w * h * 0.015));
  let sumX = 0, sumY = 0, sumW = 0, count = 0;
  for (let y = 0; y < h; y++) {
    const ny = (y + 0.5) / h - 0.5;
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const r = rgba[i]!, g = rgba[i + 1]!, b = rgba[i + 2]!;
      const luma = 0.299 * r + 0.587 * g + 0.114 * b;
      if (luma <= 45) continue;
      const cb = 128 - 0.168736 * r - 0.331264 * g + 0.5 * b;
      const cr = 128 + 0.5 * r - 0.418688 * g - 0.081312 * b;
      if (cb < 77 || cb > 127 || cr < 133 || cr > 173) continue;
      const nx = (x + 0.5) / w - 0.5;
      const weight = 1 / (1 + 2 * (nx * nx + ny * ny));
      sumX += (x + 0.5) * weight;
      sumY += (y + 0.5) * weight;
      sumW += weight;
      count++;
    }
  }
  if (count < minCount || sumW <= 0) return null;
  return { x: sumX / sumW / w, y: sumY / sumW / h };
}

export interface HeadFilter {
  update: (raw: FacePoint | null, strength: number) => HeadOffset;
  recenter: () => void;
  reset: () => void;
}

/** Smooths raw normalized face coordinates (0..1) into camera eye-lean and look offsets. */
export function createHeadFilter(): HeadFilter {
  let calibrated = false;
  let cx = 0.5, cy = 0.5;
  let sx = 0, sy = 0;
  let lost = 0;
  let lastRaw: FacePoint | null = null;

  const output = (strength: number): HeadOffset => {
    const s = clamp(strength, 0.3, 1);
    return {
      leanY: sx * H.maxLeanFt * s,
      leanZ: sy * H.maxDropFt * s,
      yaw: -sx * H.maxYawRad * s,
      pitch: sy * H.maxPitchRad * s,
    };
  };

  return {
    update(raw, strength) {
      if (raw) {
        if (!calibrated) { cx = raw.x; cy = raw.y; calibrated = true; }
        lastRaw = raw;
        lost = 0;
        const tx = deadzone(clamp((cx - raw.x) * 2.4, -1, 1), H.deadzone);
        const ty = deadzone(clamp((cy - raw.y) * 2.4, -1, 1), H.deadzone);
        sx += (tx - sx) * H.smooth;
        sy += (ty - sy) * H.smooth;
      } else if (++lost > 8) {
        sx *= 1 - H.lostDecay;
        sy *= 1 - H.lostDecay;
      }
      return output(strength);
    },
    recenter() {
      if (lastRaw) { cx = lastRaw.x; cy = lastRaw.y; }
      else calibrated = false;
      sx = 0; sy = 0;
    },
    reset() {
      calibrated = false; cx = 0.5; cy = 0.5; sx = 0; sy = 0; lost = 0; lastRaw = null;
    },
  };
}
