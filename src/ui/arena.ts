// Which arena preset is showing. Rotate picks one per page load; this is look only and never reaches the sim.
import { ARENA_IDS, type ArenaId } from '../render/look';
import { useStore } from './store';

/** The preset for a saved setting: a valid id, Rotate (picked with r in [0, 1)), or Pro for anything else. */
export function resolveArena(setting: unknown, r: number): ArenaId {
  if (setting === 'rotate') return ARENA_IDS[Math.min(ARENA_IDS.length - 1, Math.floor(r * ARENA_IDS.length))]!;
  return ARENA_IDS.includes(setting as ArenaId) ? (setting as ArenaId) : 'pro';
}

const ROLL = Math.random(); // once per page load

export function currentArena(): ArenaId {
  return resolveArena(useStore.getState().settings.arena, ROLL);
}
