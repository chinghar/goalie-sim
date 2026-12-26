import { useState } from 'react';
import { getNhlTeam, NHL_TEAMS, resolveMatchupJerseys, type NhlDivision } from '../fullgame/nhlTeams';
import css from './menu.module.css';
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
    <div className={css.side} style={{ borderColor: jersey.trim }}>
      <div className={css.sideHead}><span>{label}</span><b>{roleTag}</b></div>
      <div className={css.sideTeam}>
        <TeamBadge abbr={value} size="md" />
        <strong>{value}</strong>
        <JerseyIcon base={jersey.base} trim={jersey.trim} accent={jersey.accent} />
      </div>
      <select aria-label={label} value={value} onChange={(e) => onChange(e.target.value)}>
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
      {team && (
        <span className={css.desc}>
          {jersey.isWhite ? 'Road White' : 'Home Dark'} · Attack {Math.round(team.offense * 100)} · Team Goals {Math.round(team.scoring * 100)}
        </span>
      )}
    </div>
  );
}

export function MatchupPicker({
  title = 'Full game', onStart, onCancel,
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
    <div data-testid="nhl-matchup-picker">
      <h2>{title}</h2>
      <div className={css.sides}>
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
      <div className={css.matchTools}>
        <button type="button" className={css.quiet} onClick={swap}>Swap</button>
        <button type="button" className={css.quiet} onClick={randomize}>Random</button>
        <button type="button" className={css.quiet} onClick={() => setYouAreHome((v) => !v)}>
          {youAreHome ? 'Switch to Away (White)' : 'Switch to Home (Dark)'}
        </button>
      </div>
      <div className={css.dialogBtns}>
        <button type="button" className={css.quiet} data-back onClick={onCancel}>Cancel</button>
        <button type="button" className={css.face} data-primary onClick={go}>
          Play {yourTeam} {youAreHome ? 'vs' : '@'} {oppTeam}
        </button>
      </div>
    </div>
  );
}
