import { NET, RINK } from '../sim/config';

// Pure coordinate math for the top-right Crease Radar (no DOM/browser APIs, unit-tested in Node).
// Orientation: down-ice (-x in sim) is UP (-svgY); goalie's right (+y in sim) is RIGHT (+svgX).

export const RADAR = {
  w: 104,
  h: 82,
  cx: 52, // center of net (y = 0)
  goalY: 66, // goal line (x = 89)
  scale: 4, // px per ft
  creaseRadiusFt: 6, // regulation 6 ft crease radius
  pad: 6, // interior margin for clamped dots
  postThresholdFt: NET.halfWidth - 0.3, // 2.7 ft: anchored on or past a post
  postNearFt: 0.45, // within this distance of ±3 ft post
} as const;

export interface RadarOut {
  gx: number;
  gy: number;
  px: number;
  py: number;
  coneX1: number;
  coneY1: number;
  coneX2: number;
  coneY2: number;
  postEdge: -1 | 0 | 1; // -1 left post, +1 right post, 0 inside crease
  postTight: boolean;
}

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/** Map sim feet (gx, gy, alpha, px, py) into SVG coordinates (mutates `out` in-place for zero allocations). */
export function computeRadar(gx: number, gy: number, alpha: number, px: number, py: number, out: RadarOut): RadarOut {
  const { w, h, cx, goalY, scale, pad } = RADAR;
  const rx = clamp(cx + gy * scale, pad, w - pad);
  const ry = clamp(goalY - (RINK.goalLineX - gx) * scale, pad, h - pad);

  // Project puck/shooter along the ray from net center so off-radar shots point along the true angle.
  const rawPx = cx + py * scale;
  const rawPy = goalY - (RINK.goalLineX - px) * scale;
  let clampedPx = rawPx;
  let clampedPy = rawPy;
  const dx = rawPx - cx;
  const dy = rawPy - goalY;
  let t = 1;
  if (rawPx < pad && dx < 0) t = Math.min(t, (pad - cx) / dx);
  else if (rawPx > w - pad && dx > 0) t = Math.min(t, (w - pad - cx) / dx);
  if (rawPy < pad && dy < 0) t = Math.min(t, (pad - goalY) / dy);
  else if (rawPy > h - pad && dy > 0) t = Math.min(t, (h - pad - goalY) / dy);
  if (t < 1) {
    clampedPx = cx + dx * t;
    clampedPy = goalY + dy * t;
  }

  // Goalie facing angle: alpha = 0 faces straight down-ice (-x -> SVG up (0, -1)); +alpha turns toward +y (SVG right).
  const coneLen = 14;
  const halfSpread = 0.42;
  const a1 = alpha - halfSpread;
  const a2 = alpha + halfSpread;

  out.gx = rx;
  out.gy = ry;
  out.px = clampedPx;
  out.py = clampedPy;
  out.coneX1 = rx + Math.sin(a1) * coneLen;
  out.coneY1 = ry - Math.cos(a1) * coneLen;
  out.coneX2 = rx + Math.sin(a2) * coneLen;
  out.coneY2 = ry - Math.cos(a2) * coneLen;
  out.postEdge = gy <= -RADAR.postThresholdFt ? -1 : gy >= RADAR.postThresholdFt ? 1 : 0;
  out.postTight = Math.abs(Math.abs(gy) - NET.halfWidth) <= RADAR.postNearFt && RINK.goalLineX - gx <= 3.5;
  return out;
}
