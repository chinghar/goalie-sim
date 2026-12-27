// Scorebug text for a segment turn. No browser APIs.
import { clockLeft, periodLabel } from './browse';
import { turns, type Mode, type Outcome, type Turn } from './segment';
import type { GameFile, Segment } from './types';

const periodAt = (t: number, otLength: number): number => (t < 3600 ? Math.floor(t / 1200) + 1 : 4 + Math.floor((t - 3600) / otLength));

/** '2nd 12:34' for a turn. A simulated turn copies a random real shot, so its period comes from its own time. */
export function turnClock(game: GameFile, turn: Turn): string {
  const period = turn.accuracy === 'Reconstructed' ? turn.shot.period : periodAt(turn.t, game.otLength);
  return `${periodLabel(period, game.playoff)} ${clockLeft(turn.t, period, game.otLength)}`;
}

/**
 * Turn k as `AWY a – h HOM · 2nd 12:34 · 4v5 · Accuracy · Shot k+1/n`. The score is the real score before the shot
 * with the player's goals in place of the real ones so far. Simulated turns (live mode) copy a random real shot, so
 * their score and strength come from the last real turn and their period and clock from their own time.
 */
export function scorebugText(game: GameFile, seg: Segment, mode: Mode, k: number, mine: readonly Outcome[]): string {
  const { list } = turns(game, seg, mode, mine);
  const turn = list[k];
  if (!turn) return '';
  let j = k;
  while (j > 0 && list[j]!.accuracy !== 'Reconstructed') j--;
  const ref = list[j]!.shot;
  const home = game.goalies.find((g) => g.goalie.id === seg.goalieId)?.team === 'home';
  const mineGoals = mine.slice(0, k).filter((o) => o === 'goal').length;
  const realGoals = list.slice(0, j).filter((t) => t.shot.result === 'goal').length;
  const us = ref.score.us, them = Math.max(0, ref.score.them + mineGoals - realGoals);
  const [h, a] = home ? [us, them] : [them, us];
  const n = Math.max(seg.last - seg.first + 1, k + 1);
  // Goalie Gauntlet: running save percentage (misses are not shots on goal).
  const faced = mine.slice(0, k).filter((o) => o !== 'miss'), saves = faced.filter((o) => o === 'save').length;
  const sv = seg.id.endsWith('-all') ? ` · Sv% ${faced.length ? (saves / faced.length).toFixed(3).replace(/^0/, '') : '—'}` : '';
  return `${game.away.abbrev} ${a} – ${h} ${game.home.abbrev} · ${turnClock(game, turn)} · ${ref.strength} · ${turn.accuracy} · Shot ${k + 1}/${n}${sv}`;
}
