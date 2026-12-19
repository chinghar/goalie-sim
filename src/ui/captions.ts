// Captions for sound events: a small ring of recent events. No browser APIs, no allocation per push.
import type { SimEventKind } from '../sim/events';

export const CAPTION: Record<SimEventKind, string> = {
  stick: '[stick]', puck: '[pads]', post: '[post]', skate: '[skates]', board: '[boards]', net: '[net]',
};
export const CAPTION_MS = 1200;
const SIZE = 3;
const kinds: SimEventKind[] = ['stick', 'stick', 'stick'];
const times = [0, 0, 0];
let head = 0; // next slot to write
let count = 0;

export function pushCaption(kind: SimEventKind, nowMs: number): void {
  kinds[head] = kind;
  times[head] = nowMs;
  head = (head + 1) % SIZE;
  if (count < SIZE) count++;
}

/** Fills `out` with captions younger than CAPTION_MS, oldest first; returns how many. */
export function recentCaptions(nowMs: number, out: string[]): number {
  let n = 0;
  for (let i = count; i > 0; i--) {
    const j = (head - i + SIZE) % SIZE;
    if (nowMs - times[j] < CAPTION_MS) out[n++] = CAPTION[kinds[j]];
  }
  return n;
}

export function clearCaptions(): void { head = 0; count = 0; }
