import type { Play } from './play';
import { type Catches, type Difficulty, type Level, type PresetId, type PuckMotion, type ShotType, type Traffic, REFERENCE_HEIGHT_FT } from './config';

/** A shot setup. Null (or missing) fields are filled from the seed. */
export interface Scenario {
  preset: PresetId;
  difficulty: Difficulty;
  shotType: ShotType | null;
  speedMph: number | null;
  /** Puck position at release (sim feet). */
  release: { x: number; y: number } | null;
  /** Aim point on the goal-line plane: y across, z height. */
  target: { y: number; z: number } | null;
  handedness: 'L' | 'R' | null;
  goalieHeightFt: number;
  /** The hand the goalie catches with; missing means left (old replays play back unchanged). */
  goalieCatches?: Catches;
  /** Seconds before the shooter starts moving. The tutorial uses a long wait. */
  readySeconds?: number;
  /** Other skaters in the play. */
  traffic?: Traffic | null;
  /** Clean, wobbling or knuckling puck. */
  puckMotion?: PuckMotion | null;
  /** A scripted play (Milestone 3). When set, it replaces the preset's shooter; shotType, speedMph, target and puckMotion still apply. */
  play?: Play | null;
  /** Shooter level; missing or null means Pro (old replays play back unchanged). */
  level?: Level | null;
  /** Run the coordinated 5v5 offensive-zone AI even when traffic is explicitly specified (e.g. Full game, drills). */
  ai5v5?: boolean;
  /** Explicit NHL offensive possession scenario (optional; when omitted, chosen dynamically from preset/seed). */
  possession?: string | null;
  /** Everyone in the possession is already skating as it opens, and nobody settles on their spot (Full game). Missing: as before. */
  keepMoving?: boolean;
}

export function makeScenario(preset: PresetId = 'slot', difficulty: Difficulty = 'college'): Scenario {
  return {
    preset,
    difficulty,
    shotType: null,
    speedMph: null,
    release: null,
    target: null,
    handedness: null,
    goalieHeightFt: REFERENCE_HEIGHT_FT,
    traffic: null,
    puckMotion: null,
  };
}
