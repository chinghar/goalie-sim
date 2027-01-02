import { useEffect, useState } from 'react';
import { FULL_GAME } from '../sim/config';
import { gameState, savePct, shotsFaced } from '../fullgame/plan';
import css from './app.module.css';
import { type GameCard as Card, clockText, currentGame, currentPlan, gameClock, goalsShown, attemptToCome, isLiveShotRecorded, leaveGame, nextGameStep, startGame, watchBestSave } from './fullgame';
import { DIFFS } from './Segmented';
import { session } from './session';
import { useStore } from './store';
import { TeamBadge } from './TeamBadge';
import { useTouchActive } from './TouchControls';

// Full-game mode's screens (lazy chunk): the HUD scoreboard and the cards over the result panel.
const ORD = ['', '1st', '2nd', '3rd'];
const LEVEL = { youth: ' · Youth', junior: ' · Junior', pro: '' } as const;

export function Scoreboard() {
  const card = useStore((s) => s.game)?.card; // the whole game: re-renders on every shot and result
  const replayActive = useStore((s) => s.replayActive);
  const [live, setLive] = useState({ clock: '', liveGoal: false, running: false });

  // The clock and the score of a goal that is not in the save yet, read every frame and drawn when they change.
  useEffect(() => {
    let raf = 0, last = -1;
    const poll = () => {
      if (session.sim && !replayActive) {
        const { period, left } = gameClock(), running = left !== last && last >= 0;
        const clock = `${ORD[period]} · ${left >= 60 ? clockText(Math.ceil(left)) : clockText(Math.floor(left * 10) / 10)}`;
        const liveGoal = !isLiveShotRecorded() && session.sim.outcome === 'goal';
        last = left;
        setLive((l) => (l.clock === clock && l.liveGoal === liveGoal && l.running === running ? l : { clock, liveGoal, running }));
      }
      raf = requestAnimationFrame(poll);
    };
    raf = requestAnimationFrame(poll);
    return () => cancelAnimationFrame(raf);
  }, [replayActive]);

  // Between periods and after the game, the strip agrees with the card: no goal or clock from the next period.
  if (card) {
    const over = card.kind === 'final' ? `Final${card.by ? ` (${card.by})` : ''}` : `End of ${card.kind === 'intermission' ? ORD[card.period] : card.kind === 'overtime' ? '3rd' : 'OT'}`;
    return (
      <span className={css.scorebug} data-testid="scoreboard">
        <TeamBadge abbr={card.homeAbbr} size="sm" />
        <span>{card.homeAbbr} <b>{card.home}</b> – <b>{card.away}</b></span>
        <TeamBadge abbr={card.awayAbbr} size="sm" />
        <span>{card.awayAbbr}<span className={css.bugWhen}> · {over}</span></span>
      </span>
    );
  }
  const plan = currentPlan(), g = currentGame();
  if (!plan || !g) return null;
  const st = gameState(plan, g.outcomes);

  const from = shotsFaced(plan, g.outcomes).faced.at(-1);
  const count = (l: readonly boolean[]) => l.filter(Boolean).length;
  const mine = g.shootout && (attemptToCome() ? g.shootout.mine.slice(0, -1) : g.shootout.mine); // not before it has been taken
  const when = g.shootout ? `SO ${count(mine!)}–${count(g.shootout.theirs)}` : live.clock;

  const home = g.homeTeam ?? 'HOME';
  const away = g.awayTeam ?? 'AWAY';
  const liveHome = goalsShown();
  const awayScored = live.liveGoal && !g.shootout; // a shootout goal counts in the shootout's own score
  const liveAway = st.away + (awayScored ? 1 : 0);
  const homeScored = !!from && plan.goals.slice(0, liveHome).some((x) => x.t > from.t) && !g.shootout;

  return (
    <span className={css.scorebug} data-testid="scoreboard">
      <TeamBadge abbr={home} size="sm" />
      <span>{home} <b className={homeScored ? css.bugScored : undefined}>{liveHome}</b></span>
      <span>–</span>
      <b className={awayScored ? css.bugScored : undefined}>{liveAway}</b>
      <TeamBadge abbr={away} size="sm" />
      <span>{away}</span>
      <span className={css.hudMeta}>·</span>
      <span className={live.running ? undefined : css.hudMeta}>
        {`${when}${st.pp && !g.shootout && !isLiveShotRecorded() ? '  PK' : ''}${LEVEL[g.level]}`}
      </span>
    </span>
  );
}

/** The score of a finished period or game, on one line. */
function CardScore({ c }: { c: Card }) {
  return (
    <p className={css.cardScore}>
      <TeamBadge abbr={c.homeAbbr} size="sm" /><span>{`${c.homeAbbr} ${c.home} – ${c.away} ${c.awayAbbr}`}</span><TeamBadge abbr={c.awayAbbr} size="sm" />
    </p>
  );
}

export function GameCard() {
  const c = useStore((s) => s.game?.card);
  const touch = useTouchActive();
  const replayActive = useStore((s) => s.replayActive);
  const replayResult = useStore((s) => s.replayResult);
  if (!c || (replayActive && !replayResult)) return null;
  return (
    <div className={touch ? css.resultTop : css.result} data-testid="game-card">
      {c.kind === 'intermission' && (
        <>
          <p className={css.outcome}>End of {ORD[c.period]}</p>
          <CardScore c={c} />
          <p className={css.meta}>Shots {c.shots} · Saves {c.saves} · {savePct(c.saves, c.shots)}</p>
          <div className={css.btns}><button type="button" className={css.primary} onClick={nextGameStep}>Start {ORD[c.period + 1]} period</button></div>
        </>
      )}
      {c.kind === 'overtime' && (
        <>
          <p className={css.outcome}>Overtime</p>
          <CardScore c={c} />
          <p className={css.meta}>{FULL_GAME.overtimeS / 60} minutes, 3-on-3. The next goal wins. No goal: shootout.</p>
          <div className={css.btns}><button type="button" className={css.primary} onClick={nextGameStep}>Start overtime</button></div>
        </>
      )}
      {c.kind === 'shootout' && (
        <>
          <p className={css.outcome}>Shootout</p>
          <CardScore c={c} />
          <p className={css.meta}>Three rounds, then sudden death. {c.awayAbbr} shoots first.</p>
          <div className={css.btns}><button type="button" className={css.primary} onClick={nextGameStep}>Start shootout</button></div>
        </>
      )}
      {c.kind === 'final' && (
        <>
          <p className={`${css.outcome} ${c.won ? css.save : css.goal}`}>{c.won ? 'WIN' : 'LOSS'}</p>
          <CardScore c={c} />
          <p className={css.meta}>{DIFFS.find(([d]) => d === c.difficulty)![1]} · {c.by === 'SO' ? 'Decided in a shootout · ' : c.by === 'OT' && 'Decided in overtime · '}Shots {c.shots} · Saves {c.saves} · {savePct(c.saves, c.shots)}</p>
          <div className={css.btns}>
            {c.best && <button type="button" className={css.secondary} onClick={watchBestSave}>Watch best save</button>}
            <button type="button" className={css.secondary} onClick={() => startGame(c.homeAbbr, c.awayAbbr, undefined, c.difficulty)}>Rematch</button>
            <button type="button" className={css.secondary} onClick={leaveGame}>Main menu</button>
          </div>
        </>
      )}
    </div>
  );
}
