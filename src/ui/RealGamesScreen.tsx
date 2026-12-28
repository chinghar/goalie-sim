import { useEffect, useMemo, useState } from 'react';
import { clockLeft, collection, dateText, difficultyOf, filterSegments, inGameOrder, latestTitle, periodLabel, segStory, type CollectionId, type Filters } from '../realgames/browse';
import { realXg } from '../realgames/scenario';
import { turnClock } from '../realgames/scorebug';
import { gauntlet, objectiveMet, objectivesFor, realScore, runScore, turns, type Mode, type Objective } from '../realgames/segment';
import type { GameFile, IndexGame, Segment } from '../realgames/types';
import { toMenu } from './actions';
import css from './app.module.css';
import { clearActiveRun, activeRun, faceRealShot, lastRun, loadIndex, loadSeg, recordKey, saveSeg, settleAbandoned, type Run } from './realgames';
import { Segmented } from './Segmented';
import { useStore } from './store';

/** One entry per game: kept here so the glob map loads with this screen, not the entry chunk. */
const games = import.meta.glob('../realgames/data/games/*.json');
async function loadGame(id: number): Promise<GameFile> {
  const load = games[`../realgames/data/games/${id}.json`];
  if (!load) throw new Error(`no game ${id}`);
  return ((await load()) as { default: GameFile }).default;
}

type Tab = 'latest' | 'collections' | 'gauntlet' | 'all';
type Hit = ReturnType<typeof filterSegments>[number];
interface Open { game: GameFile; seg: Segment; objective: Objective; mode: Mode }

const OBJECTIVES = [['survive', 'Survive'], ['maxOne', 'Allow at most one'], ['beatReal', 'Beat the real result']] as const;
const GOAL_TEXT: Record<Objective, string> = { survive: 'Allow no goals.', maxOne: 'Allow no more than one goal.', beatReal: 'Allow fewer goals than the real goalie did.' };
const MODES = [['replay', 'Replay'], ['live', 'Live']] as const;
const REPLAY_ONLY = [['replay', 'Replay']] as const;
const COLLECTIONS = [['otWinners', 'OT winners'], ['game7s', 'Game 7s'], ['penaltyKills', 'Penalty kills'], ['famousSaves', 'Famous saves']] as const;
const SITUATIONS = [['EV', 'Even strength'], ['PP', 'Power play'], ['PK', 'Penalty kill'], ['OT', 'Overtime']] as const;
const SITUATION = Object.fromEntries(SITUATIONS) as Record<(typeof SITUATIONS)[number][0], string>;
const WORD = { goal: 'Goal', save: 'Save', miss: 'Miss' } as const;
const FOOTER = "Real NHL play-by-play: shooter, spot, shot type, result, score, clock and strength. Skating paths are simulated: real tracking isn't available. This is a game, not training advice.";
const LIMIT = 50;
const shotsText = (n: number) => `${n} ${n === 1 ? 'shot' : 'shots'}`;
const realGoalsIn = (game: GameFile, seg: Segment) => game.goalies.find((g) => g.goalie.id === seg.goalieId)!.shots.slice(seg.first, seg.last + 1).filter((s) => s.result === 'goal').length;
const cap = (s: string) => s[0]!.toUpperCase() + s.slice(1);
const NO_FILTERS: Filters = { team: null, season: null, goalieId: null, situation: null, difficulty: null };

function Pick<T extends string | number>({ label, value, options, onChange }: {
  label: string; value: T | null; options: readonly (readonly [T, string])[]; onChange: (v: T | null) => void;
}) {
  return (
    <label className={css.check}>
      {label}
      <select value={value === null ? '' : String(value)} onChange={(e) => {
        const o = options.find(([v]) => String(v) === e.target.value);
        onChange(o ? o[0] : null);
      }}>
        <option value="">Any</option>
        {options.map(([v, text]) => <option key={String(v)} value={String(v)}>{text}</option>)}
      </select>
    </label>
  );
}

