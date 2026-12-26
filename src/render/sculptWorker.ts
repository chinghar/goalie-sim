import { FIGURE_SHAPES } from './figure';
import { BUILDERS, buildLinks, takeShapes, type GearColors } from './gear';

// Background thread: sculpts one group of shapes per message and sends the raw meshes back (see sculptAhead.ts).

/** Slowest first, so the threads finish together. Pads and masks have styles: `near` is the player's design, `far` the other goalie's. */
export const JOBS: ((near: GearColors, far: GearColors) => unknown)[] = [
  (c) => BUILDERS.head(c), (c) => BUILDERS.padL(c), (_, f) => BUILDERS.padL(f), (_, f) => BUILDERS.head(f), (c) => BUILDERS.glove(c), (c) => BUILDERS.torso(c),
  ...FIGURE_SHAPES, (c) => BUILDERS.blocker(c), (c) => { BUILDERS.blade(c); BUILDERS.paddle(c); buildLinks(c); },
];
const sent = new Set<string>();
onmessage = ({ data }: MessageEvent<{ job: number; near: GearColors; far: GearColors }>) => {
  JOBS[data.job]?.(data.near, data.far);
  const shapes = takeShapes(sent);
  postMessage({ shapes, more: data.job < JOBS.length }, { transfer: shapes.flatMap((s) => s.meshes.flatMap((m) => [m.position.buffer, m.normal.buffer, m.ao.buffer, m.index.buffer])) });
};
