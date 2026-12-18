import { LOOK } from '../look';
import { ring, rowOffset, rowTop } from './arena';

const S = LOOK.stands;
export const SEAT_STRIDE = 5;

/** Integer hash to [0,1): deterministic jitter without Math.random. */
const hash = (n: number) => {
  let h = Math.imul(n ^ 0x9e3779b9, 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};

/**
 * Seat positions on the stand rows (the same rowTop/rowOffset and aisle-broken ring the stands use).
 * Per seat: x, y, z (sim frame, feet, z up), yaw (sim facing angle toward the ice), colour index.
 */
export function seatLayout(count: number): Float32Array {
  const segs = ring(S.aisleEveryFt, S.aisleWidthFt).filter((s) => !s.gap);
  const lens = segs.map((s) => Math.hypot(s.b.x - s.a.x, s.b.z - s.a.z));
  const total = lens.reduce((a, b) => a + b, 0);
  const perRow = Math.ceil(count / S.rows);
  const out = new Float32Array(count * SEAT_STRIDE);
  for (let k = 0; k < count; k++) {
    const row = k % S.rows, j = (k - row) / S.rows;
    // Odd rows are shifted half a seat so heads fall between the heads in front.
    let d = ((j + 0.25 + 0.5 * (row & 1) + 0.3 * hash(k)) / perRow) * total;
    d = Math.min(d, total - 1e-6);
    let i = 0;
    while (d > lens[i]) d -= lens[i++];
    const { a, b } = segs[i], t = d / lens[i];
    const off = rowOffset(row) + S.rowDepth * 0.5;
    // Arena frame is Three (z across); sim y is -z.
    const nx = a.nx + (b.nx - a.nx) * t, nz = a.nz + (b.nz - a.nz) * t;
    const px = a.x + (b.x - a.x) * t + nx * off, pz = a.z + (b.z - a.z) * t + nz * off;
    const o = k * SEAT_STRIDE;
    out[o] = px; out[o + 1] = -pz; out[o + 2] = rowTop(row);
    out[o + 3] = Math.atan2(nz, -nx) + (hash(k + 7919) - 0.5) * 0.3; // facing the ice
    out[o + 4] = Math.floor(hash(k + 104729) * LOOK.crowd.palette.length);
  }
  return out;
}
