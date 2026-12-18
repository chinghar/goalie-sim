import type { ShotType } from '../sim/config';

export type Hand = 'L' | 'R' | null;
export interface RealPlayer { id: number; name: string; number: number | null; hand: Hand }
export type Tag = 'rush' | 'cycle' | 'faceoff' | 'rebound';
export type Situation = 'EV' | 'PP' | 'PK'; // from the defending goalie's side
export type Accuracy = 'Tracked' | 'Reconstructed' | 'Simulated';
export interface RealShot {
  t: number; // seconds since game start (periods 1-3 are 1200 s; OT length from game type)
  period: number;
  shooter: number; // player id; the player is in GameFile.players (stored once per game, not per shot)
  x: number; y: number; // feet, rotated so the defended net is at x = +89
  type: ShotType; // mapped as SHOT in shootouts.mjs; unknown -> 'wrist'
  rawType: string | null; // NHL shotType, only when it differs from `type` (e.g. 'tip-in'); otherwise null
  result: 'goal' | 'save' | 'miss';
  missReason: string | null;
  tag: Tag;
  strength: string; // "4v5": defending skaters first
  situation: Situation;
  score: { us: number; them: number }; // before the shot
  clip: string | null; // highlightClipSharingUrl (goals only)
}
export interface SegEvent { t: number; kind: 'blocked' | 'faceoff' | 'entry' }
export interface GoalieGame { goalie: RealPlayer; team: 'home' | 'away'; shots: RealShot[]; events: SegEvent[] }
export interface Segment { id: string; goalieId: number; start: number; end: number; first: number; last: number } // shot index range, inclusive
export interface GameFile {
  id: number; season: string; date: string; playoff: boolean; seriesGame: number | null; otLength: number; // 300 or 1200
  home: { abbrev: string; name: string }; away: { abbrev: string; name: string };
  goalies: GoalieGame[]; players: Record<string, RealPlayer>; // the shooters, by id
  segments: Segment[];
  skipped: string[]; // faced shots dropped for missing data, for `problems`
}
export interface SegSummary { id: string; goalieId: number; start: number; period: number; situation: Situation; goals: number; otWinner: boolean;
  shots: [x: number, y: number, type: number, tag: number, result: number][] } // indices into SHOT_TYPES, TAGS, RESULTS
export interface IndexGame { id: number; season: string; date: string; playoff: boolean; game7: boolean; ot: boolean; drama: number;
  home: { abbrev: string; name: string }; away: { abbrev: string; name: string }; goalies: { id: number; name: string; team: 'home' | 'away'; shots: number }[];
  segments: SegSummary[] }
export const TAGS: readonly Tag[] = ['rush', 'cycle', 'faceoff', 'rebound'];
export const RESULTS = ['goal', 'save', 'miss'] as const;
