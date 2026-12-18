import type { GameFile, IndexGame, RealPlayer, Tag, Situation } from '../src/realgames/types';

export function rotate(x: number, y: number, defendingSideSign: number): { x: number; y: number };
export function strengthOf(situationCode: string, defendingTeam: 'home' | 'away'): { strength: string; situation: Situation; ourGoalie: boolean };
export function tagShot(plays: any[], i: number, team: number): Tag;
export function buildSegments(shots: { t: number; period: number }[], otLength?: number): { start: number; end: number; first: number; last: number }[];
export function gameDrama(pbp: any, seriesGame: number | null): number;
export function processGame(pbp: any, landing: any, playerLookup: (id: number) => RealPlayer | Promise<RealPlayer>): Promise<GameFile>;
export function summarize(game: GameFile, drama?: number): IndexGame;
export function problems(game: GameFile): string[];
export function save(built: { game: GameFile; drama: number }[], latestDate?: string, out?: string): IndexGame[];
