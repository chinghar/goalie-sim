import css from './app.module.css';
import { currentOvertimeSim, exitOvertimeToMenu, rematchOvertime, toggleOvertimeCam } from './overtime';
import { useStore } from './store';
import { TeamBadge } from './TeamBadge';

function fmtOtClock(s: number): string {
  const m = Math.floor(s / 60);
  const sec = Math.floor(s % 60);
  return `${m}:${String(sec).padStart(2, '0')}`;
}

/** Scorer ids in the simulation end in the position. */
const POSITION: Record<string, string> = { C: 'center', W: 'winger', D: 'defender' };

export function OvertimeUI() {
  const ot = useStore((s) => s.ot);
  if (!ot?.active) return null;
  const sim = currentOvertimeSim();
  const stats = sim?.stats;
  const home = ot.homeTeam ?? 'HOME';
  const away = ot.awayTeam ?? 'AWAY';
  const stopped = stats?.homeSaves ?? 0;
  const faced = stopped + (ot.winner === 'away' ? 1 : 0);

  return (
    <>
      <div className={`${css.hudTop} ${css.otBar}`}>
        <span className={css.otBug} data-testid="ot-scorebug">
          <span>OT<span className={css.otExtra}> 3v3 · SUDDEN DEATH</span></span>
          <span className={css.hudSep}>/</span>
          <TeamBadge abbr={home} size="sm" />
          <span>{home} {ot.homeScore} – {ot.awayScore}</span>
          <TeamBadge abbr={away} size="sm" />
          <span>{away}</span>
          <span className={css.hudSep}>/</span>
          <span>{fmtOtClock(ot.elapsedS)}</span>
          {!ot.winner && <span className={css.otExtra}><span className={css.hudSep}>/</span> <span className={css.hudMeta}>{ot.phase}</span></span>}
        </span>
        <button type="button" className={css.small} onClick={toggleOvertimeCam}>
          {ot.cam === 'broadcast' ? 'Play as Goalie' : 'Broadcast Cam'}
        </button>
        <button type="button" className={css.small} onClick={exitOvertimeToMenu}>
          Exit OT
        </button>
      </div>

      {ot.winner && (
        <div className={css.panel} data-testid="ot-victory" style={{ pointerEvents: 'auto', maxWidth: 360 }}>
          <h2 style={{ marginBottom: 4, display: 'inline-flex', alignItems: 'center', gap: 8 }}>
            <TeamBadge abbr={ot.winner === 'home' ? home : away} size="md" />
            {ot.winner === 'home' ? `${home} WINS IN OVERTIME!` : `${away} WINS IN OVERTIME!`}
          </h2>
          <p className={css.meta}>
            The {ot.winner === 'home' ? home : away} {POSITION[ot.scorer?.slice(-1) ?? ''] ?? 'team'} scored at {fmtOtClock(ot.elapsedS)}.
          </p>
          <p className={css.meta} data-testid="ot-stopped">
            <strong>{ot.cam === 'goalie' ? 'You' : 'Your goalie'} stopped {stopped} of {faced} {faced === 1 ? 'shot' : 'shots'}.</strong>
          </p>
          {stats && (
            <div className={css.statList} style={{ margin: '12px 0' }}>
              <span className={css.statKey}>Passes</span>
              <span className={css.statVal}>{stats.passesCompleted}/{stats.passes} ({stats.passesIntercepted} int, {stats.passesSlipped} slipped)</span>
              <span className={css.statKey}>Odd-man rushes</span>
              <span className={css.statVal}>{stats.breakaways} brk · {stats.twoOnOnes} 2v1 · {stats.threeOnTwos} 3v2</span>
              <span className={css.statKey}>Turnovers</span>
              <span className={css.statVal}>{stats.possessionChanges}</span>
            </div>
          )}
          <div className={css.btns}>
            <button type="button" className={css.primary} onClick={rematchOvertime}>
              Rematch
            </button>
            <button type="button" className={css.secondary} onClick={exitOvertimeToMenu}>
              Main menu
            </button>
          </div>
        </div>
      )}
    </>
  );
}
