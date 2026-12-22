import { useState } from 'react';
import css from './app.module.css';
import { continueLabel, droppedThisVisit, loadGame } from './gameSave';

// Full-game mode's part of the main menu (its own small chunk, to keep the entry download under its limit).
const fg = () => import('./fullgame');
const ch = () => import('./challenge');

export function GameMenu() {
  const [saved] = useState(loadGame);
  const [ask, setAsk] = useState(false);
  return (
    <>
      {saved.current ? (
        <div className={css.row}>
          <button type="button" className={css.secondary} onClick={() => void fg().then((m) => m.continueGame())}>{continueLabel(saved.current.summary)}</button>
          <button type="button" className={css.secondary} onClick={() => setAsk(true)}>New game</button>
        </div>
      ) : (
        <button type="button" className={css.secondary} onClick={() => void fg().then((m) => m.startGame())}>Full game</button>
      )}
      {ask && (
        <p className={css.meta}>
          Abandon the game in progress? It counts as a loss.{' '}
          <button type="button" className={css.link} onClick={() => void fg().then((m) => m.newGameOver())}>Yes</button>{' '}
          <button type="button" className={css.link} onClick={() => setAsk(false)}>No</button>
        </p>
      )}
      {droppedThisVisit() && <p className={css.notice} role="status">Your saved game was from an older version and was removed.</p>}
      {saved.record.wins + saved.record.losses > 0 && <p className={css.meta}>Games: {saved.record.wins}–{saved.record.losses}</p>}
      <button type="button" className={css.secondary} onClick={() => void ch().then((m) => m.startChallenge())}>Challenge a friend</button>
    </>
  );
}
