import { useEffect, useState } from 'react';
import { FULL_GAME, TICK_HZ } from '../sim/config';
import { gameState, savePct } from '../fullgame/plan';
import css from './app.module.css';
import { type GameCard as Card, clockText, currentGame, currentPlan, gapPeriod, gapTime, goalsShown, attemptToCome, isLiveShotRecorded, leaveGame, nextGameStep, startGame, watchBestSave } from './fullgame';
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
  const [live, setLive] = useState({ elapsedS: 0, liveGoal: false, running: false, gapT: null as number | null });

  // Dynamically tick the NHL period clock and live goal score from the 240 Hz simulation clock.
  useEffect(() => {
    let raf = 0;
    let lastShownTick = -1;
    let lastLiveGoal = false;
    let lastRunning = false;
    let lastGap: number | null = null;
    const poll = () => {
      const sim = session.sim;
      const recorded = isLiveShotRecorded();
      if (sim && !replayActive) {
        const stopped = sim.outcome !== null || sim.phase === 'done';
        const running = !stopped && !session.paused;
        // Count down 1s per second of live simulation time, stopping cleanly on whistle/goal.
        const elapsedS = Math.min(45, sim.tick / TICK_HZ);
        const liveGoal = !recorded && sim.outcome === 'goal';
        // Update React state at ~10 Hz (every 24 sim ticks) or immediately on goal/stoppage change.
        const bucket = stopped ? 0 : Math.floor(elapsedS * 10);
        const gapT = gapTime(); // the clock between shots
        if (gapT !== lastGap || bucket !== lastShownTick || liveGoal !== lastLiveGoal || running !== lastRunning) {
          lastShownTick = bucket;
          lastLiveGoal = liveGoal;
          lastRunning = running;
          lastGap = gapT;
          setLive({ elapsedS, liveGoal, running, gapT });
        }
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

  // Between shots the clock runs on, and your team's goals count as it passes them.
  const from = plan.shots[g.outcomes.length - 1], gapT = from && !g.shootout ? live.gapT ?? gapTime() : null; // from the first frame of the break
  // Live clock counts down dynamically from the current play's period clock during live regulation play.
  const liveClockS = st.next && !g.shootout
    ? Math.max(0, st.clock - (isLiveShotRecorded() ? 0 : live.elapsedS))
    : st.clock;
  const gapClock = gapT !== null && `${ORD[gapPeriod()]} · ${clockText(gapPeriod() * FULL_GAME.periodS - gapT)}`;
  const displayClock = liveClockS < 60 && liveClockS > 0 ? liveClockS.toFixed(1) : clockText(liveClockS);
  const count = (l: readonly boolean[]) => l.filter(Boolean).length;
  const mine = g.shootout && (attemptToCome() ? g.shootout.mine.slice(0, -1) : g.shootout.mine); // not before it has been taken
  const when = g.shootout ? `SO ${count(mine!)}–${count(g.shootout.theirs)}` : gapClock ? gapClock : st.next ? `${ORD[st.period]} · ${displayClock}` : 'End of 3rd';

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
      <span className={live.running || gapClock ? undefined : css.hudMeta}>
        {`${when}${st.pp && !g.shootout && !gapClock ? '  PK' : ''}${LEVEL[g.level]}`}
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
