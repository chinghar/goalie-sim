import { useState } from 'react';
import { getNhlTeam, NHL_TEAMS, resolveMatchupJerseys, type NhlDivision } from '../fullgame/nhlTeams';
import css from './app.module.css';
import { loadLastMatchup, saveLastMatchup } from './gameSave';
import { JerseyIcon, TeamBadge } from './TeamBadge';

const DIVISIONS: readonly NhlDivision[] = ['Atlantic', 'Metropolitan', 'Central', 'Pacific'];

function TeamSelect({
  label, roleTag, value, other, jersey, onChange,
}: {
  label: string;
  roleTag: string;
  value: string;
  other: string;
  jersey: { base: string; trim: string; accent: string; isWhite: boolean };
  onChange: (abbr: string) => void;
}) {
  const team = getNhlTeam(value);
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6, flex: 1, minWidth: 0 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <span className={css.label} style={{ fontSize: 12, opacity: 0.9 }}>{label}</span>
        <span style={{ fontSize: 10.5, fontWeight: 700, opacity: 0.78 }}>{roleTag}</span>
      </div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <TeamBadge abbr={value} size="md" />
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
        <JerseyIcon base={jersey.base} trim={jersey.trim} accent={jersey.accent} />
      </div>
      {team && (
        <span style={{ fontSize: 11, opacity: 0.72 }}>
          {jersey.isWhite ? 'Road White' : 'Home Dark'} · Attack {Math.round(team.offense * 100)} · Team Goals {Math.round(team.scoring * 100)}
        </span>
      )}
    </div>
  );
}

export function MatchupPicker({
  title = 'NHL FULL GAME MATCHUP', onStart, onCancel,
}: { title?: string; onStart: (home: string, away: string, youAreHome: boolean) => void; onCancel: () => void }) {
  const initial = loadLastMatchup();
  const [yourTeam, setYourTeam] = useState(initial.home);
  const [oppTeam, setOppTeam] = useState(initial.away);
  const [youAreHome, setYouAreHome] = useState(initial.youAreHome);
  const jerseys = resolveMatchupJerseys(yourTeam, oppTeam, youAreHome);

  const swap = () => { setYourTeam(oppTeam); setOppTeam(yourTeam); };
  const randomize = () => {
    const i = Math.floor(Math.random() * NHL_TEAMS.length);
    let j = Math.floor(Math.random() * (NHL_TEAMS.length - 1));
    if (j >= i) j++;
    setYourTeam(NHL_TEAMS[i]!.abbr);
    setOppTeam(NHL_TEAMS[j]!.abbr);
  };
  const go = () => {
    saveLastMatchup(yourTeam, oppTeam, youAreHome);
    onStart(yourTeam, oppTeam, youAreHome);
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
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
        <span style={{ fontSize: 13, fontWeight: 700, letterSpacing: '0.03em' }}>{title}</span>
        <div style={{ display: 'flex', gap: 10 }}>
          <button type="button" className={css.link} onClick={() => setYouAreHome((v) => !v)}>
            {youAreHome ? 'Switch to Away (White)' : 'Switch to Home (Dark)'}
          </button>
          <button type="button" className={css.link} onClick={swap}>Swap</button>
          <button type="button" className={css.link} onClick={randomize}>Random</button>
        </div>
      </div>

      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
        <TeamSelect
          label="Your Team (Goalie)"
          roleTag={youAreHome ? 'HOME' : 'AWAY'}
          value={yourTeam}
          other={oppTeam}
          jersey={jerseys.your}
          onChange={setYourTeam}
        />
        <TeamSelect
          label="Opponent"
          roleTag={youAreHome ? 'AWAY' : 'HOME'}
          value={oppTeam}
          other={yourTeam}
          jersey={jerseys.opp}
          onChange={setOppTeam}
        />
      </div>

      <div style={{ display: 'flex', gap: 8 }}>
        <button type="button" className={css.primary} style={{ flex: 1 }} onClick={go}>
          Play {yourTeam} {youAreHome ? 'vs' : '@'} {oppTeam}
        </button>
        <button type="button" className={css.secondary} onClick={onCancel}>
          Cancel
        </button>
      </div>
    </div>
  );
}
