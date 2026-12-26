// Captions for sound events and callouts: a short list of recent lines. No browser APIs, no allocation per push.
import type { SimEventKind } from '../sim/events';

export const CAPTION: Record<SimEventKind, string> = {
  stick: '[stick]', puck: '[pads]', post: '[post]', skate: '[skates]', board: '[boards]', net: '[net]', whistle: '[whistle]',
};
export const CAPTION_MS = 1200;
const SIZE = 3;
const texts = ['', '', '']; // oldest first
const times = [0, 0, 0];
let count = 0;

/** Push a caption line: CAPTION[kind] for a sim sound, or a callout's words. */
export function pushCaption(text: string, nowMs: number): void {
  if (count === SIZE) {
    // Full: drop an expired line, else the oldest sound, so a burst of sounds can't push out a callout nobody has seen yet.
    let drop = 0;
    while (drop < SIZE && nowMs - times[drop] < CAPTION_MS && !texts[drop].startsWith('[')) drop++;
    if (drop === SIZE) drop = 0;
    for (let i = drop; i < SIZE - 1; i++) { texts[i] = texts[i + 1]; times[i] = times[i + 1]; }
    count--;
  }
  texts[count] = text;
  times[count++] = nowMs;
}

/** Fills `out` with captions younger than CAPTION_MS, oldest first; returns how many. */
export function recentCaptions(nowMs: number, out: string[]): number {
  let n = 0;
  for (let i = 0; i < count; i++) if (nowMs - times[i] < CAPTION_MS) out[n++] = texts[i];
  return n;
}

export function clearCaptions(): void { count = 0; }
