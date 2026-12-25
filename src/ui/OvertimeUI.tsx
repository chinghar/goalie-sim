import css from './app.module.css';
import { currentOvertimeSim, exitOvertimeToMenu, startOvertime, toggleOvertimeCam } from './overtime';
import { useStore } from './store';
import { TeamBadge } from './TeamBadge';

function fmtOtClock(s: number): string {
  const m = Math.floor(s / 60);
  const sec = Math.floor(s % 60);
  return `${m}:${String(sec).padStart(2, '0')}`;
}

export function OvertimeUI() {
  const ot = useStore((s) => s.ot);
  if (!ot?.active) return null;
  const sim = currentOvertimeSim();
  const stats = sim?.stats;
  const home = ot.homeTeam ?? 'HOME';
  const away = ot.awayTeam ?? 'AWAY';

  return (
    <>
      <div className={css.hudTop} style={{ pointerEvents: 'auto', gap: 10 }}>
        <span data-testid="ot-scorebug" style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontWeight: 700, letterSpacing: '0.03em' }}>
          <span>OT 3v3 · SUDDEN DEATH</span>
          <span className={css.hudSep}>/</span>
          <TeamBadge abbr={home} size="sm" />
          <span>{home} {ot.homeScore} – {ot.awayScore}</span>
          <TeamBadge abbr={away} size="sm" />
          <span>{away}</span>
          <span className={css.hudSep}>/</span>
          <span>{fmtOtClock(ot.elapsedS)}</span>
          <span className={css.hudSep}>/</span>
          <span className={css.hudMeta}>{ot.phase}</span>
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
            Sudden-death winner by <strong>{ot.scorer}</strong> at {fmtOtClock(ot.elapsedS)} of OT
          </p>
          {stats && (
            <div className={css.statList} style={{ margin: '12px 0' }}>
              <span className={css.statKey}>Shots on goal</span>
              <span className={css.statVal}>{stats.shotsOnGoal} ({stats.saves} saves)</span>
              <span className={css.statKey}>Passes</span>
              <span className={css.statVal}>{stats.passesCompleted}/{stats.passes} ({stats.passesIntercepted} int, {stats.passesSlipped} slipped)</span>
              <span className={css.statKey}>Odd-man rushes</span>
              <span className={css.statVal}>{stats.breakaways} brk · {stats.twoOnOnes} 2v1 · {stats.threeOnTwos} 3v2</span>
              <span className={css.statKey}>Turnovers</span>
              <span className={css.statVal}>{stats.possessionChanges}</span>
            </div>
          )}
          <div className={css.btns}>
            <button type="button" className={css.primary} onClick={() => startOvertime(ot.cam, home, away)}>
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
