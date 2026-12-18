import { unlockAudio } from '../audio/sfx';
import type { ShotResult } from '../sim/sim';
import { shotScenario, shotSeed } from '../realgames/scenario';
import { clockLeft, periodLabel } from '../realgames/browse';
import { runScore, toOutcome, turns, type Mode, type Objective, type Outcome } from '../realgames/segment';
import type { GameFile, IndexGame, Segment } from '../realgames/types';
import { finishRun, loadSeg, saveSeg, settleAbandoned, type Run } from './realgameRecords';
import { session } from './session';
import { useStore } from './store';

export * from './realgameRecords';

export interface ActiveRun { game: GameFile; seg: Segment; mode: Mode; objective: Objective }
let active: ActiveRun | null = null;
/** The segment being played, or null outside Real Game Scenarios. */
export const activeRun = (): ActiveRun | null => active;
export const clearActiveRun = (): void => { active = null; };
let last: Run | null = null;
/** The run that just finished (it may be neither the first nor the best, so the record does not hold it). */
export const lastRun = (): Run | null => last;
export const recordKey = (seg: Segment, mode: Mode): string => `${seg.id}|${mode}`;

let index: Promise<{ index: IndexGame[]; latest: string }> | null = null;
/** The game list is loaded only when Real Game Scenarios opens. */
export function loadIndex(): Promise<{ index: IndexGame[]; latest: string }> {
  index ??= Promise.all([import('../realgames/data/index.json'), import('../realgames/data/latest.json')])
    .then(([a, b]) => ({ index: a.default as unknown as IndexGame[], latest: (b.default as { date: string }).date }));
  return index;
}

const games = import.meta.glob('../realgames/data/games/*.json');
export async function loadGame(id: number): Promise<GameFile> {
  const load = games[`../realgames/data/games/${id}.json`];
  if (!load) throw new Error(`no game ${id}`);
  return ((await load()) as { default: GameFile }).default;
}

/** True when the result just shown ends the run (it may or may not be stored yet). */
export function isLastTurn(result: ShotResult): boolean {
  if (!active) return false;
  const r = loadSeg(recordKey(active.seg, active.mode));
  if (!r.current) return true;
  const mine = r.started !== null ? [...r.current.mine, toOutcome(result.outcome)] : r.current.mine;
  return turns(active.game, active.seg, active.mode, mine).done;
}

/** Face turn k of a segment. k = 0 starts a new run; an unfinished earlier run is discarded. */
export function faceRealShot(game: GameFile, seg: Segment, mode: Mode, k: number, objective: Objective): void {
  unlockAudio();
  const st = useStore.getState();
  const heightFt = st.settings.heightFt;
  const key = recordKey(seg, mode);
  active = { game, seg, mode, objective };
  if (k === 0) last = null;
  let r = loadSeg(key);
  if (k === 0) {
    r = settleAbandoned(r);
    r = { ...r, current: { mine: [], logs: [], done: false, device: st.device, heightFt } };
  }
  if (!r.current) return;
  saveSeg(key, { ...r, started: k, current: { ...r.current, device: st.device, heightFt } });
  const { list } = turns(game, seg, mode, r.current.mine);
  const turn = list[k];
  if (!turn) return;
  session.paused = false;
  session.freezeAtRelease = false;
  session.track.active = false;
  session.script = null;
  session.onFreeze = null;
  session.onLiveResult = (result: ShotResult) => {
    const c = loadSeg(key);
    if (!c.current || c.started !== k) return;
    const mine = [...c.current.mine, toOutcome(result.outcome)];
    const run = { ...c.current, mine, logs: [...c.current.logs, [...(session.lastReplay?.inputs ?? [])]] };
    const done = turns(game, seg, mode, mine).done;
    if (done) last = { ...run, done: true };
    if (done) saveSeg(key, finishRun(c, { ...run, done: true }, (m) => runScore(turns(game, seg, mode, m).list, m)));
    else saveSeg(key, { ...c, current: run, started: null });
  };
  const hand = game.players[turn.shot.shooter]?.hand ?? null;
  session.startShot(shotScenario(turn.shot, hand, turn.seedKey, heightFt), shotSeed(seg.id, k), null);
  st.set({ screen: 'play', panel: null, realGame: { segmentId: seg.id, mode, k, objective }, prompt: null, guess: null, choice: null, blackout: false, trackPct: null, tutorialStep: null });
}

/** Scorebug text for turn k: the real score before the shot, with the player's goals in place of the real ones so far. */
export function scorebugText(run: ActiveRun, k: number, mine: readonly Outcome[]): string {
  const { list } = turns(run.game, run.seg, run.mode, mine);
  const turn = list[k];
  if (!turn) return '';
  const { game, seg } = run;
  const home = game.goalies.find((g) => g.goalie.id === seg.goalieId)?.team === 'home';
  const mineGoals = mine.slice(0, k).filter((o) => o === 'goal').length;
  const realGoals = list.slice(0, k).filter((t) => t.shot.result === 'goal').length;
  const us = turn.shot.score.us, them = Math.max(0, turn.shot.score.them + mineGoals - realGoals);
  const [h, a] = home ? [us, them] : [them, us];
  const n = Math.max(seg.last - seg.first + 1, k + 1);
  return `${game.away.abbrev} ${a} – ${h} ${game.home.abbrev} · ${periodLabel(turn.shot.period, game.playoff)} ${clockLeft(turn.t, turn.shot.period, game.otLength)} · ${turn.shot.strength} · ${turn.accuracy} · Shot ${k + 1}/${n}`;
}
