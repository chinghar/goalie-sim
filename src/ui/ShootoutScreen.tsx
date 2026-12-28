import { useEffect, useState } from 'react';
import {
  compareWithReal, dailyFor, gameLabel, guessOptions, msToReset, roundLabel, scout, shareText, standing, turnAt, utcDay,
  type Outcome,
} from '../shootout/daily';
import { toMenu } from './actions';
import css from './app.module.css';
import { faceTurn, loadRecord, loadShootoutData, saveRecord, settleAbandoned, streak, type DayRecord, type ShootoutData } from './shootout';
import { useStore } from './store';

const MARK: Record<Outcome, string> = { save: '🧤', goal: '🚨', miss: '⬜', failed: '➖' };
const WORD: Record<Outcome, string> = { save: 'Save', goal: 'Goal', miss: 'Miss', failed: 'No shot' };
const SHOT: Record<string, string> = { wrist: 'wrist shot', snap: 'snap shot', slap: 'slap shot', backhand: 'backhand', 'wrap-around': 'wraparound', 'between-legs': 'between-the-legs', cradle: 'cradle', poke: 'poke', bat: 'bat', 'tip-in': 'tip-in', deflected: 'deflection' };

function clock(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  return [Math.floor(s / 3600), Math.floor(s / 60) % 60, s % 60].map((v) => String(v).padStart(2, '0')).join(':');
}