function Shell({ title, children, testId }: { title: string; children: React.ReactNode; testId: string }) {
  return (
    <div className={css.stats} data-testid={testId}>
      <div className={css.statsHead}>
        <h2>{title}</h2>
        <button type="button" className={css.small} onClick={toMenu}>Menu</button>
      </div>
      {children}
      <p className={css.note}>{FOOTER}</p>
    </div>
  );
}

const when = (g: IndexGame, t: number, period: number) => `${periodLabel(period, g.playoff)} ${clockLeft(t, period, g.playoff ? 1200 : 300)}`;

export function RealGamesScreen() {
  const realGame = useStore((s) => s.realGame);
  const set = useStore((s) => s.set);
  const [data, setData] = useState<{ index: IndexGame[]; latest: string } | null>(null);
  const [failed, setFailed] = useState(false);
  const [now] = useState(() => Date.now());
  const [tab, setTab] = useState<Tab>('latest');
  const [coll, setColl] = useState<CollectionId>('otWinners');
  const [filters, setFilters] = useState<Filters>(NO_FILTERS);
  const [open, setOpen] = useState<Open | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { loadIndex().then(setData, () => setFailed(true)); }, []);

  const index = data?.index;
  const hits = useMemo<Hit[]>(() => {
    if (!data) return [];
    if (tab === 'latest') return filterSegments(data.index, NO_FILTERS).filter((h) => h.game.date === data.latest);
    if (tab === 'collections') return collection(data.index, coll);
    return filterSegments(data.index, filters);
  }, [data, tab, coll, filters]);
  const options = useMemo(() => {
    const games = index ?? [];
    const teams = [...new Set(games.flatMap((g) => [g.home.abbrev, g.away.abbrev]))].sort();
    const seasons = [...new Set(games.map((g) => g.season))].sort().reverse();
    const goalies = new Map<number, string>();
    for (const g of games) for (const x of g.goalies) goalies.set(x.id, x.name);
    return { teams, seasons, goalies: [...goalies].sort((a, b) => a[1].localeCompare(b[1])) };
  }, [index]);

  if (failed) return <div className={css.stats}><p className={css.notice} role="alert">Couldn't load the game data.</p><button type="button" className={css.secondary} onClick={toMenu}>Menu</button></div>;
  if (!data) return <div className={css.stats}><p className={css.note}>Loading real games…</p></div>;

  const run = realGame ? activeRun() : null;
  const finished = realGame ? lastRun() : null;
  const back = () => { clearActiveRun(); set({ realGame: null }); };

  const openBriefing = async (game: IndexGame, segId: string | null, goalieId?: number) => {
    setBusy(true);
    try {
      const file = await loadGame(game.id);
      const s = segId ? file.segments.find((x) => x.id === segId) : gauntlet(file, goalieId!);
      if (!s) throw new Error(`no segment ${segId}`);
      // An unfinished run (reload or leaving mid-shot) is discarded without penalty.
      for (const m of ['replay', 'live'] as const) { const k = recordKey(s, m); saveSeg(k, settleAbandoned(loadSeg(k))); }
      // A whole-game shutout is rare, so a gauntlet starts on beating the real goalie.
      const beat = !segId && realGoalsIn(file, s) > 0;
      setOpen({ game: file, seg: s, objective: beat ? 'beatReal' : 'survive', mode: 'replay' });
    } catch {
      setFailed(true);
    }
    setBusy(false);
  };

  // Result view: the run just finished.
  if (run && finished) {
    const { game, seg, mode, objective } = run;
    const list = turns(game, seg, mode, finished.mine).list.slice(0, finished.mine.length);
    const realGoals = list.filter((t) => t.accuracy === 'Reconstructed' && t.shot.result === 'goal').length;
    const met = objectiveMet(objective, finished.mine, realGoals);
    const rec = loadSeg(recordKey(seg, mode));
    const summary = (label: string, r: Run | null) => {
      if (!r) return null;
      const l = turns(game, seg, mode, r.mine).list;
      return <p>{label}: {r.mine.filter((o) => o === 'goal').length} allowed, score {runScore(l, r.mine).toFixed(2)}</p>;
    };
    return (
      <Shell title={met ? 'Objective met' : 'Objective missed'} testId="realgame-result">
        <p>
          Your score {runScore(list, finished.mine).toFixed(2)} · the real goalie's {realScore(list).toFixed(2)}
          {' '}({finished.mine.filter((o) => o === 'goal').length} allowed vs {realGoals} real)
        </p>
        <table className={css.table}>
          <thead><tr><th>#</th><th>Time</th><th>Shooter</th><th>Type</th><th>xG</th><th>You</th><th>Real</th></tr></thead>
          <tbody>
            {list.map((t, i) => (
              <tr key={t.k}>
                <td>{i + 1}</td>
                <td>{turnClock(game, t)}</td>
                <td>
                  {game.players[t.shot.shooter]?.name ?? 'Unknown'}
                  {t.accuracy === 'Simulated' && <span className={css.simulated}>Simulated</span>}
                  {t.accuracy === 'Reconstructed' && t.shot.result === 'goal' && t.shot.clip
                    && <a className={css.clipLink} href={t.shot.clip} target="_blank" rel="noopener noreferrer">Watch the real goal on NHL.com</a>}
                </td>
                <td>{t.shot.type}</td>
                <td>{(realXg(t.shot) * 100).toFixed(0)}%</td>
                <td>{WORD[finished.mine[i]!]}</td>
                <td>{t.accuracy === 'Reconstructed' ? WORD[t.shot.result] : '–'}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {summary('First run', rec.first)}
        {summary('Best run', rec.best)}
        <div className={css.btnRow}>
          <button type="button" className={css.primary} style={{ width: 'auto' }} onClick={() => { setOpen({ game, seg, objective, mode }); set({ realGame: null }); }}>Try again</button>
          <button type="button" className={css.secondary} style={{ width: 'auto', marginTop: 0 }} onClick={back}>Back to list</button>
        </div>
      </Shell>
    );
  }

  if (open) {
    const { game, seg, objective, mode } = open;
    const gg = game.goalies.find((g) => g.goalie.id === seg.goalieId)!;
    const first = gg.shots[seg.first]!;
    const home = gg.team === 'home';
    const [h, a] = home ? [first.score.us, first.score.them] : [first.score.them, first.score.us];
    const isGauntlet = seg.id.endsWith('-all');
    const summary = data.index.find((g) => g.id === game.id)?.segments.find((s) => s.id === seg.id);
    const objectives = objectivesFor(seg.last - seg.first + 1, realGoalsIn(game, seg));
    const upd = (p: Partial<Open>) => setOpen({ ...open, ...p });
    return (
      <Shell title="Briefing" testId="briefing">
        <div className={css.cards}>
          <div><b>{game.away.abbrev} at {game.home.abbrev}</b><span>{dateText(game.date)}{game.playoff ? ' · playoffs' : ''}</span></div>
          <div><b>{gg.goalie.name}</b><span>The goalie you replace ({home ? game.home.abbrev : game.away.abbrev})</span></div>
          <div><b>{periodLabel(first.period, game.playoff)} {clockLeft(first.t, first.period, game.otLength)}</b><span>First shot</span></div>
          <div><b>{game.away.abbrev} {a} – {h} {game.home.abbrev}</b><span>Score before it</span></div>
          <div><b>{first.strength}</b><span>Strength (your skaters first)</span></div>
          <div><b>Reconstructed</b><span>Accuracy: real shots, simulated skating</span></div>
          <div><b>{summary ? cap(difficultyOf(summary, data.index)) : 'Mixed'}</b><span>Difficulty</span></div>
          <div><b>{seg.last - seg.first + 1}</b><span>Shots</span></div>
        </div>
        <h3>Objective</h3>
        <div className={css.btnRow}><Segmented value={objective} options={OBJECTIVES.filter(([o]) => objectives.includes(o))} onChange={(v) => upd({ objective: v })} /></div>
        <p className={css.note}>{GOAL_TEXT[objective]}</p>
        <h3>Mode</h3>
        <div className={css.btnRow}><Segmented value={isGauntlet ? 'replay' : mode} options={isGauntlet ? REPLAY_ONLY : MODES} onChange={(v) => upd({ mode: v })} /></div>
        <p className={css.note}>The real play is fixed in Replay; in Live, the game goes its own way after your first different result.</p>
        <div className={css.btnRow}>
          <button type="button" className={css.primary} style={{ width: 'auto' }} onClick={() => faceRealShot(game, seg, isGauntlet ? 'replay' : mode, 0, objective)}>Start</button>
          <button type="button" className={css.secondary} style={{ width: 'auto', marginTop: 0 }} onClick={() => setOpen(null)}>Back to list</button>
        </div>
      </Shell>
    );
  }

  const rows = tab === 'gauntlet'
    ? data.index.filter((g) => (!filters.team || g.home.abbrev === filters.team || g.away.abbrev === filters.team) && (!filters.season || g.season === filters.season))
      .sort((a, b) => b.drama - a.drama)
      .flatMap((g) => g.goalies.filter((x) => filters.goalieId === null || x.id === filters.goalieId).map((x) => ({ g, x })))
    : [];
  const total = tab === 'gauntlet' ? rows.length : hits.length;
  const top = hits.slice(0, LIMIT);
  const shown = tab === 'latest' ? inGameOrder(top) : top;
  return (
    <Shell title="Real games" testId="realgames">
      <p className={css.note}>Face the real shots from NHL games, in your own net.</p>
      <div className={css.btnRow}>
        <Segmented value={tab} onChange={setTab} options={[['latest', latestTitle(data.latest, now)], ['collections', 'Collections'], ['gauntlet', 'Goalie Gauntlet'], ['all', 'All']]} />
      </div>
      {tab === 'collections' && <div className={css.btnRow}><Segmented small value={coll} options={COLLECTIONS} onChange={setColl} /></div>}
      {(tab === 'all' || tab === 'gauntlet') && (
        <div className={css.btnRow}>
          <Pick label="Team" value={filters.team} options={options.teams.map((t) => [t, t] as const)} onChange={(team) => setFilters({ ...filters, team })} />
          <Pick label="Season" value={filters.season} options={options.seasons.map((t) => [t, `${t.slice(0, 4)}–${t.slice(6)}`] as const)} onChange={(season) => setFilters({ ...filters, season })} />
          <Pick label="Goalie" value={filters.goalieId} options={options.goalies} onChange={(goalieId) => setFilters({ ...filters, goalieId })} />
          {tab === 'all' && <Pick label="Situation" value={filters.situation} options={SITUATIONS} onChange={(situation) => setFilters({ ...filters, situation })} />}
          {tab === 'all' && <Pick label="Difficulty" value={filters.difficulty} options={[['easy', 'Easy'], ['medium', 'Medium'], ['hard', 'Hard']] as const} onChange={(difficulty) => setFilters({ ...filters, difficulty })} />}
        </div>
      )}
      {total > LIMIT && <p className={css.note}>Showing the top {LIMIT} of {total.toLocaleString('en-US')}.{tab === 'all' || tab === 'gauntlet' ? ' Use the filters to find others.' : ''}</p>}
      {busy && <p className={css.note}>Loading real games…</p>}
      <div>
        {tab === 'gauntlet'
          ? rows.slice(0, LIMIT).map(({ g, x }) => (
            <button key={`${g.id}-${x.id}`} type="button" className={css.rgRow} data-testid="realgame-row" onClick={() => openBriefing(g, null, x.id)}>
              <b>{x.name}</b><span>{g.away.abbrev} at {g.home.abbrev} · {dateText(g.date)}</span><span>{shotsText(x.shots)}</span>
            </button>
          ))
          : shown.map(({ game, seg }) => (
            <button key={seg.id} type="button" className={css.rgRow} data-testid="realgame-row"
              onClick={() => openBriefing(game, seg.id)}>
              <b>{game.away.abbrev} at {game.home.abbrev}</b><span>{dateText(game.date)} · {when(game, seg.start, seg.period)} left</span>
              <span>{shotsText(seg.shots.length)} · {SITUATION[seg.situation]} · {cap(difficultyOf(seg, data.index))}</span>
              <small>{segStory(game, seg)}</small>
            </button>
          ))}
        {tab !== 'gauntlet' && hits.length === 0 && <p className={css.note}>No matching segments.</p>}
      </div>
    </Shell>
  );
}
