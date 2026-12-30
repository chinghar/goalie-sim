import { unlockAudio } from '../audio/sfx';
import type { Catches } from '../sim/config';
import type { InputFrame } from '../sim/input';
import type { ShotResult } from '../sim/sim';
import { attemptScenario, roundLabel, standing, toOutcome, turnAt, turnSeed, type Outcome, type Schedule, type Shootout, type Standing } from '../shootout/daily';
import { session } from './session';
import { useStore } from './store';

/** The player's Daily Shootout for one day, kept in this browser only. */
export interface DayRecord {
  mine: Outcome[];
  /** Input log of each faced shot, in order: enough to re-run and check the score. */
  logs: InputFrame[][];
  /** Turn started but not finished: a reload or leaving mid-shot counts it as a goal. */
  started: number | null;
  /** Played on the day itself (archive plays do not count toward streaks). */
  onDay: boolean;
  done: boolean;
  device: string;
  heightFt: number;
  /** The hand the goalie caught with on each shot, next to `logs`. Missing (older records) means left. */
  catches?: Catches[];
  /** Game id picked in the guess-the-game bonus. */
  guess: number | null;
}

const KEY = 'goalie-sim-shootout';

function loadAll(): Record<string, DayRecord> {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '{}') as unknown;
    return v && typeof v === 'object' ? (v as Record<string, DayRecord>) : {};
  } catch {
    return {};
  }
}

export function loadRecord(day: string): DayRecord | null {
  const r = loadAll()[day];
  return r && Array.isArray(r.mine) && Array.isArray(r.logs) ? r : null;
}

export function saveRecord(day: string, r: DayRecord): void {
  try {
    const all = loadAll();
    all[day] = r;
    localStorage.setItem(KEY, JSON.stringify(all));
  } catch {
    // Storage blocked: the shootout lasts for this visit only.
  }
}

/** Days in a row, ending today (or yesterday, if today is not played yet), finished on the day itself. */
export function streak(today: string): number {
  const all = loadAll();
  let d = Date.parse(today + 'T00:00:00Z');
  if (!(all[today]?.done && all[today]?.onDay)) d -= 86400000;
  let n = 0;
  for (;;) {
    const r = all[new Date(d).toISOString().slice(0, 10)];
    if (!r?.done || !r.onDay) return n;
    n++;
    d -= 86400000;
  }
}

/** Every shot's hand with one more added. Shots from before hands were kept count as left. */
const addHand = (r: DayRecord, hand: Catches): Catches[] => [...r.logs.map((_, i) => r.catches?.[i] ?? 'L'), hand];

/** A shot left mid-way (reload or leaving the shot) counts as a goal. */
export function settleAbandoned(s: Shootout, day: string, r: DayRecord): DayRecord {
  if (r.started === null) return r;
  const mine = [...r.mine, 'goal' as Outcome];
  return { ...r, mine, logs: [...r.logs, []], catches: addHand(r, 'L'), started: null, done: standing(s, day, mine).done };
}

export interface ShootoutData { shootouts: Shootout[]; schedule: Schedule }
let data: Promise<ShootoutData> | null = null;
/** The shootout data is loaded only when the Daily Shootout opens. */
export function loadShootoutData(): Promise<ShootoutData> {
  data ??= Promise.all([import('../shootout/data/shootouts.json'), import('../shootout/data/schedule.json')])
    .then(([a, b]) => ({ shootouts: a.default as Shootout[], schedule: b.default as Schedule }));
  return data;
}

/** Your team's next attempt, if it came right after turn k, then the end of the shootout. */
function noteAfter(s: Shootout, k: number, st: Standing): string | null {
  const reply = st.results.length > k + 1 && turnAt(s, k + 1).team === 'home' ? st.results[k + 1] : null;
  return [
    reply && `Your shooter ${reply === 'goal' ? 'scores' : "doesn't score"}.`,
    st.done && `${st.winner === 'home' ? 'You win' : st.winner === 'away' ? 'You lose' : 'Tied'} ${st.home}–${st.away}.`,
  ].filter(Boolean).join(' ') || null;
}

/** Face turn k of a day's shootout. Practice shots replay a turn already faced and are not recorded. */
export function faceTurn(s: Shootout, day: string, k: number, practice: boolean, onDay: boolean): void {
  unlockAudio();
  const st = useStore.getState();
  const { heightFt, catches } = st.settings;
  if (!practice) {
    const r = loadRecord(day) ?? { mine: [], logs: [], started: null, onDay, done: false, device: st.device, heightFt, guess: null };
    saveRecord(day, { ...r, started: k, device: st.device, heightFt });
  }
  session.paused = false;
  session.freezeAtRelease = false;
  session.track.active = false;
  session.script = null;
  session.onFreeze = null;
  session.onLiveResult = practice ? null : (result: ShotResult) => {
    const r = loadRecord(day);
    if (!r || r.started !== k) return;
    const mine = [...r.mine, toOutcome(result.outcome)];
    const after = standing(s, day, mine);
    const logs = [...r.logs, [...(session.lastReplay?.inputs ?? [])]];
    saveRecord(day, { ...r, mine, logs, catches: addHand(r, catches), started: null, done: after.done });
    const cur = useStore.getState();
    if (cur.shootout) cur.set({ shootout: { ...cur.shootout, score: [after.home, after.away], note: noteAfter(s, k, after) } });
  };
  const turn = turnAt(s, k), before = standing(s, day, loadRecord(day)?.mine ?? []);
  session.startShot(attemptScenario(turn, day, heightFt, catches), turnSeed(day, k), null);
  st.set({ screen: 'play', panel: null, shootout: { day, k, practice, shooter: turn.attempt.shooter.name, round: roundLabel(turn.round), score: [before.home, before.away], note: null }, prompt: null, guess: null, choice: null, blackout: false, trackPct: null, tutorialStep: null });
}
