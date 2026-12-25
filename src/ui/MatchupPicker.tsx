import { useState } from 'react';
import { getNhlTeam, NHL_TEAMS, resolveMatchupJerseys, type NhlDivision } from '../fullgame/nhlTeams';
import css from './app.module.css';
import { loadLastMatchup, saveLastMatchup } from './gameSave';

const DIVISIONS: readonly NhlDivision[] = ['Atlantic', 'Metropolitan', 'Central', 'Pacific'];

function TeamSelect({
  label, value, other, onChange,
}: { label: string; value: string; other: string; onChange: (abbr: string) => void }) {
  const team = getNhlTeam(value);
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6, flex: 1, minWidth: 0 }}>
      <span className={css.label} style={{ fontSize: 12, opacity: 0.85 }}>{label}</span>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <span
          aria-hidden="true"
          style={{
            width: 14, height: 14, borderRadius: 4, flexShrink: 0,
            background: team?.primary ?? '#244f7c',
            border: `2px solid ${team?.secondary ?? '#ffffff'}`,
          }}
        />
        <select
          aria-label={label}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          style={{
            flex: 1, minWidth: 0, padding: '8px 10px', borderRadius: 8,
            background: 'rgba(15, 23, 38, 0.92)', color: '#f1f5f9',
            border: '1px solid rgba(148, 163, 184, 0.35)', fontSize: 13, fontWeight: 600,
          }}
        >
          {DIVISIONS.map((div) => (
            <optgroup key={div} label={div}>
              {NHL_TEAMS.filter((t) => t.division === div).map((t) => (
                <option key={t.abbr} value={t.abbr} disabled={t.abbr === other}>
                  {t.abbr} — {t.city} {t.name}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
      </div>
      {team && (
        <span style={{ fontSize: 11, opacity: 0.72 }}>
          Attack {Math.round(team.offense * 100)} · Team Goals {Math.round(team.scoring * 100)}
        </span>
      )}
    </div>
  );
}

export function MatchupPicker({
  title = 'NHL FULL GAME MATCHUP', onStart, onCancel,
}: { title?: string; onStart: (home: string, away: string) => void; onCancel: () => void }) {
  const initial = loadLastMatchup();
  const [home, setHome] = useState(initial.home);
  const [away, setAway] = useState(initial.away);
  const jerseys = resolveMatchupJerseys(home, away);

  const swap = () => { setHome(away); setAway(home); };
  const randomize = () => {
    const i = Math.floor(Math.random() * NHL_TEAMS.length);
    let j = Math.floor(Math.random() * (NHL_TEAMS.length - 1));
    if (j >= i) j++;
    setHome(NHL_TEAMS[i]!.abbr);
    setAway(NHL_TEAMS[j]!.abbr);
  };
  const go = () => {
    saveLastMatchup(home, away);
    onStart(home, away);
  };

  return (
    <div
      className={css.modeSpan}
      style={{
        display: 'flex', flexDirection: 'column', gap: 10, padding: 12,
        borderRadius: 10, background: 'rgba(10, 17, 30, 0.92)',
        border: '1px solid rgba(148, 163, 184, 0.28)',
      }}
      data-testid="nhl-matchup-picker"
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <span style={{ fontSize: 13, fontWeight: 700, letterSpacing: '0.03em' }}>{title}</span>
        <div style={{ display: 'flex', gap: 10 }}>
          <button type="button" className={css.link} onClick={swap}>Swap</button>
          <button type="button" className={css.link} onClick={randomize}>Random</button>
        </div>
      </div>

      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
        <TeamSelect label="Your Team (Goalie)" value={home} other={away} onChange={setHome} />
        <TeamSelect label="Opponent" value={away} other={home} onChange={setAway} />
      </div>

      {jerseys.awayIsWhite && (
        <span style={{ fontSize: 11, opacity: 0.7 }}>
          Similar primary colors — {away} will wear road whites for clear ice contrast.
        </span>
      )}

      <div style={{ display: 'flex', gap: 8 }}>
        <button type="button" className={css.primary} style={{ flex: 1 }} onClick={go}>
          Play {home} vs {away}
        </button>
        <button type="button" className={css.secondary} onClick={onCancel}>
          Cancel
        </button>
      </div>
    </div>
  );
}
