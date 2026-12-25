import { getNhlTeam } from '../fullgame/nhlTeams';
import css from './app.module.css';
import { currentOvertimeSim, exitOvertimeToMenu, startOvertime, toggleOvertimeCam } from './overtime';
import { useStore } from './store';

function fmtOtClock(s: number): string {
  const m = Math.floor(s / 60);
  const sec = Math.floor(s % 60);
  return `${m}:${String(sec).padStart(2, '0')}`;
}

function Swatch({ abbr }: { abbr: string }) {
  const t = getNhlTeam(abbr);
  if (!t) return null;
  return (
    <span
      aria-hidden="true"
      style={{
        display: 'inline-block', width: 9, height: 9, borderRadius: 2,
        background: t.primary, border: `1.5px solid ${t.secondary}`,
        marginRight: 5, verticalAlign: 'middle',
      }}
    />
  );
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
        <span data-testid="ot-scorebug" style={{ fontWeight: 700, letterSpacing: '0.03em' }}>
          OT 3v3 · SUDDEN DEATH
          <span className={css.hudSep}>/</span>
          <Swatch abbr={home} />{home} {ot.homeScore} – {ot.awayScore} <Swatch abbr={away} />{away}
          <span className={css.hudSep}>/</span>
          {fmtOtClock(ot.elapsedS)}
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
          <h2 style={{ marginBottom: 4 }}>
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
