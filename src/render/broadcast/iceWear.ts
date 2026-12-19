import { RINK } from '../../sim/config';
import { createRng, nextFloat, range } from '../../sim/rng';
import { LOOK } from '../look';

export interface WearStroke { x: number; y: number; len: number; angle: number; alpha: number }

/** Fixed list of skate-mark strokes in rink feet: dense in both creases and slots, light elsewhere. */
export function wearStrokes(scale = 1): WearStroke[] {
  const r = createRng(20261218);
  const nc = Math.round(LOOK.ice.creaseStrokes * scale), ns = Math.round(LOOK.ice.slotStrokes * scale), nr = Math.round(LOOK.ice.rinkStrokes * scale);
  const mx = RINK.halfLength - 12, my = RINK.halfWidth - 3;
  const out: WearStroke[] = [];
  const add = (x: number, y: number, long: number) => {
    const side = nextFloat(r) < 0.5 ? -1 : 1;
    out.push({
      x: Math.max(-mx, Math.min(mx, side * x)), y: Math.max(-my, Math.min(my, y)),
      len: range(r, 1.5, long), angle: range(r, 0, Math.PI), alpha: range(r, 0.4, 1),
    });
  };
  for (let i = 0; i < nc; i++) add(RINK.goalLineX - range(r, 1, 9), range(r, -8, 8), 5); // creases
  for (let i = 0; i < ns; i++) add(range(r, 58, 86), range(r, -13, 13), 9); // slots
  for (let i = 0; i < nr; i++) {
    out.push({ x: range(r, -mx, mx), y: range(r, -my, my), len: range(r, 3, 14), angle: range(r, 0, Math.PI), alpha: range(r, 0.2, 0.6) });
  }
  return out;
}

/** Mean fraction the strokes darken the white ice texture (each stroke is one pixel wide). For the puck-visibility check. */
export function iceDarkening(strokes: WearStroke[], wearAlpha: number, wearColor: string, pxPerFt: number): number {
  const n = parseInt(wearColor.slice(1), 16);
  const lum = (0.2126 * (n >> 16) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255)) / 255;
  let ink = 0;
  for (const s of strokes) ink += s.len * pxPerFt * wearAlpha * s.alpha * (1 - lum);
  return ink / (2 * RINK.halfLength * pxPerFt * 2 * RINK.halfWidth * pxPerFt);
}