export function ShootoutScreen() {
  const [data, setData] = useState<ShootoutData | null>(null);
  const [failed, setFailed] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const today = utcDay(now);
  const [day, setDay] = useState(() => useStore.getState().shootoutDay ?? today); // back from an archive shot: stay on its day
  const [, redraw] = useState(0);
  const [copied, setCopied] = useState(false);
  useEffect(() => { loadShootoutData().then(setData, () => setFailed(true)); }, []);
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  if (failed) return <div className={css.stats}><p className={css.notice} role="alert">Couldn't load the shootout data.</p><button type="button" className={css.secondary} onClick={toMenu}>Menu</button></div>;
  if (!data) return <div className={css.stats}><p className={css.note}>Loading the Daily Shootout…</p></div>;

  const { shootout: s, theme, number } = dailyFor(day, data.shootouts, data.schedule);
  const onDay = day === today;
  let rec: DayRecord | null = loadRecord(day);
  if (rec && rec.started !== null) {
    rec = settleAbandoned(s, day, rec);
    saveRecord(day, rec);
  }
  const mine = rec?.mine ?? [];
  const st = standing(s, day, mine);
  const archive = Object.keys(data.schedule.days).filter((d) => d < today).reverse();
  const realGoalie = s.attempts.find((a) => a.team === 'away')?.goalie?.name ?? 'The real goalie';
  const update = (r: DayRecord) => { saveRecord(day, r); redraw((n) => n + 1); };

  // Round tracker: the player's team shoots at the far net (real results); the player faces the other team.
  const rounds: { round: number; you: Outcome | null; them: Outcome | null }[] = [];
  st.results.forEach((r, k) => {
    const t = turnAt(s, k);
    const row = rounds[t.round] ?? (rounds[t.round] = { round: t.round, you: null, them: null });
    if (t.team === 'home') row.you = r; else row.them = r;
  });

  const next = st.next;
  const card = next ? scout(next.attempt.shooter, data.shootouts, s.id) : null;
  const cmp = compareWithReal(s, mine);
  const days = onDay ? streak(today) : 0;
  const share = st.done ? shareText(number, st, s, days) : '';
  const guesses = st.done ? guessOptions(s, data.shootouts, day) : [];
  const facedTurns = st.results.map((_, k) => turnAt(s, k)).filter((t) => t.faces);

  return (
    <div className={css.stats} data-testid="shootout">
      <div className={css.statsHead}>
        <h2>Daily Shootout #{number}{theme ? ` · ${theme}` : ''}</h2>
        <button type="button" className={css.small} onClick={toMenu}>Menu</button>
      </div>
      <p className={css.note}>
        {onDay ? `Same shootout for everyone today. Next one in ${clock(msToReset(now))} (midnight UTC).` : `Archive: ${day}. Archive games don't count toward streaks.`}
        {' '}You're in goal: face the real shooters, in the real order, with their real shot types. Your shooters take their real shots at the other end.
      </p>

      <h3>Rounds</h3>
      <table className={css.table} data-testid="rounds">
        <thead><tr><th>Round</th><th>Your shooters</th><th>You in goal</th></tr></thead>
        <tbody>
          {rounds.map((r) => (
            <tr key={r.round}>
              <td>{roundLabel(r.round)}</td>
              <td>{r.you ? `${MARK[r.you]} ${WORD[r.you]}` : ''}</td>
              <td>{r.them ? `${MARK[r.them]} ${WORD[r.them]}` : ''}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className={css.note}>Score: your team {st.home}, them {st.away}. Three rounds, then sudden death.</p>

      {next && card && (
        <>
          <h3>Next shooter</h3>
          <div className={css.cards} data-testid="scouting">
            <div><b>{card.number !== null ? `#${card.number} ` : ''}{card.name}</b><span>Shoots {card.hand === 'L' ? 'left' : card.hand === 'R' ? 'right' : '(unknown)'}</span></div>
            {card.attempts > 0 && <div><b>{card.goals}/{card.attempts}</b><span>Goals in other shootouts in this data</span></div>}
            {card.attempts > 0 && <div><b>{card.favorite ? SHOT[card.favorite] ?? card.favorite : '–'}</b><span>Most used shot elsewhere{card.dekes ? ` · ${card.dekes} deke${card.dekes === 1 ? '' : 's'}` : ''}</span></div>}
          </div>
          <p className={css.note}>{card.attempts === 0 && 'No other shootouts for this shooter in this data. '}One attempt per shot. Leaving or reloading mid-shot counts as a goal.</p>
          <button type="button" className={css.faceTurn} onClick={() => faceTurn(s, day, next.k, false, onDay)}>Face the shot</button>
        </>
      )}

      {st.done && (
        <>
          <h3>Final</h3>
          <p data-testid="final">
            {st.winner === 'home' ? 'You won the shootout' : st.winner === 'away' ? 'You lost the shootout' : 'Shootout tied'} {st.home}–{st.away}.
            {cmp.shots > 0 && ` On the ${cmp.shots} real shot${cmp.shots === 1 ? '' : 's'} you faced, you allowed ${cmp.mineGoals}; ${realGoalie} allowed ${cmp.realGoals}.`}
          </p>
          {onDay && <p className={css.note}>Streak: {days} day{days === 1 ? '' : 's'}.</p>}
          <pre className={css.note} data-testid="share">{share}</pre>
          <button type="button" className={css.secondary} onClick={() => { navigator.clipboard?.writeText(share).then(() => setCopied(true), () => setCopied(false)); }}>
            {copied ? 'Copied' : 'Copy share text'}
          </button>

          <h3>Guess the game</h3>
          {rec?.guess == null ? (
            <div className={css.btnRow}>
              {guesses.map((g) => <button key={g.id} type="button" className={css.small} onClick={() => rec && update({ ...rec, guess: g.id })}>{gameLabel(g)}</button>)}
            </div>
          ) : (
            <p data-testid="guess-result">{rec.guess === s.id ? 'Right!' : 'Not quite.'} It was {s.away.name} at {s.home.name}, {gameLabel(s).split(', ').slice(1).join(', ')}.</p>
          )}

          <h3>Practice</h3>
          <p className={css.note}>Face these shots again. Practice isn't recorded.</p>
          <div className={css.btnRow}>
            {facedTurns.map((t) => (
              <button key={t.k} type="button" className={css.small} onClick={() => faceTurn(s, day, t.k, true, onDay)}>
                {roundLabel(t.round)}: {t.attempt.shooter.name}
              </button>
            ))}
          </div>
        </>
      )}

      {archive.length > 0 && (
        <>
          <h3>Archive</h3>
          <div className={css.btnRow}>
            {day !== today && <button type="button" className={css.small} onClick={() => setDay(today)}>Today</button>}
            {archive.slice(0, 30).map((d) => <button key={d} type="button" className={d === day ? css.smallOn : css.small} onClick={() => setDay(d)}>{d}</button>)}
          </div>
        </>
      )}
      <p className={css.note}>Real NHL shootouts: shooter, order, hand, shot type, spot and result. The skating paths are simulated: real tracking isn't available. This is a game, not training advice.</p>
    </div>
  );
}
