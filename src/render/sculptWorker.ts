import { FIGURE_SHAPES } from './figure';
import { BUILDERS, buildLinks, setCoarse, setThin, takeShapes, type GearColors } from './gear';
import { simplify, simplifyReady } from './simplify';

// Background thread: sculpts one group of shapes per message and sends the raw meshes back (see sculptAhead.ts).

/** Slowest first, so the threads finish together. Pads and masks have styles: `near` is the player's design, `far` the other goalie's. */
export const JOBS: ((near: GearColors, far: GearColors) => unknown)[] = [
  (c) => BUILDERS.head(c), (c) => BUILDERS.padL(c), (_, f) => BUILDERS.padL(f), (_, f) => BUILDERS.head(f), (c) => BUILDERS.glove(c), (c) => BUILDERS.torso(c),
  ...FIGURE_SHAPES, (c) => BUILDERS.blocker(c), (c) => { BUILDERS.blade(c); BUILDERS.paddle(c); buildLinks(c); },
];
const sent = new Set<string>();
onmessage = async ({ data }: MessageEvent<{ job: number; near: GearColors; far: GearColors; low: boolean }>) => {
  setCoarse(data.low);
  if (!data.low) { await simplifyReady; setThin(simplify); }
  JOBS[data.job]?.(data.near, data.far);
  // Copied, not transferred: a later job may use the same shape again.
  postMessage({ shapes: takeShapes(sent), more: data.job < JOBS.length });
};
