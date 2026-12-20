import { gameState, savePct } from '../fullgame/plan';
import css from './app.module.css';
import { clockText, currentGame, currentPlan, leaveGame, nextGameStep, startGame, watchBestSave } from './fullgame';
import { useStore } from './store';

// Full-game mode's screens (lazy chunk): the HUD scoreboard and the cards over the result panel.
const ORD = ['', '1st', '2nd', '3rd'];
const LEVEL = { youth: ' · Youth', junior: ' · Junior', pro: '' } as const;

export function Scoreboard() {
  useStore((s) => s.game); // re-render on every shot and result
  const plan = currentPlan(), g = currentGame();
  if (!plan || !g) return null;
  const st = gameState(plan, g.outcomes);
  const when = g.shootout ? 'SO' : st.next ? `${ORD[st.period]} · ${clockText(st.clock)}` : 'End of 3rd';
  return (
    <span className={css.scorebug} data-testid="scoreboard">
      {`HOME ${st.home} – ${st.away} AWAY · ${when}${st.pp && !g.shootout ? '  PK' : ''}${LEVEL[g.level]}`}
    </span>
  );
}

export function GameCard() {
  const c = useStore((s) => s.game?.card);
  const replayActive = useStore((s) => s.replayActive);
  const replayResult = useStore((s) => s.replayResult);
  if (!c || (replayActive && !replayResult)) return null;
  return (
    <div className={css.result} data-testid="game-card">
      {c.kind === 'intermission' && (
        <>
          <p className={css.outcome}>End of {ORD[c.period]}</p>
          <p className={css.meta}>HOME {c.home} – {c.away} AWAY · Shots {c.shots} · Saves {c.saves} · {savePct(c.saves, c.shots)}</p>
          <div className={css.btns}><button type="button" className={css.primary} onClick={nextGameStep}>Start {ORD[c.period + 1]} period</button></div>
        </>
      )}
      {c.kind === 'shootout' && (
        <>
          <p className={css.outcome}>Shootout</p>
          <p className={css.meta}>End of 3rd · HOME {c.home} – {c.away} AWAY. Three rounds, then sudden death. AWAY shoots first.</p>
          <div className={css.btns}><button type="button" className={css.primary} onClick={nextGameStep}>Start shootout</button></div>
        </>
      )}
      {c.kind === 'final' && (
        <>
          <p className={`${css.outcome} ${c.won ? css.save : css.goal}`}>{c.won ? 'WIN' : 'LOSS'}</p>
          <p className={css.meta}>HOME {c.home}–{c.away} AWAY{c.so ? ' SO' : ''} · Shots {c.shots} · Saves {c.saves} · {savePct(c.saves, c.shots)}</p>
          <div className={css.btns}>
            {c.best && <button type="button" className={css.secondary} onClick={watchBestSave}>Watch best save</button>}
            <button type="button" className={css.secondary} onClick={startGame}>New game</button>
            <button type="button" className={css.secondary} onClick={leaveGame}>Main menu</button>
          </div>
        </>
      )}
    </div>
  );
}
