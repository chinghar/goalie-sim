import type { GoalieState } from './goalie';
import type { InputFrame, InputState } from './input';
import { sameInput } from './input';
import type { Scenario } from './scenario';
import { createSim, getResult, step, type ShotResult, type Sim, type SimOptions } from './sim';

/** A replay is seed + scenario + input log. Inputs hold until the next frame. */
export interface Replay {
  version: 1;
  seed: number;
  scenario: Scenario;
  inputs: InputFrame[];
  /** Full game: where the goalie was as the shot began. Missing: the usual place. */
  goalie?: GoalieState;
}

/** The sim a replay runs in, at its first tick. */
export function replaySim(replay: Replay, opts?: SimOptions): Sim {
  const sim = createSim(replay.scenario, replay.seed, opts);
  if (replay.goalie) sim.goalie = structuredClone(replay.goalie);
  return sim;
}

/** Append `input` for `tick` if it differs from the last recorded frame. */
export function recordInput(log: InputFrame[], tick: number, input: InputState): void {
  const last = log.length > 0 ? log[log.length - 1] : null;
  if (last && sameInput(last, input)) return;
  if (!last && input.keys === 0 && input.aimLat === 0 && input.aimH === 0) return;
  log.push({ tick, keys: input.keys, aimLat: input.aimLat, aimH: input.aimH });
}

/** Reads an input log tick by tick. */
export interface InputCursor {
  log: readonly InputFrame[];
  next: number;
  cur: InputState;
}

export function createCursor(log: readonly InputFrame[]): InputCursor {
  return { log, next: 0, cur: { keys: 0, aimLat: 0, aimH: 0 } };
}

export function inputAt(c: InputCursor, tick: number): InputState {
  while (c.next < c.log.length && c.log[c.next].tick <= tick) {
    const f = c.log[c.next++];
    c.cur.keys = f.keys; c.cur.aimLat = f.aimLat; c.cur.aimH = f.aimH;
  }
  return c.cur;
}

/** Re-run a replay to the end. */
export function runReplay(replay: Replay, opts?: SimOptions): { sim: Sim; result: ShotResult | null } {
  const sim = replaySim(replay, opts);
  const cur = createCursor(replay.inputs);
  const maxTicks = sim.shot.releaseTick + 240 * 10;
  while (sim.phase !== 'done' && sim.tick < maxTicks) step(sim, inputAt(cur, sim.tick));
  return { sim, result: getResult(sim) };
}
