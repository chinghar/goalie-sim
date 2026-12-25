import { useState } from 'react';
import css from './app.module.css';
import { continueLabel, droppedThisVisit, loadGame } from './gameSave';
import { MatchupPicker } from './MatchupPicker';

// Full-game & 3-on-3 OT part of the main menu (its own small chunk, to keep the entry download under its limit).
const fg = () => import('./fullgame');
const ot = () => import('./overtime');
const ch = () => import('./challenge');

export function GameMenu() {
  const [saved] = useState(loadGame);
  const [ask, setAsk] = useState(false);
  const [picking, setPicking] = useState<null | 'new' | 'over' | 'ot'>(null);

  if (picking) {
    return (
      <MatchupPicker
        title={picking === 'ot' ? 'NHL 3-ON-3 OVERTIME MATCHUP' : 'NHL FULL GAME MATCHUP'}
        onStart={(home, away, youAreHome) => {
          const mode = picking;
          setPicking(null);
          if (mode === 'ot') void ot().then((m) => m.startOvertime('broadcast', home, away, youAreHome));
          else void fg().then((m) => (mode === 'over' ? m.newGameOver(home, away, youAreHome) : m.startGame(home, away, youAreHome)));
        }}
        onCancel={() => setPicking(null)}
      />
    );
  }

  return (
    <>
      {saved.current ? (
        <div className={`${css.row} ${css.modeSpan}`} style={{ marginTop: 0 }}>
          <button type="button" className={css.secondary} onClick={() => void fg().then((m) => m.continueGame())}>
            {continueLabel(saved.current.summary, saved.current.homeTeam, saved.current.awayTeam)}
          </button>
          <button type="button" className={css.secondary} onClick={() => setAsk(true)}>New game</button>
        </div>
      ) : (
        <button type="button" className={css.secondary} onClick={() => setPicking('new')}>Full game (NHL)</button>
      )}
      <button type="button" className={css.secondary} onClick={() => setPicking('ot')}>3-on-3 Overtime (NHL)</button>
      <button type="button" className={css.secondary} onClick={() => void ch().then((m) => m.startChallenge())}>Challenge a friend</button>
      {ask && (
        <p className={`${css.meta} ${css.modeSpan}`}>
          Abandon the game in progress? It counts as a loss.{' '}
          <button type="button" className={css.link} onClick={() => { setAsk(false); setPicking('over'); }}>Yes</button>{' '}
          <button type="button" className={css.link} onClick={() => setAsk(false)}>No</button>
        </p>
      )}
      {droppedThisVisit() && <p className={`${css.notice} ${css.modeSpan}`} role="status">Your saved game was from an older version and was removed.</p>}
      {saved.record.wins + saved.record.losses > 0 && <p className={`${css.meta} ${css.modeSpan}`} style={{ margin: 0 }}>Games: {saved.record.wins}–{saved.record.losses}</p>}
    </>
  );
}
