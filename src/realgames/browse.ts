// Browsing the game index: filters, difficulty, collections and labels. No browser APIs.
import { RINK, SHOT_TYPES } from '../sim/config';
import { realXg } from './scenario';
import { RESULTS, TAGS, type IndexGame, type SegSummary, type Situation } from './types';

export interface Filters { team: string | null; season: string | null; goalieId: number | null; situation: Situation | 'OT' | null; difficulty: 'easy' | 'medium' | 'hard' | null }
type Hit = { game: IndexGame; seg: SegSummary };

const xgOf = (seg: SegSummary): number => {
  let s = 0;
  for (const [x, y, type, tag] of seg.shots) s += realXg({ x, y, type: SHOT_TYPES[type]!, tag: TAGS[tag]! });
  return s;
};

// Terciles over the whole index, computed once per index array.
const cuts = new WeakMap<readonly IndexGame[], [number, number]>();
const cutsFor = (index: readonly IndexGame[]): [number, number] => {
  let c = cuts.get(index);
  if (!c) {
    const all = index.flatMap((g) => g.segments.map(xgOf)).sort((a, b) => a - b);
    c = [all[Math.floor(all.length / 3)] ?? 0, all[Math.floor((all.length * 2) / 3)] ?? 0];
    cuts.set(index, c);
  }
  return c;
};
export function difficultyOf(seg: SegSummary, index: readonly IndexGame[]): 'easy' | 'medium' | 'hard' {
  const [lo, hi] = cutsFor(index), v = xgOf(seg);
  return v < lo ? 'easy' : v < hi ? 'medium' : 'hard';
}

const ranked = (hits: (Hit & { key: number })[]): Hit[] => hits.sort((a, b) => b.key - a.key).map(({ game, seg }) => ({ game, seg }));

export function filterSegments(index: readonly IndexGame[], f: Filters): Hit[] {
  const out: (Hit & { key: number })[] = [];
  for (const game of index) {
    if (f.team && game.home.abbrev !== f.team && game.away.abbrev !== f.team) continue;
    if (f.season && game.season !== f.season) continue;
    for (const seg of game.segments) {
      if (f.goalieId !== null && seg.goalieId !== f.goalieId) continue;
      if (f.situation === 'OT' ? seg.period < 4 : f.situation && seg.situation !== f.situation) continue;
      if (f.difficulty && difficultyOf(seg, index) !== f.difficulty) continue;
      out.push({ game, seg, key: game.drama * 1e6 + xgOf(seg) });
    }
  }
  return ranked(out);
}

/** The same rows in the order they were played, one game after another. */
export const inGameOrder = (hits: readonly Hit[]): Hit[] =>
  [...hits].sort((a, b) => b.game.drama - a.game.drama || a.game.id - b.game.id || a.seg.start - b.seg.start);

const TAG_TEXT = { rush: ' off the rush', cycle: '', faceoff: ' off a faceoff', rebound: ' off a rebound' } as const;
/** What sets a segment apart: its best chance (highest xG) and what the real goalie allowed. */
export function segStory(game: IndexGame, seg: SegSummary): string {
  let best = -1, shot = '';
  for (const [x, y, t, g] of seg.shots) {
    const type = SHOT_TYPES[t]!, tag = TAGS[g]!, v = realXg({ x, y, type, tag });
    if (v <= best) continue;
    best = v;
    const dx = RINK.goalLineX - x;
    shot = `${Math.round(Math.sqrt(dx * dx + y * y))} ft ${type}${type === 'backhand' ? '' : ' shot'}${TAG_TEXT[tag]}`;
  }
  const name = game.goalies.find((g) => g.id === seg.goalieId)?.name ?? 'The real goalie';
  return `${seg.shots.length > 1 ? 'Toughest: ' : ''}${shot} · ${name} allowed ${seg.goals === 0 ? 'no goals' : seg.goals === 1 ? '1 goal' : `${seg.goals} goals`}`;
}

export type CollectionId = 'otWinners' | 'game7s' | 'penaltyKills' | 'famousSaves';
export function collection(index: readonly IndexGame[], id: CollectionId): Hit[] {
  const out: (Hit & { key: number })[] = [];
  for (const game of index) for (const seg of game.segments) {
    if (id === 'otWinners' && seg.otWinner) out.push({ game, seg, key: game.drama });
    else if (id === 'game7s' && game.game7) out.push({ game, seg, key: game.drama });
    else if (id === 'penaltyKills' && seg.situation === 'PK') out.push({ game, seg, key: game.drama });
    else if (id === 'famousSaves') {
      let best = -1;
      for (const [x, y, type, tag, res] of seg.shots) if (RESULTS[res] === 'save') best = Math.max(best, realXg({ x, y, type: SHOT_TYPES[type]!, tag: TAGS[tag]! }));
      if (best >= 0) out.push({ game, seg, key: best });
    }
  }
  const sorted = ranked(out);
  return id === 'famousSaves' ? sorted.slice(0, 50) : sorted;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** '2023-12-21' as 'Dec 21, 2023'. */
export const dateText = (d: string): string => `${MONTHS[Number(d.slice(5, 7)) - 1]} ${Number(d.slice(8, 10))}, ${d.slice(0, 4)}`;

export function latestTitle(latestDate: string, nowMs: number): string {
  const yesterday = new Date(nowMs - 86400000).toISOString().slice(0, 10);
  if (latestDate === yesterday) return 'Last night in the NHL';
  const text = dateText(latestDate);
  return `Latest games: ${latestDate.slice(0, 4) === yesterday.slice(0, 4) ? text.slice(0, -6) : text}`;
}

export function periodLabel(period: number, playoff: boolean): string {
  if (period <= 3) return ['1st', '2nd', '3rd'][period - 1]!;
  return !playoff || period === 4 ? 'OT' : `${period - 3}OT`;
}

/** Time remaining in the period as mm:ss. OT periods start at 3600 + (period-4)·otLength. */
export function clockLeft(t: number, period: number, otLength: number): string {
  const len = period <= 3 ? 1200 : otLength;
  const start = period <= 3 ? (period - 1) * 1200 : 3600 + (period - 4) * otLength;
  const left = Math.max(0, Math.ceil(len - (t - start)));
  return `${String(Math.floor(left / 60)).padStart(2, '0')}:${String(left % 60).padStart(2, '0')}`;
}
